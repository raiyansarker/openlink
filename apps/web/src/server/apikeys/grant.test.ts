import { afterEach, describe, expect, test } from 'bun:test'
import type { Database } from 'bun:sqlite'
import { Effect } from 'effect'

import type { ApiKeyScope } from '#/server/auth/api-keys'
import { Db } from '#/server/effect/services/db'
import { createTestDatabase } from '#/server/testing/sqlite'
import { grantProblem, uniqueScopes, uniqueWorkspaces } from './grant'

const databases: Database[] = []
afterEach(() => {
  for (const database of databases.splice(0)) database.close()
})

/**
 * The ceiling rule, on its own. This is the function that decides whether a grant is allowed,
 * so it is checked directly here rather than only through a route that happens to call it.
 */
async function setup() {
  const { sqlite, db } = createTestDatabase()
  databases.push(sqlite)
  const now = new Date()
  sqlite.exec(`
    INSERT INTO organization (id, name, slug, created_at, updated_at) VALUES
      ('o1', 'Acme', 'acme', ${now.getTime()}, ${now.getTime()}),
      ('o2', 'Other', 'other', ${now.getTime()}, ${now.getTime()});
    INSERT INTO organization_member (id, organization_id, user_id, role, joined_at) VALUES
      ('m1', 'o1', 'u1', 'member', ${now.getTime()}),
      ('m2', 'o2', 'u1', 'viewer', ${now.getTime()});
  `)
  const run = (scopes: ApiKeyScope[], workspaces: string[], userId = 'u1') =>
    Effect.runPromise(
      grantProblem(userId, scopes, workspaces).pipe(Effect.provideService(Db, db)) as Effect.Effect<
        string | null,
        never,
        never
      >,
    )

  return { run }
}

describe('grantProblem', () => {
  test('accepts a grant inside the caller’s own reach', async () => {
    const t = await setup()
    expect(await t.run(['links:read', 'links:write'], ['o1'])).toBeNull()
  })

  test('a grant must name at least one scope and one workspace', async () => {
    const t = await setup()
    expect(await t.run([], ['o1'])).toBe('Choose at least one scope')
    expect(await t.run(['links:read'], [])).toBe('Choose at least one workspace')
    // Both empty reports the scope first, so the dialog points at its first field.
    expect(await t.run([], [])).toBe('Choose at least one scope')
  })

  test('a workspace the caller is not in cannot be granted', async () => {
    const t = await setup()
    expect(await t.run(['links:read'], ['o3'])).toBe('You can only grant workspaces you belong to')
  })

  test('a scope wider than the caller’s rank is refused, and named', async () => {
    const t = await setup()
    // u1 is a plain member of o1, so links:write is fine but domains:write is not.
    expect(await t.run(['domains:write'], ['o1'])).toBe('Your role in that workspace does not allow the domains:write scope')
    expect(await t.run(['members:write'], ['o1'])).toContain('members:write')
    // A viewer in o2 can read but not write.
    expect(await t.run(['links:write'], ['o2'])).toBe('Your role in that workspace does not allow the links:write scope')
    expect(await t.run(['links:read'], ['o2'])).toBeNull()
  })

  test('every workspace is checked, not just the first', async () => {
    const t = await setup()
    // Valid in o1 (member) but too wide in o2 (viewer): the whole grant is refused.
    expect(await t.run(['links:write'], ['o1', 'o2'])).toBe('Your role in that workspace does not allow the links:write scope')
    expect(await t.run(['links:read'], ['o1', 'o2'])).toBeNull()
  })

  test('an unknown user can grant nothing', async () => {
    const t = await setup()
    expect(await t.run(['links:read'], ['o1'], 'nobody')).toBe('You can only grant workspaces you belong to')
  })
})

describe('grant normalisation', () => {
  test('duplicates collapse and order is kept', () => {
    expect(uniqueScopes(['links:read', 'links:write', 'links:read'] as ApiKeyScope[])).toEqual(['links:read', 'links:write'])
    expect(uniqueWorkspaces(['o2', 'o1', 'o2'])).toEqual(['o2', 'o1'])
    expect(uniqueScopes([])).toEqual([])
    expect(uniqueWorkspaces([])).toEqual([])
  })
})
