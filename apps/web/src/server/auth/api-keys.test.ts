import { describe, expect, test } from 'bun:test'

import { API_KEY_SCOPES, type ApiKeyScope } from '@openlink/contracts'
import { WORKSPACE_ROLES, type WorkspaceRole } from '#/lib/perms/permissions'
import {
  configIdFor,
  grantToPermissions,
  isApiKeyScope,
  kindForConfig,
  parseGrant,
  roleCanUseScope,
  scopesForRole,
} from './api-keys'

/**
 * The minimum role for each scope, written out independently of the implementation.
 *
 * `SCOPE_MIN_ROLE` is the one table that decides who may grant what: a typo here silently
 * widens or narrows every key in the product. Stating the expectation here, by hand, is the
 * point of the test — do not derive it from the module under test.
 */
const EXPECTED_MIN_ROLE: Record<ApiKeyScope, WorkspaceRole> = {
  'workspace:read': 'viewer',
  'workspace:write': 'admin',
  'members:read': 'viewer',
  'members:write': 'admin',
  'invites:read': 'admin',
  'invites:write': 'admin',
  'domains:read': 'viewer',
  'domains:write': 'admin',
  'links:read': 'viewer',
  'links:write': 'member',
  'folders:read': 'viewer',
  'folders:write': 'member',
  'analytics:read': 'viewer',
  'activity:read': 'viewer',
}

const rank = (role: WorkspaceRole) => WORKSPACE_ROLES.length - 1 - WORKSPACE_ROLES.indexOf(role)

describe('the scope ceiling', () => {
  test('the vocabulary and the rank table cover exactly the same scopes', () => {
    // A scope missing from the table would be unusable for every role — silently dead. A scope
    // in the table but not the contract would be uncreatable. Neither may slip through.
    expect(Object.keys(EXPECTED_MIN_ROLE).sort()).toEqual([...API_KEY_SCOPES].sort())
  })

  test('each scope is allowed at its rank and refused one rung below it', () => {
    for (const scope of API_KEY_SCOPES) {
      const min = EXPECTED_MIN_ROLE[scope]
      expect({ scope, atMin: roleCanUseScope(min, scope) }).toEqual({ scope, atMin: true })

      const below = WORKSPACE_ROLES.find((role) => rank(role) === rank(min) - 1)
      if (below) expect({ scope, below, allowed: roleCanUseScope(below, scope) }).toEqual({ scope, below, allowed: false })
    }
  })

  test('no scope is owner-only, so an owner can grant anything they hold', () => {
    for (const scope of API_KEY_SCOPES) expect(roleCanUseScope('owner', scope)).toBe(true)
  })

  test('each rank holds exactly the scopes at or below it', () => {
    // Order carries no authority, so compare as sets: what matters is membership.
    const set = (scopes: readonly ApiKeyScope[]) => [...scopes].sort()

    expect(set(scopesForRole('viewer'))).toEqual(set([
      'workspace:read', 'members:read', 'domains:read', 'links:read',
      'folders:read', 'analytics:read', 'activity:read',
    ]))
    expect(set(scopesForRole('member'))).toEqual(set([
      'workspace:read', 'members:read', 'domains:read', 'links:read',
      'folders:read', 'analytics:read', 'activity:read', 'links:write', 'folders:write',
    ]))
    expect(set(scopesForRole('admin'))).toEqual(set(API_KEY_SCOPES))
    // An owner holds no extra scope: destructive actions have no scope at all, by design.
    expect(set(scopesForRole('owner'))).toEqual(set(scopesForRole('admin')))
    // And each rank is a strict superset of the one below it.
    for (const [lower, higher] of [['viewer', 'member'], ['member', 'admin']] as const) {
      expect(set(scopesForRole(higher))).toEqual(expect.arrayContaining(set(scopesForRole(lower))))
      expect(scopesForRole(higher).length).toBeGreaterThan(scopesForRole(lower).length)
    }
  })

  test('a viewer can never hold a write scope', () => {
    for (const scope of scopesForRole('viewer')) expect(scope.endsWith(':read')).toBe(true)
  })
})

describe('config ids', () => {
  test('personal keys live in the plugin default config, workspace keys in their own', () => {
    expect(configIdFor('user')).toBe('default')
    expect(configIdFor('workspace')).toBe('workspace')
  })

  test('kind and config id round-trip in both directions', () => {
    for (const kind of ['user', 'workspace'] as const) expect(kindForConfig(configIdFor(kind))).toBe(kind)
  })

  test('rows that are not one of ours are unrecognised', () => {
    // A missing config id is the plugin's own legacy default, which we treat as personal.
    expect(kindForConfig(undefined)).toBe('user')
    expect(kindForConfig(null)).toBe('user')
    expect(kindForConfig('default')).toBe('user')
    expect(kindForConfig('workspace')).toBe('workspace')
    expect(kindForConfig('legacy')).toBeNull()
    expect(kindForConfig('')).toBe('user')
  })
})

describe('the stored grant', () => {
  test('round-trips through the plugin permissions slot', () => {
    const grant = { scopes: ['links:read', 'domains:write'] as ApiKeyScope[], workspaces: ['o1', 'o2'] }
    expect(parseGrant(grantToPermissions(grant))).toEqual(grant)
  })

  test('an absent blob grants nothing rather than everything', () => {
    expect(parseGrant(null)).toEqual({ scopes: [], workspaces: [] })
    expect(parseGrant(undefined)).toEqual({ scopes: [], workspaces: [] })
    expect(parseGrant({})).toEqual({ scopes: [], workspaces: [] })
  })

  test('unrecognised scopes are dropped, never widened', () => {
    // An old or hand-edited row must not smuggle in a capability the code does not know about.
    expect(parseGrant({ scopes: ['links:read', 'links:destroy', 'owner'], workspaces: ['o1'] })).toEqual({
      scopes: ['links:read'],
      workspaces: ['o1'],
    })
  })

  test('non-string entries are dropped instead of throwing', () => {
    const junk = { scopes: [1, null, 'links:read'], workspaces: [{}, 'o1'] } as never
    expect(parseGrant(junk)).toEqual({ scopes: ['links:read'], workspaces: ['o1'] })
  })

  test('a field that is not a list is treated as empty', () => {
    expect(parseGrant({ scopes: 'links:read', workspaces: 'o1' } as never)).toEqual({ scopes: [], workspaces: [] })
  })

  test('only known scope strings are recognised', () => {
    expect(isApiKeyScope('links:write')).toBe(true)
    expect(isApiKeyScope('links:destroy')).toBe(false)
    expect(isApiKeyScope('Links:Write')).toBe(false)
    expect(isApiKeyScope('')).toBe(false)
  })
})
