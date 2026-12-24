import type { customDomain } from '@openlink/db/schema'
import { Effect } from 'effect'
import { operation } from '../effect/operations'
import { Bindings } from '../effect/services/bindings'
import { ServerLog } from '../observability/server-log'

type Domain = Pick<typeof customDomain.$inferSelect, 'id' | 'provider' | 'activeAt'>

/** A failed scheduling call must not undo a registration. Verify DNS can recover a missing or expired run. */
export const watchDomain = Effect.fn('domain.watch')(function* (domain: Domain, action: 'added' | 'checked' | 'removed') {
  if (domain.provider !== 'cloudflare' || (action === 'added' && domain.activeAt)) return
  const workflow = (yield* Bindings).DOMAIN_VERIFICATION
  if (!workflow) return ServerLog.warn('domain.workflow_missing', { domainId: domain.id })
  const id = domain.id
  yield* operation('domain.watch.' + action, async () => {
    if (action === 'added') {
      await workflow.create({ id, params: { domainId: id } })
      return
    }
    const stop = action === 'removed' || domain.activeAt !== null
    const instance = await workflow.get(id).catch(() => null)
    if (!instance) {
      if (!stop) await workflow.create({ id, params: { domainId: id } })
      return
    }
    const { status } = await instance.status()
    // A running check exits on its own after reading the active or deleted row.
    if (stop && (status === 'waiting' || status === 'queued')) await instance.terminate()
    if (!stop && (status === 'complete' || status === 'errored' || status === 'terminated')) await instance.restart()
  })
}, Effect.catchTag('BackendError', () => Effect.void))
