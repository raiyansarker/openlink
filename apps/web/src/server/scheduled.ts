import type { OpenLinkDb } from '@openlink/db'
import { Effect } from 'effect'

import { Bindings } from './effect/services/bindings'
import { Db } from './effect/services/db'
import { queueWeeklyDigests } from './email/weekly-digest'
import type { WorkerBindings } from './env'
import { ServerLog } from './observability/server-log'
import { RateLimiter } from './rate-limit/limiter'

/** Cron schedules in `wrangler.jsonc` (`triggers.crons`). */
export const CRONS = {
  /** Every hour: delete rate-limit windows that have ended. */
  pruneRateLimits: '0 * * * *',
  weeklyDigest: '0 9 * * MON',
} as const

/** The Worker's `scheduled` handler: runs the job for the cron that fired. */
export async function runScheduled(controller: { cron: string; scheduledTime: number }, db: () => OpenLinkDb, env: WorkerBindings) {
  if (controller.cron === CRONS.weeklyDigest) {
    return Effect.runPromise(queueWeeklyDigests(controller.scheduledTime).pipe(
      Effect.provideService(Db, db()),
      Effect.provideService(Bindings, env),
    ))
  }
  if (controller.cron !== CRONS.pruneRateLimits) {
    ServerLog.warn('cron.unknown', { cron: controller.cron })
    return
  }
  try {
    const deleted = await new RateLimiter(db).prune(controller.scheduledTime)
    ServerLog.info('cron.rate_limits_pruned', { deleted })
  } catch (error) {
    // Logged, not rethrown: the next run retries, and a failed run only leaves stale rows behind.
    ServerLog.error('cron.rate_limits_prune_failed', error)
  }
}
