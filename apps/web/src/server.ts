// Initialize schema scopes during Worker startup, while code generation is still
// allowed: our own jitless scope, and the contract definitions oRPC builds on
// ArkType's global scope, which a per-scope setting cannot reach.
import './lib/arktype'
import '@openlink/contracts'
import handler from '@tanstack/react-start/server-entry'

import { effectRuntime } from '#/server/effect/runtime'
import { runScheduled } from '#/server/scheduled'

/**
 * Worker entry. TanStack Start serves HTTP; the same Worker hosts the domain and email workflows and
 * runs the crons in `wrangler.jsonc`. `main` points here, and Workflow classes must be exported from it.
 */
export { DomainVerificationWorkflow } from '#/server/domain/workflow'
export { EmailWorkflow } from '#/server/email/workflow'

export default {
  fetch: handler.fetch,
  scheduled(controller: ScheduledController, _env: unknown, ctx: ExecutionContext) {
    ctx.waitUntil(effectRuntime.runPromise(runScheduled(controller)))
  },
}
