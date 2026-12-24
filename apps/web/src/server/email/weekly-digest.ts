import { link, linkClick, organization, organizationMember, user } from '@openlink/db/schema'
import { and, count, desc, eq, exists, gt, gte, lt, sql } from 'drizzle-orm'
import { Effect } from 'effect'

import { operation, type BackendError } from '../effect/operations'
import { Bindings } from '../effect/services/bindings'
import { Db } from '../effect/services/db'
import type { WorkerBindings } from '../env'
import { ServerLog } from '../observability/server-log'
import type { EmailEvent } from './events'
import { EmailFormat } from './format'
import type { EmailDraft } from './job'

const DAY = 86_400_000
const WEEK = 7 * DAY
const BATCH_SIZE = 50
const TREND_BARS = ['⎽', '▁', '▂', '▃', '▄', '▅', '▆', '▇', '█']
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
type DigestEvent = Extract<EmailEvent, { type: 'weekly-analytics-digest' }>

/** Monday at midnight UTC, including when the schedule runs later that morning. */
export function digestWeekEnd(scheduledTime: number) {
  const date = new Date(scheduledTime)
  return Math.floor(scheduledTime / DAY) * DAY - ((date.getUTCDay() + 6) % 7) * DAY
}

function eligibleOwner() {
  return and(eq(organization.weeklyAnalyticsDigest, true), eq(organizationMember.role, 'owner'), eq(user.emailVerified, true))
}

/** IDs are stable across cron replays. Workflow params contain neither addresses nor analytics. */
export const queueWeeklyDigests = Effect.fn('email.queueWeeklyDigests')(function* (scheduledTime: number) {
  const { EMAIL_WORKFLOW: workflow, LOOPS_API_KEY, LOOPS_TRANSACTIONAL_IDS } = yield* Bindings
  if (!workflow) return ServerLog.warn('email.workflow_missing', { type: 'weekly-analytics-digest' })
  if (LOOPS_API_KEY?.trim() && !LOOPS_TRANSACTIONAL_IDS?.['weekly-analytics-digest']?.trim()) {
    return ServerLog.warn('email.digest_template_missing', {})
  }

  const db = yield* Db
  const weekEnd = digestWeekEnd(scheduledTime)
  const clickedThisWeek = db.select({ one: sql<number>`1` }).from(linkClick).where(and(
    eq(linkClick.organizationId, organization.id),
    gte(linkClick.occurredAt, new Date(weekEnd - WEEK)),
    lt(linkClick.occurredAt, new Date(weekEnd)),
  ))
  let cursor: string | undefined
  while (true) {
    const owners = yield* operation('email.digest.eligibleOwners', () => db.select({ id: organizationMember.id })
      .from(organizationMember)
      .innerJoin(organization, eq(organization.id, organizationMember.organizationId))
      .innerJoin(user, eq(user.id, organizationMember.userId))
      .where(and(eligibleOwner(), exists(clickedThisWeek), cursor === undefined ? undefined : gt(organizationMember.id, cursor)))
      .orderBy(organizationMember.id)
      .limit(BATCH_SIZE))
    if (!owners.length) return
    const result = yield* operation('email.digest.createBatch', () => workflow.createBatch({
      instances: owners.map(({ id }) => ({
        id: `weekly-${weekEnd}-${id}`,
        params: { type: 'weekly-analytics-digest', memberId: id, weekEnd },
      })),
    }))
    if (result.errors.length) ServerLog.warn('email.digest_queue_errors', { weekEnd, codes: result.errors.map(({ code }) => code) })
    if (owners.length < BATCH_SIZE) return
    cursor = owners[owners.length - 1].id
  }
})

export const composeWeeklyDigest = Effect.fn('email.composeWeeklyDigest')(function* (
  env: Pick<WorkerBindings, 'BETTER_AUTH_URL'>,
  event: DigestEvent,
): Effect.fn.Return<{ to: string; draft: EmailDraft } | 'digest_disabled_or_empty', BackendError, Db> {
  const db = yield* Db
  const start = new Date(event.weekEnd - WEEK)
  const end = new Date(event.weekEnd)
  const previousStart = new Date(event.weekEnd - 2 * WEEK)
  const [owner] = yield* operation('email.digest.owner', () => db.select({ organizationId: organization.id, name: organization.name, slug: organization.slug, email: user.email })
    .from(organizationMember)
    .innerJoin(organization, eq(organization.id, organizationMember.organizationId))
    .innerJoin(user, eq(user.id, organizationMember.userId))
    .where(and(eq(organizationMember.id, event.memberId), eligibleOwner()))
    .limit(1))
  if (!owner) return 'digest_disabled_or_empty'

  const scope = eq(linkClick.organizationId, owner.organizationId)
  const clicks = count()
  // The click timestamp is stored in milliseconds. Group into UTC day starts.
  const day = sql<number>`cast(${linkClick.occurredAt} / ${DAY} as integer) * ${DAY}`
  const [days, previous, topLinks] = yield* Effect.all([
    operation('email.digest.dailyClicks', () => db.select({ day, clicks }).from(linkClick)
      .where(and(scope, gte(linkClick.occurredAt, start), lt(linkClick.occurredAt, end)))
      .groupBy(day)),
    operation('email.digest.previousClicks', () => db.select({ clicks }).from(linkClick)
      .where(and(scope, gte(linkClick.occurredAt, previousStart), lt(linkClick.occurredAt, start)))),
    operation('email.digest.topLinks', () => db.select({ title: link.title, slug: link.slug, clicks }).from(linkClick)
      .innerJoin(link, and(eq(link.id, linkClick.linkId), eq(link.organizationId, owner.organizationId)))
      .where(and(scope, gte(linkClick.occurredAt, start), lt(linkClick.occurredAt, end)))
      .groupBy(link.id)
      .orderBy(desc(clicks), link.id)
      .limit(3)),
  ], { concurrency: 3 })
  const total = days.reduce((sum, row) => sum + row.clicks, 0)
  if (!total) return 'digest_disabled_or_empty'

  const format = new Intl.NumberFormat('en-US')
  const lastTotal = previous[0].clicks
  const difference = total - lastTotal
  const percent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 }).format(Math.abs(difference) / (lastTotal || 1))
  const comparison = lastTotal === 0
    ? 'No clicks recorded the previous week'
    : difference === 0
      ? 'Same as the previous week'
      : `${percent} ${difference > 0 ? 'more' : 'fewer'} clicks than the previous week`

  const counts = new Map(days.map((row) => [row.day, row.clicks]))
  const peak = Math.max(...days.map((row) => row.clicks))
  const busiestDays = WEEKDAYS.filter((_, index) => counts.get(start.getTime() + index * DAY) === peak)
  const peakCount = `${format.format(peak)} ${peak === 1 ? 'click' : 'clicks'}`
  const peakSummary = busiestDays.length === 1
    ? `Busiest day: ${busiestDays[0]} · ${peakCount}`
    : `Peak of ${peakCount} on ${busiestDays.length} days`
  const dailyClicks = WEEKDAYS.map((day, index) => ({
    day: day.slice(0, 3),
    clicks: counts.get(start.getTime() + index * DAY) ?? 0,
  }))
  // Seven bottom-aligned glyphs fit in the hosted email without a remote image.
  const dailyTrend = dailyClicks.map(({ clicks }) =>
    TREND_BARS[clicks === 0 ? 0 : Math.max(1, Math.floor(clicks / peak * 8))],
  ).join(' ')
  const formatDays = (days: typeof dailyClicks) =>
    days.map(({ day, clicks }) => `${day}\u00A0${format.format(clicks)}`).join(' · ')

  return {
    to: owner.email,
    draft: {
      template: 'weekly-analytics-digest',
      props: {
        workspaceName: owner.name,
        period: `${EmailFormat.date(start)} – ${EmailFormat.date(new Date(event.weekEnd - DAY))}`,
        clicks: format.format(total),
        previousClicks: format.format(lastTotal),
        comparison,
        peakSummary,
        dailyTrend,
        earlyWeek: formatDays(dailyClicks.slice(0, 4)),
        lateWeek: formatDays(dailyClicks.slice(4)),
        topLinks: topLinks.map((row) => ({ title: row.title || row.slug, clicks: format.format(row.clicks) })),
        analyticsUrl: new URL(`/w/${encodeURIComponent(owner.slug)}/analytics`, env.BETTER_AUTH_URL).href,
        settingsUrl: new URL(`/settings/general?workspace=${encodeURIComponent(owner.slug)}`, env.BETTER_AUTH_URL).href,
      },
    },
  }
})
