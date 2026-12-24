import { afterEach, describe, expect, test } from 'bun:test'
import { customDomain, organization, organizationInvite, organizationMember, user, verification } from '@openlink/db/schema'
import { eq } from 'drizzle-orm'
import { Effect, Layer } from 'effect'
import type { WorkerBindings } from '../env'
import { createTestDatabase } from '../testing/sqlite'
import { deliverEmail } from './delivery'
import type { EmailEvent } from './events'
import { EmailDeliveryError, EmailProvider, type OutgoingEmail } from './provider'

const env = {
  BETTER_AUTH_URL: 'https://app.example.com',
  BETTER_AUTH_SECRET: 'test-secret-that-is-at-least-32-characters-long',
  EMAIL_FROM: 'OpenLink <no-reply@example.com>',
} as WorkerBindings

async function setup(fail?: EmailDeliveryError) {
  const { db } = createTestDatabase()
  const now = new Date()
  await db.insert(user).values({ id: 'u1', name: 'Ada', email: 'ada@example.com', emailVerified: true, createdAt: now, updatedAt: now })
  const sent: { email: OutgoingEmail; idempotencyKey: string }[] = []
  const providerLayer = Layer.succeed(EmailProvider, {
    name: 'fake',
    send: (email, { idempotencyKey }) => (fail ? Effect.fail(fail) : Effect.sync(() => void sent.push({ email, idempotencyKey }))),
  })
  return { sent, deps: { db, providerLayer } }
}

describe('deliverEmail', () => {
  test('builds, renders and sends in one go', async () => {
    const { sent, deps } = await setup()
    expect(await deliverEmail(env, { type: 'welcome', userId: 'u1' }, 'run-1', deps)).toBeNull()
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ idempotencyKey: 'run-1', email: { from: env.EMAIL_FROM, to: 'ada@example.com' } })
    expect(sent[0].email.html).toContain('https://app.example.com/dashboard')
  })

  test('an event that no longer applies sends nothing and does not fail', async () => {
    const { sent, deps } = await setup()
    expect(await deliverEmail(env, { type: 'welcome', userId: 'deleted' }, 'run-1', deps)).toBeNull()
    expect(await deliverEmail(env, { type: 'email-verification', userId: 'u1' }, 'run-2', deps)).toBeNull()
    // A run started by an older deploy, with the old params shape.
    expect(await deliverEmail(env, { to: 'ada@example.com', message: {} } as never, 'run-3', deps)).toBeNull()
    expect(sent).toHaveLength(0)
  })

  test('a failure reason never includes the provider text', async () => {
    const error = new EmailDeliveryError({ message: 'SES 400 MessageRejected: Email address is not verified: ada@example.com', retryable: false })
    const { deps } = await setup(error)
    expect(await deliverEmail(env, { type: 'welcome', userId: 'u1' }, 'run-1', deps)).toEqual({ retryable: false, reason: 'SES 400 MessageRejected' })
  })
})

const loops = {
  ...env,
  LOOPS_API_KEY: ' test-key\n',
  LOOPS_TRANSACTIONAL_IDS: {
    welcome: ' welcome-id ',
    'workspace-invite': 'invite-id',
    'member-joined': 'joined-id',
    'email-verification': 'verify-id',
    'password-reset': 'reset-id',
    'security-alert': 'alert-id',
  },
  AWS_SES_ACCESS_KEY_ID: 'example',
  AWS_SES_SECRET_ACCESS_KEY: 'secret',
  AWS_SES_REGION: 'us-east-1',
}

describe('production email selection', () => {
  const realFetch = globalThis.fetch
  afterEach(() => {
    globalThis.fetch = realFetch
  })

  function captureRequests(status: number) {
    const requests: Request[] = []
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push(new Request(input, init))
      return new Response('{}', { status })
    }) as typeof fetch
    return requests
  }

  async function deliver(bindings: WorkerBindings, status: number) {
    const { deps } = await setup()
    const requests = captureRequests(status)
    const result = await deliverEmail(bindings, { type: 'welcome', userId: 'u1' }, 'run-1', { db: deps.db })
    return { result, requests }
  }

  test('prefers Loops and passes template variables and the workflow key', async () => {
    const { result, requests } = await deliver(loops, 200)
    expect(result).toBeNull()
    expect(requests).toHaveLength(1)
    const [request] = requests
    expect(request.url).toBe('https://app.loops.so/api/v1/transactional')
    expect(request.headers.get('authorization')).toBe('Bearer test-key')
    expect(request.headers.get('idempotency-key')).toBe('run-1')
    expect(await request.json()).toMatchObject({
      email: 'ada@example.com',
      transactionalId: 'welcome-id',
      addToAudience: false,
      dataVariables: { name: 'Ada', dashboardUrl: 'https://app.example.com/dashboard' },
    })
  })

  test('domain activation goes only to the current verified owner while the domain is active', async () => {
    const { deps: { db } } = await setup()
    const now = new Date()
    await db.insert(organization).values({ id: 'org', name: 'Acme', slug: 'acme', createdAt: now, updatedAt: now })
    await db.insert(organizationMember).values({ id: 'owner', userId: 'u1', organizationId: 'org', role: 'owner', joinedAt: now })
    await db.insert(customDomain).values({
      id: 'd', organizationId: 'org', hostname: 'go.example.com', provider: 'cloudflare',
      readiness: 'active', activeAt: now, createdAt: now, updatedAt: now,
    })
    const requests = captureRequests(200)
    const send = () => deliverEmail({ ...loops, LOOPS_DOMAIN_READY_ID: 'domain-id' },
      { type: 'domain-ready', domainId: 'd', memberId: 'owner' }, 'domain-d', { db })
    expect(await send()).toBeNull()
    expect(await requests[0].json()).toMatchObject({
      email: 'ada@example.com', transactionalId: 'domain-id', addToAudience: false,
      dataVariables: {
        hostname: 'go.example.com', workspaceName: 'Acme', workspaceUrl: env.BETTER_AUTH_URL + '/w/acme', baseUrl: env.BETTER_AUTH_URL,
      },
    })
    await db.update(user).set({ emailVerified: false })
    await send()
    await db.update(user).set({ emailVerified: true })
    await db.update(organizationMember).set({ role: 'member' })
    await send()
    await db.update(organizationMember).set({ role: 'owner' })
    await db.update(customDomain).set({ readiness: 'pending' })
    await send()
    await db.delete(customDomain)
    await send()
    expect(requests).toHaveLength(1)
  })

  test('routes auth and workspace events from SQLite to the corresponding Loops templates', async () => {
    const { deps } = await setup()
    const { db } = deps
    const now = new Date()
    const expiresAt = new Date(now.getTime() + 3600000)
    await db.update(user).set({ emailVerified: false }).where(eq(user.id, 'u1'))
    await db.insert(verification).values({ id: 'v1', identifier: 'reset-password:test-token', value: 'u1', expiresAt, createdAt: now })
    await db.insert(user).values({ id: 'u2', name: 'Grace', email: 'grace@example.com', emailVerified: true, createdAt: now, updatedAt: now })
    await db.insert(organization).values({ id: 'o1', name: 'Acme', slug: 'acme', createdAt: now, updatedAt: now })
    await db.insert(organizationInvite).values({
      id: 'i1', tokenHash: 'h1', organizationId: 'o1', createdByUserId: 'u1', email: 'grace@example.com',
      role: 'member', kind: 'member', createdAt: now, expiresAt,
    })

    const baseUrl = env.BETTER_AUTH_URL
    async function check(event: EmailEvent, transactionalId: string, variables: object, email = 'ada@example.com') {
      const requests = captureRequests(200)
      expect(await deliverEmail(loops, event, event.type, { db })).toBeNull()
      expect(requests).toHaveLength(1)
      expect(requests[0].headers.get('idempotency-key')).toBe(event.type)
      expect(await requests[0].json()).toMatchObject({
        email, transactionalId, addToAudience: false,
        dataVariables: { baseUrl, logoUrl: baseUrl + '/logo192.png', ...variables },
      })
    }

    await check({ type: 'email-verification', userId: 'u1' }, 'verify-id', {
      name: 'Ada', verifyUrl: expect.stringContaining('/api/auth/verify-email?token='), expiresIn: '1 hour',
    })
    await check({ type: 'password-reset', userId: 'u1' }, 'reset-id', {
      name: 'Ada', resetUrl: expect.stringContaining('/api/auth/reset-password/test-token'), expiresIn: '1 hour',
    })
    await check({ type: 'password-changed', userId: 'u1', occurredAt: now.getTime(), device: 'Chrome', location: 'Dhaka' }, 'alert-id', {
      name: 'Ada', event: 'Your password was changed', device: 'Chrome', location: 'Dhaka',
      occurredAt: expect.stringContaining('UTC'), securityUrl: baseUrl + '/settings/devices',
    })
    await check({ type: 'workspace-invite', inviteId: 'i1', inviterUserId: 'u1' }, 'invite-id', {
      workspaceName: 'Acme', inviterName: 'Ada', role: 'Member', inviteUrl: baseUrl + '/invite/i1', expiresAt: expect.any(String),
    }, 'grace@example.com')

    await db.update(organizationInvite).set({ acceptedAt: now }).where(eq(organizationInvite.id, 'i1'))
    await db.insert(organizationMember).values([
      { id: 'm1', organizationId: 'o1', userId: 'u1', role: 'owner', joinedAt: now },
      { id: 'm2', organizationId: 'o1', userId: 'u2', role: 'member', joinedAt: now },
    ])
    await check({ type: 'invite-accepted', inviteId: 'i1', memberUserId: 'u2' }, 'joined-id', {
      recipientName: 'Ada', memberName: 'Grace', workspaceName: 'Acme', role: 'Member', workspaceUrl: baseUrl + '/w/acme',
    })
  })

  test('a network failure is retryable without exposing request details', async () => {
    const { deps } = await setup()
    globalThis.fetch = (async () => {
      throw new Error('ada@example.com')
    }) as unknown as typeof fetch
    expect(await deliverEmail(loops, { type: 'welcome', userId: 'u1' }, 'run-1', { db: deps.db })).toEqual({
      retryable: true, reason: 'Loops request failed',
    })
  })

  test('incomplete Loops configuration leaves SES active', async () => {
    const { requests } = await deliver({ ...loops, LOOPS_TRANSACTIONAL_IDS: { welcome: 'id' } }, 200)
    expect(requests[0].url).toContain('amazonaws.com')
  })

  test('duplicate sends succeed and Loops failures never trigger another provider', async () => {
    expect((await deliver(loops, 409)).result).toBeNull()
    for (const status of [400, 429, 503]) {
      const { result, requests } = await deliver(loops, status)
      expect(requests).toHaveLength(1)
      expect(result).toEqual({ retryable: status !== 400, reason: `Loops ${status}` })
    }
  })

  test('missing providers fail without retry', async () => {
    const { result, requests } = await deliver(env, 200)
    expect(result?.retryable).toBe(false)
    expect(requests).toHaveLength(0)
  })
})
