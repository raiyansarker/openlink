import { describe, expect, test } from 'bun:test'
import type { OpenLinkDb } from '@openlink/db'
import type { customDomain } from '@openlink/db/schema'
import type { createOpenLinkDomainClient } from '@openlink/domain'
import { Effect } from 'effect'
import type { WorkerBindings } from '#/server/env'

import { Db } from '#/server/effect/services/db'
import { Bindings } from '#/server/effect/services/bindings'
import { EmailDispatch } from '../email/dispatch'
import { DomainClient } from '#/server/effect/services/domain-client'
import { DomainSdkError } from '@openlink/domain'
import { DomainTaken, registerCustomDomain, refreshCustomDomain, removeCustomDomain } from './service'

type Row = typeof customDomain.$inferSelect

type RegistryRecord = { type: string; name: string; value: string; purpose: string; status: string }

function fixture(options: {
  missing?: boolean
  status?: string
  providerId?: string
  activeAt?: Date | null
  fail?: string
  cause?: unknown
  provider?: 'memory' | 'cloudflare'
  /** The hostname is already in the table when registration checks. */
  taken?: boolean
  /** What the provider answers while creating the hostname (often before its records exist). */
  createRecords?: RegistryRecord[]
  /** What the provider answers when the hostname is read back. */
  records?: RegistryRecord[]
} = {}) {
  const calls: string[] = []
  const row = {
    id: 'domain-1', organizationId: 'org-1', hostname: 'links.example.com',
    providerDomainId: 'old-provider-id', activeAt: options.activeAt ?? null,
    dnsRecordsJson: '[]',
  } as Row
  let values: Record<string, unknown> = {}
  function step<A>(name: string, value: A): Promise<A> {
    calls.push(name)
    return options.fail === name ? Promise.reject(options.cause) : Promise.resolve(value)
  }
  const db = {
    // Registration's hostname check is the only select that names its columns.
    select: (columns?: unknown) => ({ from: () => ({ where: () => ({
      limit: () => columns
        ? step('check', options.taken ? [{ id: 'other-domain' }] : [])
        : step('select', options.missing ? [] : [row]),
    }) }) }),
    insert: () => ({ values: (input: Record<string, unknown>) => {
      values = input
      return { returning: () => step('insert', [{ ...row, ...input }]) }
    } }),
    update: () => ({ set: (input: Record<string, unknown>) => {
      values = input
      return { where: () => ({ returning: () => step('update', [{ ...row, ...input }]) }) }
    } }),
    delete: () => ({ where: () => step('delete', undefined) }),
  } as unknown as OpenLinkDb
  const records: RegistryRecord[] = options.records ?? [
    { type: 'CNAME', name: 'links', value: 'target', purpose: 'other', status: 'valid' },
    { type: 'TXT', name: '_verify', value: 'token', purpose: 'verification', status: 'invalid' },
    { type: 'TXT', name: '_pending', value: 'token', purpose: 'verification', status: 'pending' },
  ]
  const remote = {
    id: options.providerId,
    hostname: 'normalized.example.com',
    status: options.status ?? 'pending_verification',
    records: options.createRecords ?? records,
  }
  const refreshed = { ...remote, records }
  const client = {
    add: (hostname: string) => { expect(hostname).toBe('links.example.com'); return step('add', remote) },
    refresh: (hostname: string) => {
      expect([row.hostname, remote.hostname]).toContain(hostname)
      return step('refresh', refreshed)
    },
    // Removal uses the stored hostname; undoing a registration uses the provider's.
    remove: (hostname: string) => { expect([row.hostname, remote.hostname]).toContain(hostname); return step('remove', undefined) },
  } as unknown as ReturnType<typeof createOpenLinkDomainClient>
  const provide = <A, E>(effect: Effect.Effect<A, E, Db | Bindings | DomainClient | EmailDispatch>) => effect.pipe(
    Effect.provideService(Db, db),
    Effect.provideService(EmailDispatch, { send: () => Effect.die('unexpected email') }),
    Effect.provideService(Bindings, { DOMAIN_PROVIDER: options.provider ?? 'memory' } as WorkerBindings),
    Effect.provideService(DomainClient, Effect.succeed(client)),
  )
  return { calls, row, provide, values: () => values }
}

const input = { organizationId: 'org-1', hostname: 'links.example.com' }

describe('domain service effects', () => {
  test('registration is lazy and preserves provider, readiness and DNS mappings', async () => {
    const f = fixture({ provider: 'cloudflare', providerId: 'remote-1' })
    const effect = f.provide(registerCustomDomain(input))
    expect(f.calls).toEqual([])
    const row = await Effect.runPromise(effect)
    expect(f.calls).toEqual(['check', 'add', 'refresh', 'insert'])
    expect(row).toMatchObject({
      organizationId: 'org-1', hostname: 'normalized.example.com',
      readiness: 'pending', provider: 'cloudflare', providerDomainId: 'remote-1',
    })
    expect(row.id).toBeString()
    // Stable, provider-agnostic order: the records the customer has to create, by name.
    expect(JSON.parse(row.dnsRecordsJson)).toEqual([
      { type: 'TXT', host: '_pending', value: 'token', purpose: 'verification', status: 'required' },
      { type: 'TXT', host: '_verify', value: 'token', purpose: 'verification', status: 'failed' },
      { type: 'CNAME', host: 'links', value: 'target', purpose: 'routing', status: 'verified' },
    ])
  })

  test('registration stores the records the provider generated after the hostname existed', async () => {
    // Cloudflare answers the creation with the routing record only, and adds the ownership
    // and certificate records moments later. Reading back lists them before the first check.
    const f = fixture({
      provider: 'cloudflare',
      createRecords: [
        { type: 'CNAME', name: 'go.example.com', value: 'target', purpose: 'routing', status: 'pending' },
      ],
      records: [
        { type: 'CNAME', name: 'go.example.com', value: 'target', purpose: 'routing', status: 'pending' },
        { type: 'TXT', name: '_cf-custom-hostname.go.example.com', value: 'own', purpose: 'ownership', status: 'pending' },
        { type: 'TXT', name: '_acme-challenge.go.example.com', value: 'acme', purpose: 'certificate', status: 'pending' },
      ],
    })
    const row = await Effect.runPromise(f.provide(registerCustomDomain(input)))
    expect(JSON.parse(row.dnsRecordsJson)).toEqual([
      { type: 'CNAME', host: 'go.example.com', value: 'target', purpose: 'routing', status: 'required' },
      { type: 'TXT', host: '_cf-custom-hostname.go.example.com', value: 'own', purpose: 'ownership', status: 'required' },
      { type: 'TXT', host: '_acme-challenge.go.example.com', value: 'acme', purpose: 'certificate', status: 'required' },
    ])
  })

  test('a failed read-back still registers the domain with the creation records', async () => {
    const f = fixture({ provider: 'cloudflare', fail: 'refresh' })
    const row = await Effect.runPromise(f.provide(registerCustomDomain(input)))
    expect(f.calls).toEqual(['check', 'add', 'refresh', 'insert'])
    expect(JSON.parse(row.dnsRecordsJson)).toHaveLength(3)
  })

  test('every TXT value a name needs is kept, exact repeats dropped', async () => {
    // Cloudflare authorises once per key type and asks for both tokens at the same
    // name, so distinct values must survive; only a repeated pair is noise.
    const f = fixture({
      provider: 'cloudflare',
      records: [
        { type: 'TXT', name: '_acme-challenge.go.example.com', value: 'token-rsa', purpose: 'certificate', status: 'pending' },
        { type: 'TXT', name: '_ACME-Challenge.go.example.com.', value: 'token-ecdsa', purpose: 'certificate', status: 'pending' },
        { type: 'TXT', name: '_acme-challenge.go.example.com', value: 'token-rsa', purpose: 'certificate', status: 'pending' },
        { type: 'TXT', name: '  ', value: 'orphan', purpose: 'certificate', status: 'pending' },
        { type: 'TXT', name: '_acme-challenge.go.example.com', value: '', purpose: 'certificate', status: 'pending' },
      ],
    })
    await Effect.runPromise(f.provide(refreshCustomDomain('domain-1')))
    expect(JSON.parse(f.values().dnsRecordsJson as string)).toEqual([
      { type: 'TXT', host: '_acme-challenge.go.example.com', value: 'token-ecdsa', purpose: 'certificate', status: 'required' },
      { type: 'TXT', host: '_acme-challenge.go.example.com', value: 'token-rsa', purpose: 'certificate', status: 'required' },
    ])
  })

  test('a provider that answers without records keeps the instructions before activation', async () => {
    const f = fixture({ status: 'pending_verification', records: [] })
    Object.assign(f.row, {
      dnsRecordsJson: JSON.stringify([{ type: 'CNAME', host: 'links', value: 'target', purpose: 'routing', status: 'required' }]),
    })
    await Effect.runPromise(f.provide(refreshCustomDomain('domain-1')))
    expect(JSON.parse(f.values().dnsRecordsJson as string)).toEqual([
      { type: 'CNAME', host: 'links', value: 'target', purpose: 'routing', status: 'required' },
    ])
  })

  test('refresh preserves the original activation and provider id when absent remotely', async () => {
    const activeAt = new Date('2026-01-01')
    const f = fixture({ status: 'active', activeAt })
    const result = await Effect.runPromise(f.provide(refreshCustomDomain('domain-1')))
    expect(f.calls).toEqual(['select', 'refresh', 'update'])
    expect(result).toMatchObject({ readiness: 'active', activeAt, providerDomainId: 'old-provider-id' })
  })

  test('refresh sets activation time on first activation', async () => {
    const f = fixture({ status: 'active', providerId: 'new-id' })
    await Effect.runPromise(f.provide(refreshCustomDomain('domain-1')))
    expect(f.values().activeAt).toBeInstanceOf(Date)
    expect(f.values().providerDomainId).toBe('new-id')
  })

  for (const [status, readiness] of [['misconfigured', 'failed'], ['failed', 'failed'], ['pending_dns', 'pending'], ['pending_certificate', 'verifying'], ['unknown', 'verifying']]) {
    test(`refresh maps ${status} to ${readiness}`, async () => {
      const f = fixture({ status })
      await Effect.runPromise(f.provide(refreshCustomDomain('domain-1')))
      expect(f.values().readiness).toBe(readiness)
      expect(f.values().activeAt).toBeNull()
    })
  }

  test('a domain the provider reports active is stored active, with its activation time', async () => {
    const f = fixture({ status: 'active' })
    const row = await Effect.runPromise(f.provide(registerCustomDomain(input)))
    expect(row).toMatchObject({ readiness: 'active' })
    expect(f.values().activeAt).toBeInstanceOf(Date)
  })

  test('local (memory) domains are confirmed on refresh without asking the provider', async () => {
    const f = fixture({ status: 'pending_dns' })
    Object.assign(f.row, { provider: 'memory', dnsRecordsJson: JSON.stringify([{ type: 'CNAME', host: 'links', status: 'required' }]) })
    const result = await Effect.runPromise(f.provide(refreshCustomDomain('domain-1')))
    expect(f.calls).toEqual(['select', 'update'])
    expect(result).toMatchObject({ readiness: 'active' })
    expect(f.values().activeAt).toBeInstanceOf(Date)
    expect(JSON.parse(f.values().dnsRecordsJson as string)).toEqual([{ type: 'CNAME', host: 'links', status: 'verified' }])
  })

  test('missing rows short-circuit without needing a provider', async () => {
    const f = fixture({ missing: true })
    expect(await Effect.runPromise(f.provide(refreshCustomDomain('missing')))).toBeNull()
    expect(await Effect.runPromise(f.provide(removeCustomDomain('missing', 'org-1')))).toBe(false)
    expect(f.calls).toEqual(['select', 'select'])
  })

  test('remove deletes the DB row only after provider removal', async () => {
    const f = fixture()
    expect(await Effect.runPromise(f.provide(removeCustomDomain('domain-1', 'org-1')))).toBe(true)
    expect(f.calls).toEqual(['select', 'remove', 'delete'])
  })

  test('a hostname already in the table is refused before the provider is asked', async () => {
    const f = fixture({ taken: true })
    const error = await Effect.runPromise(Effect.flip(f.provide(registerCustomDomain(input))))
    expect(error).toBeInstanceOf(DomainTaken)
    expect(f.calls).toEqual(['check'])
  })

  test('a hostname the provider says belongs elsewhere is refused without writing', async () => {
    const f = fixture({ fail: 'add', cause: new DomainSdkError('DOMAIN_CONFLICT', 'claimed') })
    const error = await Effect.runPromise(Effect.flip(f.provide(registerCustomDomain(input))))
    expect(error).toBeInstanceOf(DomainTaken)
    expect(f.calls).toEqual(['check', 'add'])
  })

  test('if the row cannot be written, the provider registration is undone', async () => {
    const f = fixture({ fail: 'insert', cause: new Error('D1 unavailable') })
    const error = await Effect.runPromise(Effect.flip(f.provide(registerCustomDomain(input))))
    expect(error).toMatchObject({ _tag: 'BackendError', operation: 'domain.register.insert' })
    expect(f.calls).toEqual(['check', 'add', 'refresh', 'insert', 'remove'])
  })

  test('if another workspace connected it in the meantime, its provider entry is left alone', async () => {
    const f = fixture({ fail: 'insert', cause: new Error('UNIQUE constraint failed: custom_domain.hostname') })
    const error = await Effect.runPromise(Effect.flip(f.provide(registerCustomDomain(input))))
    expect(error).toBeInstanceOf(DomainTaken)
    expect(f.calls).toEqual(['check', 'add', 'refresh', 'insert'])
  })

  for (const [fail, operation, workflow] of [
    ['add', 'domain.register.provider', () => registerCustomDomain(input)],
    ['select', 'domain.refresh.select', () => refreshCustomDomain('domain-1')],
    ['refresh', 'domain.refresh.provider', () => refreshCustomDomain('domain-1')],
    ['update', 'domain.refresh.update', () => refreshCustomDomain('domain-1')],
    ['select', 'domain.remove.select', () => removeCustomDomain('domain-1', 'org-1')],
    ['remove', 'domain.remove.provider', () => removeCustomDomain('domain-1', 'org-1')],
    ['delete', 'domain.remove.delete', () => removeCustomDomain('domain-1', 'org-1')],
  ] as const) {
    test(`${operation} exposes a typed failure and stops the workflow`, async () => {
      const cause = new Error('unavailable')
      const f = fixture({ fail, cause })
      const error = await Effect.runPromise(f.provide(workflow()).pipe(
        Effect.catchTag('BackendError', (error) => Effect.succeed(error)),
      ))
      expect(error).toMatchObject({ _tag: 'BackendError', operation, cause })
      expect(f.calls.at(-1)).toBe(fail)
    })
  }
})
