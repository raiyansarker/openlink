import { expect, test } from 'bun:test'
import { link, linkClick, organization, organizationMember, user } from '@openlink/db/schema'
import { eq } from 'drizzle-orm'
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
      peakSummary: 'Peak of 1 click on 2 days',
      dailyClicks: [
        { day: 'Mon', clicks: '1', bar: '██████████' },
        ...['Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => ({ day, clicks: '0', bar: '\u200B' })),
        { day: 'Sun', clicks: '1', bar: '██████████' },
      ],
      topLinks: [{ title: 'Launch', clicks: '2' }],
      settingsUrl: 'https://app.example.com/settings/general?workspace=north-studio',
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
  } as unknown as Parameters<typeof queueWeeklyDigests>[1]
  await queueWeeklyDigests(db, workflow, now.getTime())
  expect(instances).toEqual([{ id: `weekly-${weekEnd}-owner`, params: event }])
  await db.update(organization).set({ weeklyAnalyticsDigest: false }).where(eq(organization.id, 'o1'))
  await queueWeeklyDigests(db, workflow, now.getTime())
  expect(instances).toHaveLength(1)
  expect(await composeEmail(db, env, event)).toBe('digest_disabled_or_empty')
})
