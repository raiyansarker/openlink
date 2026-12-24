import { link, linkClick, organization, organizationMember, user } from '@openlink/db/schema'
import { and, count, countDistinct, desc, eq, exists, gt, gte, lt, sql } from 'drizzle-orm'
import { Effect } from 'effect'

import { operation, type BackendError } from '../effect/operations'
import { Bindings } from '../effect/services/bindings'
import { Db } from '../effect/services/db'
import { ServerLog } from '../observability/server-log'
import type { EmailEvent } from './events'
import type { EmailDraft } from './job'

const DAY = 86_400_000
const WEEK = 7 * DAY
const BATCH_SIZE = 50
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
type DigestEvent = Extract<EmailEvent, { type: 'weekly-analytics-digest' }>
type DigestProps = Extract<EmailDraft, { template: 'weekly-analytics-digest' }>['props']
type DigestReport = {
  to: string
  workspaceSlug: string
  props: Omit<DigestProps, 'analyticsUrl' | 'settingsUrl'>
}

/** Fixed-width lines keep the graph aligned in the Loops editor's monospace text. */
export function formatHostedClickChart(days: DigestProps['dailyClicks']) {
  const cell = (text: string) => text.padStart(Math.floor((4 + text.length) / 2), '\u00A0').padEnd(4, '\u00A0')
  const peak = Math.max(...days.map(({ clicks }) => clicks))
  const peakIndex = days.findIndex(({ clicks }) => clicks === peak)
  const heights = days.map(({ clicks }) => clicks ? Math.max(1, Math.round(clicks / peak * 8)) : 0)
  const chartRows = Array.from({ length: 8 }, (_, row) => {
    const cells = heights.map((height) => cell(height >= 8 - row ? '██' : ''))
    // Required Loops values must contain a non-whitespace character.
    return {
      mutedLeft: cells.slice(0, peakIndex).join('') + '\u200B',
      highlighted: cells[peakIndex],
      mutedRight: cells.slice(peakIndex + 1).join('') + '\u200B',
    }
  })
  // Loops pads each colored text span, so reserve the same gaps on the caption lines.
  const formatCaption = (cells: string[]) => [
    cells.slice(0, peakIndex).join(''),
    cells[peakIndex],
    cells.slice(peakIndex + 1).join(''),
  ].join('\u00A0')
  const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 0 })
  return {
    chartRows,
    chartLabels: formatCaption(days.map(({ day }) => cell(day))),
    chartCounts: formatCaption(days.map(({ clicks }) => cell(clicks <= 9999 ? String(clicks) : compact.format(clicks)))),
  }
}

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
  event: DigestEvent,
): Effect.fn.Return<DigestReport | 'digest_disabled_or_empty', BackendError, Db> {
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
  const [days, previous, topLinks, [reach]] = yield* Effect.all([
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
    // Count across the entire week so repeat visitors on different days count once.
    operation('email.digest.reach', () => db.select({
      uniqueVisitors: countDistinct(linkClick.visitorHash),
      linksClicked: countDistinct(linkClick.linkId),
    }).from(linkClick).where(and(scope, gte(linkClick.occurredAt, start), lt(linkClick.occurredAt, end)))),
  ], { concurrency: 3 })
  const total = days.reduce((sum, row) => sum + row.clicks, 0)
  if (!total) return 'digest_disabled_or_empty'

  const format = new Intl.NumberFormat('en-US')
  const lastTotal = previous[0].clicks
  const difference = total - lastTotal
  const percent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 })
  const change = percent.format(Math.abs(difference) / (lastTotal || 1))
  const comparison = lastTotal === 0
    ? 'No clicks recorded the previous week'
    : difference === 0
      ? 'Same as the previous week'
      : `${change} ${difference > 0 ? 'more' : 'fewer'} clicks than the previous week`

  const trend = lastTotal === 0
    ? 'No clicks last week'
    : difference === 0
      ? 'Unchanged from last week'
      : `${difference > 0 ? 'Up' : 'Down'} ${change} from ${format.format(lastTotal)} last week`
  const dates = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
  const counts = new Map(days.map((row) => [row.day, row.clicks]))
  const peak = Math.max(...days.map((row) => row.clicks))
  const busiestDays = WEEKDAYS.filter((_, index) => counts.get(start.getTime() + index * DAY) === peak)
  const peakCount = `${format.format(peak)} ${peak === 1 ? 'click' : 'clicks'}`
  const peakSummary = busiestDays.length === 1
    ? `${busiestDays[0]} led with ${peakCount}`
    : `Peak of ${peakCount} on ${busiestDays.length} days`
  const dailyClicks = WEEKDAYS.map((day, index) => ({
    day: day.slice(0, 3),
    clicks: counts.get(start.getTime() + index * DAY) ?? 0,
  }))
  const formatDays = (days: typeof dailyClicks) =>
    days.map(({ day, clicks }) => `${day}\u00A0${format.format(clicks)}`).join(' · ')

  return {
    to: owner.email,
    workspaceSlug: owner.slug,
    props: {
      workspaceName: owner.name,
      period: dates.formatRange(start, new Date(event.weekEnd - DAY)),
      trend,
      uniqueVisitors: format.format(reach.uniqueVisitors),
      linksClicked: format.format(reach.linksClicked),
      clicks: format.format(total),
      previousClicks: format.format(lastTotal),
      comparison,
      peakSummary,
      dailyClicks,
      ...formatHostedClickChart(dailyClicks),
      earlyWeek: formatDays(dailyClicks.slice(0, 4)),
      lateWeek: formatDays(dailyClicks.slice(4)),
      topLinks: topLinks.map((row) => ({
        title: row.title?.trim() || row.slug,
        clicks: format.format(row.clicks),
        share: row.clicks / total < 0.001 ? '<0.1%' : percent.format(row.clicks / total),
      })),
    },
  }
})
