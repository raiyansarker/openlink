import { afterEach, describe, expect, test } from 'bun:test'
import type { Database } from 'bun:sqlite'
import { apikey, organization, organizationMember } from '@openlink/db/schema'
import { eq } from 'drizzle-orm'
import { Effect } from 'effect'

import type { ApiKeyScope } from '#/server/auth/api-keys'
import { Auth } from '#/server/effect/services/auth'
import { Db } from '#/server/effect/services/db'
import { WorkerRequest } from '#/server/effect/services/request'
import { createTestAuth, signUpTestUser } from '#/server/testing/auth'
import { createTestDatabase } from '#/server/testing/sqlite'
import { ApiKeyNotFound } from './errors'
import {
  authenticateApiKey,
  createApiKeyRecord,
  deleteWorkspaceApiKeys,
  listPersonalKeys,
  listWorkspaceKeys,
  revokeApiKeyRecord,
  rotateApiKeyRecord,
  updateApiKeyRecord,
} from './service'

const databases: Database[] = []
afterEach(() => {
  for (const database of databases.splice(0)) database.close()
})

type Role = 'owner' | 'admin' | 'member' | 'viewer'

async function setup() {
  const { sqlite, adapter, db } = createTestDatabase()
  databases.push(sqlite)
  const auth = createTestAuth(adapter)
  const now = new Date()
  adapter.insert(organization).values([
    { id: 'o1', name: 'Acme', slug: 'acme', createdAt: now, updatedAt: now },
    { id: 'o2', name: 'Other', slug: 'other', createdAt: now, updatedAt: now },
  ]).run()

  const member = async (email: string, roles: Partial<Record<'o1' | 'o2', Role>>) => {
    const user = await signUpTestUser(auth, email)
    for (const [organizationId, role] of Object.entries(roles)) {
      adapter.insert(organizationMember).values({ id: crypto.randomUUID(), organizationId, userId: user.userId, role: role!, joinedAt: now }).run()
    }
    return user
  }
  const admin = await member('admin@example.com', { o1: 'admin', o2: 'owner' })

  /** `authOverride` swaps in a different auth instance, e.g. one whose calls fail. */
  const run = <A, E, R>(effect: Effect.Effect<A, E, R>, headers: Record<string, string> = admin.headers, authOverride: unknown = auth) =>
    Effect.runPromise(
      effect.pipe(
        Effect.provideService(WorkerRequest, new Request('http://localhost/api/v1/x', { headers })),
        Effect.provideService(Db, db),
        Effect.provideService(Auth, Effect.succeed(authOverride as never)),
      ) as Effect.Effect<A, E, R, never>,
    )
  const fail = <A, E, R>(effect: Effect.Effect<A, E, R>, headers?: Record<string, string>) => run(Effect.flip(effect), headers)

  const workspaceKey = (overrides: { ownerId?: string; name?: string; scopes?: ApiKeyScope[]; createdByUserId?: string } = {}) =>
    run(createApiKeyRecord({
      kind: 'workspace',
      ownerId: 'o1',
      name: ' CI deploy ',
      grant: { scopes: ['links:read', 'links:write'], workspaces: ['o1'] },
      createdByUserId: admin.userId,
      ...overrides,
      ...(overrides.scopes ? { grant: { scopes: overrides.scopes, workspaces: [overrides.ownerId ?? 'o1'] } } : {}),
    }))

  const personalKey = (overrides: { ownerId?: string; name?: string; scopes?: ApiKeyScope[]; workspaces?: string[] } = {}) =>
    run(createApiKeyRecord({
      kind: 'user',
      ownerId: admin.userId,
      name: ' Laptop ',
      grant: { scopes: ['links:read'], workspaces: ['o1'] },
      createdByUserId: admin.userId,
      ...overrides,
      ...(overrides.scopes || overrides.workspaces
        ? { grant: { scopes: overrides.scopes ?? ['links:read'], workspaces: overrides.workspaces ?? ['o1'] } }
        : {}),
    }))

  const stored = (id: string) => adapter.select().from(apikey).where(eq(apikey.id, id)).get()
  return { run, fail, workspaceKey, personalKey, stored, member, admin, adapter, auth }
}

describe('createApiKeyRecord', () => {
  test('a workspace key stores only the hash, pinned to its workspace', async () => {
    const t = await setup()
    const { row, secret } = await t.workspaceKey()
    expect(row).toMatchObject({ name: 'CI deploy', kind: 'workspace', ownerId: 'o1', lastUsedAt: null })
    expect(secret.startsWith('sk_')).toBe(true)
    expect(row.prefix).toBe(secret.slice(0, 9))

    const raw = t.stored(row.id)!
    expect(raw.configId).toBe('workspace')
    expect(raw.referenceId).toBe('o1')
    expect(JSON.parse(raw.permissions!)).toEqual({ scopes: ['links:read', 'links:write'], workspaces: ['o1'] })
    expect(JSON.stringify(t.adapter.select().from(apikey).all())).not.toContain(secret)
  })

  test('a personal key belongs to the user, not the workspace', async () => {
    const t = await setup()
    const { row } = await t.personalKey({ scopes: ['links:read', 'analytics:read'], workspaces: ['o1', 'o2'] })
    expect(row).toMatchObject({ kind: 'user', ownerId: t.admin.userId, name: 'Laptop' })
    expect(row.scopes).toEqual(['links:read', 'analytics:read'])
    expect(row.workspaces).toEqual(['o1', 'o2'])

    const raw = t.stored(row.id)!
    // Personal keys live in the plugin's default config; see PERSONAL_KEY_CONFIG.
    expect(raw.configId).toBe('default')
    expect(raw.referenceId).toBe(t.admin.userId)
  })

  test('a workspace key can only be created by an owner or admin of that workspace', async () => {
    const t = await setup()
    const plain = await t.member('member@example.com', { o1: 'member' })
    const attempt = (userId: string) => t.fail(createApiKeyRecord({
      kind: 'workspace', ownerId: 'o1', name: 'x', grant: { scopes: ['links:read'], workspaces: ['o1'] }, createdByUserId: userId,
    }))
    expect(await attempt(plain.userId)).toMatchObject({ _tag: 'BackendError' })
    const outsider = await t.member('outsider@example.com', {})
    expect(await attempt(outsider.userId)).toMatchObject({ _tag: 'BackendError' })
    // The admin is an owner of o2, so that one succeeds.
    await t.workspaceKey({ ownerId: 'o2', scopes: ['links:read'] })
  })
})

describe('listWorkspaceKeys / listPersonalKeys', () => {
  test('workspace keys are scoped to the workspace, oldest first, without secrets', async () => {
    const t = await setup()
    await t.workspaceKey({ name: 'first' })
    await new Promise((resolve) => setTimeout(resolve, 2))
    await t.workspaceKey({ name: 'second' })
    await t.workspaceKey({ ownerId: 'o2', name: 'other', scopes: ['links:read'] })
    const rows = await t.run(listWorkspaceKeys('o1'))
    expect(rows.map((r) => r.name)).toEqual(['first', 'second'])
  })

  test('a plain member cannot list workspace keys', async () => {
    const t = await setup()
    const plain = await t.member('member@example.com', { o1: 'member' })
    expect(await t.fail(listWorkspaceKeys('o1'), plain.headers)).toMatchObject({ _tag: 'BackendError' })
  })

  test('personal keys are only ever the caller’s own', async () => {
    const t = await setup()
    const plain = await t.member('member@example.com', {})
    await t.personalKey({ name: 'mine' })
    await t.run(createApiKeyRecord({
      kind: 'user', ownerId: plain.userId, name: 'theirs', grant: { scopes: ['links:read'], workspaces: ['o1'] }, createdByUserId: plain.userId,
    }))
    expect((await t.run(listPersonalKeys())).map((k) => k.name)).toEqual(['mine'])
    expect((await t.run(listPersonalKeys(), plain.headers)).map((k) => k.name)).toEqual(['theirs'])
  })

  test('a workspace listing never leaks personal keys that reach it', async () => {
    const t = await setup()
    await t.personalKey({ workspaces: ['o1'] })
    expect(await t.run(listWorkspaceKeys('o1'))).toEqual([])
  })
})

describe('updateApiKeyRecord / revokeApiKeyRecord', () => {
  test('changes the grant and reports the previous one', async () => {
    const t = await setup()
    const { row } = await t.workspaceKey()
    const result = await t.run(updateApiKeyRecord(
      row.id,
      { kind: 'workspace', ownerId: 'o1', userId: t.admin.userId },
      { name: 'renamed', grant: { scopes: ['links:read', 'domains:read'], workspaces: ['o1'] } },
    ))
    expect(result).toMatchObject({ previous: { scopes: ['links:read', 'links:write'] }, row: { scopes: ['links:read', 'domains:read'], name: 'renamed' } })
    expect(JSON.parse(t.stored(row.id)!.permissions!)).toEqual({ scopes: ['links:read', 'domains:read'], workspaces: ['o1'] })
  })

  test('cannot touch keys of another workspace', async () => {
    const t = await setup()
    const { row } = await t.workspaceKey()
    expect(await t.fail(updateApiKeyRecord(
      row.id, { kind: 'workspace', ownerId: 'o2', userId: t.admin.userId }, { name: 'x', grant: { scopes: ['links:read'], workspaces: ['o2'] } },
    ))).toBeInstanceOf(ApiKeyNotFound)
    expect(await t.fail(revokeApiKeyRecord(row.id, { kind: 'workspace', ownerId: 'o2' }))).toBeInstanceOf(ApiKeyNotFound)
    expect(t.stored(row.id)).toBeDefined()
  })

  test('a personal key cannot be read through the workspace path', async () => {
    const t = await setup()
    const { row } = await t.personalKey()
    expect(await t.fail(revokeApiKeyRecord(row.id, { kind: 'workspace', ownerId: 'o1' }))).toBeInstanceOf(ApiKeyNotFound)
    expect(t.stored(row.id)).toBeDefined()
  })

  test('a revoked key can no longer authenticate', async () => {
    const t = await setup()
    const { row, secret } = await t.workspaceKey()
    expect(await t.run(authenticateApiKey(secret))).not.toBeNull()
    expect(await t.run(revokeApiKeyRecord(row.id, { kind: 'workspace', ownerId: 'o1' }))).toMatchObject({ id: row.id, name: 'CI deploy' })
    expect(await t.run(authenticateApiKey(secret))).toBeNull()
    expect(await t.fail(revokeApiKeyRecord(row.id, { kind: 'workspace', ownerId: 'o1' }))).toBeInstanceOf(ApiKeyNotFound)
  })
})

describe('rotateApiKeyRecord', () => {
  test('swaps in a new key with the same name and grant, and the old secret stops working', async () => {
    const t = await setup()
    const { row, secret } = await t.workspaceKey({ scopes: ['links:read'] })
    const rotated = await t.run(rotateApiKeyRecord(row.id, { kind: 'workspace', ownerId: 'o1', createdByUserId: t.admin.userId }))
    expect(rotated.row).toMatchObject({ name: 'CI deploy', kind: 'workspace', ownerId: 'o1', scopes: ['links:read'] })
    expect(rotated.row.id).not.toBe(row.id)
    expect(rotated.secret.startsWith('sk_')).toBe(true)
    expect(await t.run(authenticateApiKey(secret))).toBeNull()
    expect(await t.run(authenticateApiKey(rotated.secret))).toMatchObject({ kind: 'workspace', scopes: ['links:read'] })
    expect((await t.run(listWorkspaceKeys('o1'))).map((k) => k.id)).toEqual([rotated.row.id])
  })

  test('if the old key cannot be revoked, the new key is deleted again and the old one keeps working', async () => {
    const t = await setup()
    const { row, secret } = await t.workspaceKey({ scopes: ['links:read'] })
    const failing = {
      ...t.auth,
      api: {
        ...t.auth.api,
        deleteApiKey: (args: { body: { keyId: string } }) =>
          args.body.keyId === row.id ? Promise.reject(new Error('revoke failed')) : t.auth.api.deleteApiKey(args as never),
      },
    }
    await t.run(
      Effect.flip(rotateApiKeyRecord(row.id, { kind: 'workspace', ownerId: 'o1', createdByUserId: t.admin.userId })),
      t.admin.headers,
      failing,
    )
    expect((await t.run(listWorkspaceKeys('o1'))).map((k) => k.id)).toEqual([row.id])
    expect(await t.run(authenticateApiKey(secret))).toMatchObject({ id: row.id })
  })

  test('creates nothing when the key does not exist or belongs to another workspace', async () => {
    const t = await setup()
    const { row } = await t.workspaceKey()
    expect(await t.fail(rotateApiKeyRecord(row.id, { kind: 'workspace', ownerId: 'o2', createdByUserId: t.admin.userId }))).toBeInstanceOf(ApiKeyNotFound)
    expect(await t.fail(rotateApiKeyRecord('missing', { kind: 'workspace', ownerId: 'o1', createdByUserId: t.admin.userId }))).toBeInstanceOf(ApiKeyNotFound)
    expect(await t.run(listWorkspaceKeys('o1'))).toHaveLength(1)
  })
})

describe('deleteWorkspaceApiKeys', () => {
  test('removes only that workspace’s own keys, leaving personal keys alone', async () => {
    const t = await setup()
    await t.workspaceKey()
    await t.workspaceKey({ ownerId: 'o2', scopes: ['links:read'] })
    await t.personalKey({ workspaces: ['o1'] })

    await t.run(deleteWorkspaceApiKeys('o1'))
    const rows = t.adapter.select().from(apikey).all()
    expect(rows.map((r) => `${r.configId}:${r.referenceId}`)).toEqual(['workspace:o2', 'default:' + t.admin.userId])
  })
})

describe('the plugin’s own HTTP endpoints', () => {
  test('are not reachable from a browser, while the service still works', async () => {
    const t = await setup()
    const { row } = await t.workspaceKey()
    const auth = createTestAuth(t.adapter)
    for (const [method, path] of [['POST', 'create'], ['POST', 'delete'], ['GET', 'get'], ['GET', 'list'], ['POST', 'update']] as const) {
      const response = await auth.handler(
        new Request(`http://localhost/api/auth/api-key/${path}`, {
          method,
          headers: { ...t.admin.headers, 'content-type': 'application/json', origin: 'http://localhost' },
          body: method === 'POST' ? JSON.stringify({ keyId: row.id, organizationId: 'o1', name: 'x' }) : undefined,
        }),
      )
      expect(response.status).toBe(404)
    }
    expect(await t.run(listWorkspaceKeys('o1'))).toHaveLength(1)
  })
})

describe('authenticateApiKey', () => {
  test('resolves a workspace key to the workspace it acts for and records its use', async () => {
    const t = await setup()
    const { row, secret } = await t.workspaceKey()
    expect(await t.run(authenticateApiKey(secret))).toEqual({
      id: row.id,
      name: 'CI deploy',
      kind: 'workspace',
      ownerId: 'o1',
      scopes: ['links:read', 'links:write'],
      workspaces: ['o1'],
    })
    expect(t.stored(row.id)?.lastRequest).toBeInstanceOf(Date)
  })

  test('resolves a personal key to the person and workspaces it was granted', async () => {
    const t = await setup()
    const { secret } = await t.personalKey({ scopes: ['links:read', 'activity:read'], workspaces: ['o1', 'o2'] })
    expect(await t.run(authenticateApiKey(secret))).toMatchObject({
      kind: 'user',
      ownerId: t.admin.userId,
      scopes: ['links:read', 'activity:read'],
      workspaces: ['o1', 'o2'],
    })
  })

  test('unknown, truncated and tampered secrets resolve to null', async () => {
    const t = await setup()
    const { secret } = await t.workspaceKey()
    for (const bad of ['sk_nope', secret.slice(0, -1), `${secret}x`, secret.toUpperCase(), '']) {
      expect(await t.run(authenticateApiKey(bad))).toBeNull()
    }
  })

  test('disabled keys and keys without scopes resolve to null', async () => {
    const t = await setup()
    const disabled = await t.workspaceKey()
    t.adapter.update(apikey).set({ enabled: false }).where(eq(apikey.id, disabled.row.id)).run()
    expect(await t.run(authenticateApiKey(disabled.secret))).toBeNull()

    const scopeless = await t.workspaceKey()
    t.adapter.update(apikey).set({ permissions: null }).where(eq(apikey.id, scopeless.row.id)).run()
    expect(await t.run(authenticateApiKey(scopeless.secret))).toBeNull()
  })

  test('a workspace key cannot be widened by editing its stored grant', async () => {
    const t = await setup()
    const { row, secret } = await t.workspaceKey()
    // referenceId is o1, but the blob claims another workspace and extra scopes. The row is the
    // source of truth for which workspace a workspace key reaches.
    t.adapter.update(apikey)
      .set({ permissions: JSON.stringify({ scopes: ['links:read', 'workspace:write'], workspaces: ['o2'] }) })
      .where(eq(apikey.id, row.id))
      .run()

    const presented = await t.run(authenticateApiKey(secret))
    expect(presented).toMatchObject({ kind: 'workspace', ownerId: 'o1', workspaces: ['o1'] })
    expect(presented?.workspaces).not.toContain('o2')
  })

  test('an expired key does not authenticate', async () => {
    const t = await setup()
    const { row, secret } = await t.workspaceKey()
    expect(await t.run(authenticateApiKey(secret))).not.toBeNull()

    t.adapter.update(apikey).set({ expiresAt: new Date(Date.now() - 60_000) }).where(eq(apikey.id, row.id)).run()
    expect(await t.run(authenticateApiKey(secret))).toBeNull()
  })

  test('a personal key cannot be widened by editing its stored grant', async () => {
    const t = await setup()
    const { row, secret } = await t.personalKey({ scopes: ['links:read'], workspaces: ['o1'] })
    // Unknown scopes must be dropped on the way out, not trusted, and the workspace list is
    // still only a list of candidates: the owner's live membership is what decides.
    t.adapter.update(apikey)
      .set({ permissions: JSON.stringify({ scopes: ['links:read', 'root:everything'], workspaces: ['o1', 'o2'] }) })
      .where(eq(apikey.id, row.id))
      .run()

    const presented = await t.run(authenticateApiKey(secret))
    expect(presented?.scopes).toEqual(['links:read'])
    expect(presented?.workspaces).toEqual(['o1', 'o2'])
  })

  test('a key whose config is not ours is invisible', async () => {
    const t = await setup()
    const { row, secret } = await t.workspaceKey()
    t.adapter.update(apikey).set({ configId: 'legacy' }).where(eq(apikey.id, row.id)).run()
    expect(await t.run(authenticateApiKey(secret))).toBeNull()
  })

  test('picks up a scope change immediately', async () => {
    const t = await setup()
    const { row, secret } = await t.workspaceKey()
    await t.run(updateApiKeyRecord(
      row.id,
      { kind: 'workspace', ownerId: 'o1', userId: t.admin.userId },
      { name: 'CI deploy', grant: { scopes: ['links:read'], workspaces: ['o1'] } },
    ))
    expect((await t.run(authenticateApiKey(secret)))?.scopes).toEqual(['links:read'])
  })

  test('is not rate limited', async () => {
    const t = await setup()
    const { secret } = await t.workspaceKey()
    for (let i = 0; i < 15; i++) expect(await t.run(authenticateApiKey(secret))).not.toBeNull()
  })
})
