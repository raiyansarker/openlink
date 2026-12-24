// Initialize the server schema scope during Worker startup, before lazy imports.
import './lib/arktype'
import handler from '@tanstack/react-start/server-entry'

import { effectRuntime } from '#/server/effect/runtime'
import { runScheduled } from '#/server/scheduled'

/**
 * Worker entry. TanStack Start serves HTTP; the same Worker hosts the email workflow and
 * runs the crons in `wrangler.jsonc`. `main` points here, and Workflow classes must be exported from it.
 */
export { EmailWorkflow } from '#/server/email/workflow'

export default {
  fetch: handler.fetch,
  scheduled(controller: ScheduledController, _env: unknown, ctx: ExecutionContext) {
    ctx.waitUntil(effectRuntime.runPromise(runScheduled(controller)))
  },
}
