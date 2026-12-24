import { expect, test } from 'bun:test'
import { customDomain, organizationMember, user } from '@openlink/db/schema'
import type { createOpenLinkDomainClient } from '@openlink/domain'
import { Effect, Layer } from 'effect'
import { Bindings } from '../effect/services/bindings'
import { Db } from '../effect/services/db'
import { DomainClient } from '../effect/services/domain-client'
import { EmailDispatchLive } from '../email/dispatch'
import type { WorkerBindings } from '../env'
import { createTestDatabase } from '../testing/sqlite'
import { refreshCustomDomain, registerCustomDomain } from './service'

const hostname = 'go.example.com'
const input = { organizationId: 'org', hostname }

async function setup(status = 'pending_dns') {
  const { db } = createTestDatabase()
  const now = new Date()
  await db.insert(user).values({ id: 'user', name: 'Ada', email: 'ada@example.com', emailVerified: true, createdAt: now, updatedAt: now })
  await db.insert(organizationMember).values({ id: 'owner', userId: 'user', organizationId: 'org', role: 'owner', joinedAt: now })
  const runs: unknown[] = []
  const bindings = {
    DOMAIN_PROVIDER: 'cloudflare',
    EMAIL_WORKFLOW: { create: async (run: unknown) => void runs.push(run) },
  } as unknown as WorkerBindings
  const remote = () => ({ hostname, id: 'provider', status, records: [] })
  const client = { add: async () => remote(), refresh: async () => remote() }
  const services = Layer.mergeAll(
    Layer.succeed(Db, db), Layer.succeed(Bindings, bindings),
    Layer.succeed(DomainClient, Effect.succeed(client as unknown as ReturnType<typeof createOpenLinkDomainClient>)),
  )
  const layer = EmailDispatchLive.pipe(Layer.provideMerge(services))
  const row = await Effect.runPromise(registerCustomDomain(input).pipe(Effect.provide(layer)))
  const refresh = (source: 'manual' | 'workflow' = 'manual') =>
    Effect.runPromise(refreshCustomDomain(row.id, source).pipe(Effect.provide(layer)))
  return { db, row, runs, refresh, client, setStatus(next: string) { status = next } }
}

test('an immediately active domain enqueues an ID-only event once, including after reactivation', async () => {
  const f = await setup('active')
  expect(f.runs).toEqual([{
    id: `domain-ready-${f.row.id}-owner`,
    params: { type: 'domain-ready', domainId: f.row.id, memberId: 'owner' },
  }])
  f.setStatus('pending_certificate')
  await f.refresh()
  f.setStatus('active')
  expect((await f.refresh())?.activeAt).toEqual(f.row.activeAt)
  expect(f.runs).toHaveLength(1)
})

test('overlapping manual and automatic checks cannot duplicate or undo first activation', async () => {
  const f = await setup('pending_certificate')
  expect(f.runs).toHaveLength(0)
  const original = f.client.refresh
  const started = Promise.withResolvers<void>()
  const resume = Promise.withResolvers<void>()
  f.client.refresh = async () => {
    const stale = await original()
    started.resolve()
    await resume.promise
    return stale
  }
  const slow = f.refresh('workflow')
  await started.promise
  f.client.refresh = original
  f.setStatus('active')
  await Promise.all([f.refresh(), f.refresh('workflow')])
  resume.resolve()
  expect((await slow)?.readiness).toBe('active')
  expect(f.runs).toHaveLength(1)
  f.client.refresh = async () => { throw new Error('unnecessary provider call') }
  expect((await f.refresh('workflow'))?.readiness).toBe('active')
  await f.db.delete(customDomain)
  expect(await f.refresh('workflow')).toBeNull()
})
