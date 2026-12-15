import { afterEach, describe, expect, test } from 'bun:test'
import type { Database } from 'bun:sqlite'
import { organization, organizationMember, user } from '@openlink/db/schema'
import { and, eq } from 'drizzle-orm'
import { ORPCError } from '@orpc/server'
import { Effect } from 'effect'

import type { ApiKeyScope } from '#/server/auth/api-keys'
import { createApiKeyRecord, revokeApiKeyRecord } from '#/server/apikeys/service'
import { createTestAuth, signUpTestUser } from '#/server/testing/auth'
import { createTestDatabase } from '#/server/testing/sqlite'
import {
  requireOrgMemberEffect,
  requireOrgOwnerEffect,
  requireUserPrincipal,
  requireWorkspaceKeyManager,
} from './access'
import { principalUserId, requirePrincipal } from './principal'
import { Auth } from './services/auth'
import { Db } from './services/db'
import { WorkerRequest } from './services/request'

const databases: Database[] = []
afterEach(() => {
  for (const database of databases.splice(0)) database.close()
})

/** `foreignKeys` mirrors production D1, which enforces them; most fixtures seed partial graphs. */
async function setup({ foreignKeys = false }: { foreignKeys?: boolean } = {}) {
  const { sqlite, adapter, db } = createTestDatabase({ foreignKeys })
  databases.push(sqlite)
  const now = new Date()
  adapter.insert(organization).values([
    { id: 'o1', name: 'Acme', slug: 'acme', createdAt: now, updatedAt: now },
    { id: 'o2', name: 'Other', slug: 'other', createdAt: now, updatedAt: now },
  ]).run()
  adapter.insert(user).values({ id: 'u1', name: 'Ada', email: 'ada@example.com', createdAt: now, updatedAt: now }).run()
  adapter.insert(organizationMember).values({ id: 'm1', organizationId: 'o1', userId: 'u1', role: 'member', joinedAt: now }).run()

  // Keys are issued through the real Better Auth API key plugin by an owner of both workspaces.
  const auth = createTestAuth(adapter)
  const keymaker = await signUpTestUser(auth, 'keymaker@example.com')
  adapter.insert(organizationMember).values([
    { id: 'm2', organizationId: 'o1', userId: keymaker.userId, role: 'owner', joinedAt: now },
    { id: 'm3', organizationId: 'o2', userId: keymaker.userId, role: 'owner', joinedAt: now },
  ]).run()

  let cookieUser: { id: string; name: string; email: string; createdAt: string } | null = null
  const getSession = async () => (cookieUser ? { session: { id: 's1' }, user: cookieUser } : null)
  const signIn = () => {
    cookieUser = { id: 'u1', name: 'Ada', email: 'ada@example.com', createdAt: now.toISOString() }
  }
  const signInAsKeymaker = () => {
    cookieUser = { id: keymaker.userId, name: 'Keymaker', email: 'keymaker@example.com', createdAt: now.toISOString() }
  }

  const run = <A, E, R>(effect: Effect.Effect<A, E, R>, headers: Record<string, string> = {}) =>
    Effect.runPromise(
      effect.pipe(
        Effect.provideService(WorkerRequest, new Request('http://localhost/api/v1/x', { headers })),
        Effect.provideService(Db, db),
        Effect.provideService(Auth, Effect.succeed({ ...auth, api: { ...auth.api, getSession } } as never)),
      ) as Effect.Effect<A, E, R, never>,
    )
  const fail = <A, E, R>(effect: Effect.Effect<A, E, R>, headers: Record<string, string> = {}) =>
    run(Effect.flip(effect), headers)

  const workspaceKey = (scopes: ApiKeyScope[], organizationId = 'o1') =>
    run(createApiKeyRecord({
      kind: 'workspace',
      ownerId: organizationId,
      name: `${organizationId} key`,
      grant: { scopes, workspaces: [organizationId] },
      createdByUserId: keymaker.userId,
    })).then(({ secret }) => ({ authorization: `Bearer ${secret}` }))

  const personalKey = (scopes: ApiKeyScope[], workspaces = ['o1'], ownerId = keymaker.userId) =>
    run(createApiKeyRecord({
      kind: 'user',
      ownerId,
      name: 'personal',
      grant: { scopes, workspaces },
      createdByUserId: keymaker.userId,
    })).then(({ secret }) => ({ authorization: `Bearer ${secret}` }))

  const setRole = (role: 'owner' | 'admin' | 'member' | 'viewer', organizationId = 'o1', userId = keymaker.userId) =>
    adapter.update(organizationMember).set({ role })
      .where(and(eq(organizationMember.organizationId, organizationId), eq(organizationMember.userId, userId))).run()
  const dropMembership = (organizationId = 'o1', userId = keymaker.userId) =>
    adapter.delete(organizationMember)
      .where(and(eq(organizationMember.organizationId, organizationId), eq(organizationMember.userId, userId))).run()

  const addMembership = (role: 'owner' | 'admin' | 'member' | 'viewer', organizationId = 'o1', userId = keymaker.userId) =>
    adapter.insert(organizationMember)
      .values({ id: crypto.randomUUID(), organizationId, userId, role, joinedAt: now }).run()

  const deleteWorkspace = (id: string) => adapter.delete(organization).where(eq(organization.id, id)).run()

  const deleteUser = (id: string) => adapter.delete(user).where(eq(user.id, id)).run()

  return {
    run, fail, workspaceKey, personalKey, signIn, signInAsKeymaker, keymaker,
    setRole, dropMembership, addMembership, deleteUser, deleteWorkspace,
  }
}

const code = (error: unknown) => (error instanceof ORPCError ? error.code : String(error))

describe('requirePrincipal', () => {
  test('rejects anonymous requests', async () => {
    const t = await setup()
    expect(code(await t.fail(requirePrincipal))).toBe('UNAUTHORIZED')
  })

  test('a signed-in member is a user principal', async () => {
    const t = await setup()
    t.signIn()
    const principal = await t.run(requirePrincipal)
    expect(principal.apiKey).toBeUndefined()
    expect(principal.session.user.id).toBe('u1')
    expect(principalUserId(principal)).toBe('u1')
  })

  test('a workspace key is the workspace’s own principal, with no user id', async () => {
    const t = await setup()
    const principal = await t.run(requirePrincipal, await t.workspaceKey(['links:read']))
    expect(principal.apiKey).toMatchObject({ kind: 'workspace', ownerId: 'o1' })
    expect(principalUserId(principal)).toBeNull()
    expect(principal.session.user.id.startsWith('apikey:')).toBe(true)
  })

  test('a personal key is its owner: same user id, and writes are attributed to them', async () => {
    const t = await setup()
    const principal = await t.run(requirePrincipal, await t.personalKey(['links:read']))
    expect(principal.apiKey).toMatchObject({ kind: 'user', ownerId: t.keymaker.userId })
    expect(principal.session.user.id).toBe(t.keymaker.userId)
    expect(principal.session.user.name).toBe('keymaker')
    expect(principalUserId(principal)).toBe(t.keymaker.userId)
  })

  test('a personal key dies with the person who owns it', async () => {
    const t = await setup()
    const headers = await t.personalKey(['links:read'])
    expect(principalUserId(await t.run(requirePrincipal, headers))).toBe(t.keymaker.userId)

    // The key row survives; the person does not.
    t.deleteUser(t.keymaker.userId)
    expect(code(await t.fail(requirePrincipal, headers))).toBe('UNAUTHORIZED')
  })

  test('an invalid key is rejected and never falls back to the cookie session', async () => {
    const t = await setup()
    t.signIn()
    expect(code(await t.fail(requirePrincipal, { authorization: 'Bearer sk_forged' }))).toBe('UNAUTHORIZED')
  })

  test('other bearer tokens are ignored in favour of the cookie session', async () => {
    const t = await setup()
    t.signIn()
    const principal = await t.run(requirePrincipal, { authorization: 'Bearer something-else' })
    expect(principal.session.user.id).toBe('u1')
    const t2 = await setup()
    expect(code(await t2.fail(requirePrincipal, { authorization: 'Bearer something-else' }))).toBe('UNAUTHORIZED')
  })
})

describe('workspace access with API keys', () => {
  test('a workspace key acts as admin inside its own workspace and nowhere else', async () => {
    const t = await setup()
    const headers = await t.workspaceKey(['links:read'])
    expect((await t.run(requireOrgMemberEffect('o1', 'links:read'), headers)).membership.role).toBe('admin')
    expect(code(await t.fail(requireOrgMemberEffect('o2', 'links:read'), headers))).toBe('FORBIDDEN')
  })

  test('a personal key reaches only the workspaces it was granted', async () => {
    const t = await setup()
    const headers = await t.personalKey(['links:read'], ['o1'])
    expect((await t.run(requireOrgMemberEffect('o1', 'links:read'), headers)).membership.role).toBe('owner')
    expect(code(await t.fail(requireOrgMemberEffect('o2', 'links:read'), headers))).toBe('FORBIDDEN')

    const both = await t.personalKey(['links:read'], ['o1', 'o2'])
    expect((await t.run(requireOrgMemberEffect('o2', 'links:read'), both)).membership.role).toBe('owner')
  })

  test('the scopes decide what a key may do', async () => {
    const t = await setup()
    const readOnly = await t.personalKey(['links:read'])
    await t.run(requireOrgMemberEffect('o1', 'links:read'), readOnly)
    expect(code(await t.fail(requireOrgMemberEffect('o1', 'links:write'), readOnly))).toBe('FORBIDDEN')

    const writer = await t.workspaceKey(['links:read', 'links:write'])
    await t.run(requireOrgMemberEffect('o1', 'links:write'), writer)
    expect(code(await t.fail(requireOrgMemberEffect('o1', 'domains:write'), writer))).toBe('FORBIDDEN')
  })

  test('a key is capped by its owner’s rank, not just its own scopes', async () => {
    const t = await setup()
    const headers = await t.personalKey(['members:write'])
    await t.run(requireOrgMemberEffect('o1', 'members:write'), headers) // owner
    t.setRole('member')
    // The key was not touched, but its owner no longer justifies the scope.
    expect(code(await t.fail(requireOrgMemberEffect('o1', 'members:write'), headers))).toBe('FORBIDDEN')
    t.setRole('viewer')
    expect(code(await t.fail(requireOrgMemberEffect('o1', 'links:write'), headers))).toBe('FORBIDDEN')
  })

  test('removing the owner kills their personal key while the workspace key lives on', async () => {
    const t = await setup()
    const personal = await t.personalKey(['links:read'])
    const workspace = await t.workspaceKey(['links:read'])
    t.dropMembership()

    expect(code(await t.fail(requireOrgMemberEffect('o1', 'links:read'), personal))).toBe('FORBIDDEN')
    expect((await t.run(requireOrgMemberEffect('o1', 'links:read'), workspace)).membership.role).toBe('admin')
  })

  test('a personal key dies from losing membership, not from its workspace list', async () => {
    const t = await setup()
    // Granted both workspaces, so the grant itself is never in doubt: only the live
    // membership lookup can explain the refusal below.
    const both = await t.personalKey(['links:read'], ['o1', 'o2'])
    await t.run(requireOrgMemberEffect('o1', 'links:read'), both)
    await t.run(requireOrgMemberEffect('o2', 'links:read'), both)

    t.dropMembership('o1')
    expect(code(await t.fail(requireOrgMemberEffect('o1', 'links:read'), both))).toBe('FORBIDDEN')
    // The key and its grant are untouched, and o2 still works.
    expect((await t.run(requireOrgMemberEffect('o2', 'links:read'), both)).membership.role).toBe('owner')
  })

  test('putting the owner back in restores their personal key', async () => {
    const t = await setup()
    const personal = await t.personalKey(['links:read'])
    t.dropMembership()
    expect(code(await t.fail(requireOrgMemberEffect('o1', 'links:read'), personal))).toBe('FORBIDDEN')

    // Live re-reading cuts both ways: the key is a view of the person, not a snapshot of them.
    t.addMembership('member')
    expect((await t.run(requireOrgMemberEffect('o1', 'links:read'), personal)).membership.role).toBe('member')
  })

  test('a workspace key outlives its creator being deleted outright', async () => {
    const t = await setup()
    const workspace = await t.workspaceKey(['links:read'])
    const personal = await t.personalKey(['links:read'])

    // Not just a membership: the person behind both keys is gone entirely.
    t.deleteUser(t.keymaker.userId)

    expect((await t.run(requireOrgMemberEffect('o1', 'links:read'), workspace)).membership.role).toBe('admin')
    expect(code(await t.fail(requireOrgMemberEffect('o1', 'links:read'), personal))).toBe('UNAUTHORIZED')
  })

  test('a personal key stops matching a workspace that no longer exists', async () => {
    // Deleting a workspace cascades to its memberships in production, so the personal key's
    // owner stops being a member. Foreign keys are off by default in the test database.
    const t = await setup({ foreignKeys: true })
    const personal = await t.personalKey(['links:read'], ['o1', 'o2'])
    await t.run(requireOrgMemberEffect('o2', 'links:read'), personal)

    // The grant keeps the stale id; the workspace and its membership are what is gone.
    t.deleteWorkspace('o2')
    expect(code(await t.fail(requireOrgMemberEffect('o2', 'links:read'), personal))).toBe('FORBIDDEN')
  })

  test('a key can never be the owner', async () => {
    const t = await setup()
    const owner = await t.personalKey(['workspace:write'])
    expect(code(await t.fail(requireOrgOwnerEffect('o1'), owner))).toBe('FORBIDDEN')
    expect(code(await t.fail(requireOrgOwnerEffect('o1'), await t.workspaceKey(['workspace:write'])))).toBe('FORBIDDEN')
  })

  test('keys cannot manage keys, but people still can', async () => {
    const t = await setup()
    const error = await t.fail(requireUserPrincipal, await t.personalKey(['workspace:write']))
    expect(code(error)).toBe('FORBIDDEN')
    expect((error as ORPCError<string, unknown>).message).toContain('API keys cannot manage API keys')

    expect(code(await t.fail(requireWorkspaceKeyManager('o1'), await t.workspaceKey(['workspace:write'])))).toBe('FORBIDDEN')

    t.signInAsKeymaker()
    expect((await t.run(requireWorkspaceKeyManager('o1'))).membership.role).toBe('owner')
    t.signIn() // plain member of o1
    expect(code(await t.fail(requireWorkspaceKeyManager('o1')))).toBe('FORBIDDEN')
  })

  test('a revoked key stops working immediately', async () => {
    const t = await setup()
    const headers = await t.workspaceKey(['links:read'])
    await t.run(requireOrgMemberEffect('o1', 'links:read'), headers)
    const principal = await t.run(requirePrincipal, headers)
    // Revoking is an admin action, so it runs with the admin's session, like the controller does.
    await t.run(revokeApiKeyRecord(principal.apiKey!.id, { kind: 'workspace', ownerId: 'o1' }), t.keymaker.headers)
    expect(code(await t.fail(requireOrgMemberEffect('o1', 'links:read'), headers))).toBe('UNAUTHORIZED')
  })
})
