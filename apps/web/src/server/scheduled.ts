import { Effect, Match } from 'effect'

import { operation } from './effect/operations'
import { Db } from './effect/services/db'
import { queueWeeklyDigests } from './email/weekly-digest'
import { ServerLog } from './observability/server-log'
import { RateLimiter } from './rate-limit/limiter'

/** Cron schedules in `wrangler.jsonc` (`triggers.crons`). */
export const CRONS = {
  /** Every hour: delete rate-limit windows that have ended. */
  pruneRateLimits: '0 * * * *',
  weeklyDigest: '0 9 * * MON',
} as const

const pruneRateLimits = Effect.fn('cron.pruneRateLimits')(
  function* (scheduledTime: number) {
    const db = yield* Db
    const deleted = yield* operation('rateLimit.prune', () => new RateLimiter(() => db).prune(scheduledTime))
    ServerLog.info('cron.rate_limits_pruned', { deleted })
  },
  // A failed run leaves stale rows for the next hourly prune.
  Effect.catchTag('BackendError', (error) => Effect.sync(() => ServerLog.error('cron.rate_limits_prune_failed', error.cause))),
)

/** Select the scheduled job. The Worker entry point supplies the runtime. */
export const runScheduled = ({ cron, scheduledTime }: { cron: string; scheduledTime: number }) =>
  Match.value(cron).pipe(
    Match.when(CRONS.weeklyDigest, () => queueWeeklyDigests(scheduledTime)),
    Match.when(CRONS.pruneRateLimits, () => pruneRateLimits(scheduledTime)),
    Match.orElse(() => Effect.sync(() => ServerLog.warn('cron.unknown', { cron }))),
  )
