import { expect, test } from 'bun:test'
import { link, linkClick, organization, organizationMember, user } from '@openlink/db/schema'
import { digestVariables, renderEmail } from '@openlink/email'
import { eq } from 'drizzle-orm'
import { Effect } from 'effect'
import { Bindings } from '../effect/services/bindings'
import { Db } from '../effect/services/db'
import type { WorkerBindings } from '../env'
import { CRONS, runScheduled } from '../scheduled'
import { createTestDatabase } from '../testing/sqlite'
import { composeEmail } from './compose'
import { digestWeekEnd, queueWeeklyDigests } from './weekly-digest'

const now = new Date('2026-12-21T09:00:00Z')
const weekEnd = Date.parse('2026-12-21T00:00:00Z')
const env = { BETTER_AUTH_URL: 'https://app.example.com', BETTER_AUTH_SECRET: 'test-secret-that-is-long-enough' }
const event = { type: 'weekly-analytics-digest', memberId: 'owner', weekEnd } as const

async function setup() {
  const { db } = createTestDatabase()
  await db.insert(organization).values([
    { id: 'o1', name: 'North Studio', slug: 'north-studio', createdAt: now, updatedAt: now },
    { id: 'o2', name: 'Other', slug: 'other', createdAt: now, updatedAt: now },
  ])
  await db.insert(user).values([
    { id: 'u1', email: 'ada@example.com', name: 'Ada', emailVerified: true, createdAt: now, updatedAt: now },
    { id: 'u2', email: 'grace@example.com', name: 'Grace', emailVerified: false, createdAt: now, updatedAt: now },
  ])
  await db.insert(organizationMember).values([
    { id: 'owner', organizationId: 'o1', userId: 'u1', role: 'owner', joinedAt: now },
    { id: 'unverified', organizationId: 'o2', userId: 'u2', role: 'owner', joinedAt: now },
  ])
  await db.insert(link).values([
    { id: 'l1', organizationId: 'o1', slug: 'launch', title: 'Launch', destinationUrl: 'https://example.com', createdAt: now, updatedAt: now },
    { id: 'l2', organizationId: 'o2', slug: 'other', destinationUrl: 'https://example.com', createdAt: now, updatedAt: now },
  ])
  const days = ['2026-12-07', '2026-12-14', '2026-12-20', '2026-12-21', '2026-12-20']
  await db.insert(linkClick).values(days.map((day, index) => ({
    id: 'c' + index, organizationId: index === 4 ? 'o2' : 'o1', linkId: index === 4 ? 'l2' : 'l1',
    occurredAt: new Date(day), visitorHash: 'visitor', channel: 'direct', device: 'desktop',
    browser: 'Chrome', os: 'macOS', delivery: 'redirect',
  })))
  return db
}

test('digest includes only complete UTC weeks and the recipient workspace analytics', async () => {
  const db = await setup()
  expect(digestWeekEnd(now.getTime())).toBe(weekEnd)
  expect(await composeEmail(db, env, event)).toMatchObject({
    to: 'ada@example.com',
    message: { template: 'weekly-analytics-digest', props: {
      workspaceName: 'North Studio', clicks: '2', previousClicks: '1', comparison: '100% more clicks than the previous week',
      uniqueVisitors: '1', linksClicked: '1', trend: 'Up 100% from 1 last week',
      peakSummary: 'Peak of 1 click on 2 days',
      dailyClicks: [
        { day: 'Mon', clicks: 1 },
        ...['Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => ({ day, clicks: 0 })),
        { day: 'Sun', clicks: 1 },
      ],
      chartRows: expect.arrayContaining([expect.objectContaining({ highlighted: '\u00A0██\u00A0' })]),
      chartLabels: expect.stringContaining('Sun'),
      chartCounts: expect.stringContaining('0'),
      earlyWeek: 'Mon\u00A01 · Tue\u00A00 · Wed\u00A00 · Thu\u00A00',
      lateWeek: 'Fri\u00A00 · Sat\u00A00 · Sun\u00A01',
      topLinks: [{ title: 'Launch', clicks: '2', share: '100%' }],
      settingsUrl: 'https://app.example.com/settings/general?workspace=north-studio',
    } },
  })
})

test('Loops digest reflects tied peaks, quiet days and missing links', async () => {
  const result = await composeEmail(await setup(), env, event)
  if (typeof result === 'string' || result.message.template !== 'weekly-analytics-digest') throw new Error('Missing digest')
  const props = result.message.props
  const variables = digestVariables(props)
  expect(variables).toMatchObject({
    monClicks: '1', sunClicks: '1', tueClicks: '0', avgClicks: '0.3',
    monBar: '100', sunBar: '100', tueBar: '0',
    topLinks: [{ title: 'Launch', clicks: '2', share: '100%' }],
    analyticsUrl: props.analyticsUrl, settingsUrl: props.settingsUrl,
  })
  const { html, text } = await renderEmail(result.message)
  expect(html).toContain(props.analyticsUrl)
  expect(html).toContain(props.settingsUrl)
  expect(text).toContain('Launch')
  expect(text).not.toContain('Documentation')
  expect(text).toContain('Peak of 1 click on 2 days')
  const dailyClicks = props.dailyClicks.map((day, i) => ({ ...day, clicks: i === 2 ? 12000 : 600 }))
  expect(digestVariables({ ...props, dailyClicks })).toMatchObject({ monClicks: '600', monBar: '10', wedClicks: '12K', wedBar: '100' })
})

test('digest measures reach and link share across the whole week with no previous clicks', async () => {
  const db = await setup()
  await db.delete(linkClick).where(eq(linkClick.id, 'c0'))
  await db.insert(link).values({
    id: 'l3', organizationId: 'o1', slug: 'docs', destinationUrl: 'https://example.com', createdAt: now, updatedAt: now,
  })
  await db.insert(linkClick).values({
    id: 'extra', organizationId: 'o1', linkId: 'l3', occurredAt: new Date('2026-12-20'),
    visitorHash: 'another', channel: 'direct', device: 'desktop', browser: 'Chrome', os: 'macOS', delivery: 'redirect',
  })
  expect(await composeEmail(db, env, event)).toMatchObject({
    message: { props: {
      uniqueVisitors: '2', linksClicked: '2', trend: 'No clicks last week', peakSummary: 'Sunday led with 2 clicks',
      topLinks: [{ title: 'Launch', clicks: '2', share: '66.7%' }, { title: 'docs', clicks: '1', share: '33.3%' }],
    } },
  })
})

test('weekly scheduling targets verified owners and rechecks opt-out before delivery', async () => {
  const db = await setup()
  const instances: unknown[] = []
  const workflow = {
    createBatch: async (batch: { instances: unknown[] }) => {
      instances.push(...batch.instances)
      return { created: [], errors: [] }
    },
  } as unknown as NonNullable<WorkerBindings['EMAIL_WORKFLOW']>
  const queue = runScheduled({ cron: CRONS.weeklyDigest, scheduledTime: now.getTime() }).pipe(
    Effect.provideService(Db, db),
    Effect.provideService(Bindings, { EMAIL_WORKFLOW: workflow } as WorkerBindings),
  )
  await Effect.runPromise(queue)
  expect(instances).toEqual([{ id: `weekly-${weekEnd}-owner`, params: event }])
  await db.update(organization).set({ weeklyAnalyticsDigest: false }).where(eq(organization.id, 'o1'))
  await Effect.runPromise(queue)
  expect(instances).toHaveLength(1)
  expect(await composeEmail(db, env, event)).toBe('digest_disabled_or_empty')
})

test('a rejected workflow batch surfaces a typed backend failure', async () => {
  const db = await setup()
  const cause = new Error('workflows unavailable')
  const workflow = {
    createBatch: () => Promise.reject(cause),
  } as unknown as NonNullable<WorkerBindings['EMAIL_WORKFLOW']>

  await expect(Effect.runPromise(queueWeeklyDigests(now.getTime()).pipe(
    Effect.provideService(Db, db),
    Effect.provideService(Bindings, { EMAIL_WORKFLOW: workflow } as WorkerBindings),
  ))).rejects.toMatchObject({ _tag: 'BackendError', operation: 'email.digest.createBatch', cause })
})
