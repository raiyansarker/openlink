import { expect, test } from 'bun:test'
import { Effect } from 'effect'
import { Bindings } from '../effect/services/bindings'
import type { WorkerBindings } from '../env'
import { watchDomain } from './watch'

const pending = { id: 'domain', provider: 'cloudflare', activeAt: null } as const
const active = { ...pending, activeAt: new Date() }

function setup(status = 'waiting') {
  const calls: unknown[] = []
  const workflow = {
    create: async (options: unknown) => { calls.push(options) },
    get: async (id: string) => {
      expect(id).toBe('domain')
      if (status === 'missing') throw new Error('missing')
      return {
        status: async () => ({ status }),
        terminate: async () => { calls.push('terminate') },
        restart: async () => { calls.push('restart') },
      }
    },
  }
  const env = { DOMAIN_VERIFICATION: workflow } as unknown as WorkerBindings
  const run = (...args: Parameters<typeof watchDomain>) =>
    Effect.runPromise(watchDomain(...args).pipe(Effect.provideService(Bindings, env)))
  return { calls, run }
}

test('only pending Cloudflare registrations start a watcher', async () => {
  const { calls, run } = setup()
  await run(active, 'added')
  await run({ ...pending, provider: 'memory' }, 'added')
  await run(pending, 'added')
  expect(calls).toEqual([{ id: 'domain', params: { domainId: 'domain' } }])
})

test('manual verification and removal stop sleeping checks without starting a duplicate', async () => {
  const { calls, run } = setup()
  await run(pending, 'checked')
  expect(calls).toEqual([])
  await run(active, 'checked')
  await run(pending, 'removed')
  expect(calls).toEqual(['terminate', 'terminate'])
})

test('manual verification can restart an expired run or recover a missing run', async () => {
  const expired = setup('complete')
  await expired.run(pending, 'checked')
  expect(expired.calls).toEqual(['restart'])
  const missing = setup('missing')
  await missing.run(pending, 'checked')
  expect(missing.calls).toEqual([{ id: 'domain', params: { domainId: 'domain' } }])
})
