import type { OpenLinkDb } from '@openlink/db'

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
    if (!env.EMAIL_WORKFLOW) return ServerLog.warn('email.workflow_missing', { type: 'weekly-analytics-digest' })
    if (env.LOOPS_API_KEY?.trim() && !env.LOOPS_TRANSACTIONAL_IDS?.['weekly-analytics-digest']?.trim()) {
      return ServerLog.warn('email.digest_template_missing', {})
    }
    await queueWeeklyDigests(db(), env.EMAIL_WORKFLOW, controller.scheduledTime)
    return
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
