import { Effect } from 'effect'

import { requireOrgMembership } from '#/server/api/access'
import { roleCanUseScope, type ApiKeyScope } from '#/server/auth/api-keys'
import { isAdmin, type WorkspaceRole } from '#/server/org/permissions'
import { forbidden } from '#/server/orpc/errors'

import { requirePrincipal, type Principal } from './principal'

type Membership = { role: WorkspaceRole }

/** Workspace keys act as the workspace: admin-equivalent, and never the owner. */
const WORKSPACE_KEY_ROLE: WorkspaceRole = 'admin'

/**
 * The role the caller holds in `organizationId`, or null when it reaches nothing there.
 *
 * - A signed-in member holds their own membership.
 * - A personal key holds its owner's **live** membership. This lookup is the whole point of
 *   personal keys: demote or remove the person and their keys shrink or die on the next request.
 * - A workspace key holds admin-equivalent power inside its own workspace and nothing anywhere
 *   else, regardless of which person created it.
 */
const roleIn = (principal: Principal, organizationId: string) =>
  Effect.gen(function* () {
    const apiKey = principal.apiKey
    if (!apiKey) return yield* requireOrgMembership(principal.session.user.id, organizationId)

    if (!apiKey.workspaces.includes(organizationId)) return null
    if (apiKey.kind === 'workspace') {
      return apiKey.ownerId === organizationId ? ({ role: WORKSPACE_KEY_ROLE } as Membership) : null
    }
    return yield* requireOrgMembership(apiKey.ownerId, organizationId)
  })

/**
 * The one workspace guard. `scope` is both the capability being exercised and the rank it needs,
 * so a route's requirement is visible at its call site and greppable across the API.
 *
 * A key is refused when the scope was not issued to it, before its owner's role is even read.
 */
export const requireOrgMemberEffect = (organizationId: string, scope: ApiKeyScope) =>
  Effect.gen(function* () {
    const session = yield* requirePrincipal

    if (session.apiKey && !session.apiKey.scopes.includes(scope)) {
      return yield* Effect.fail(forbidden(`This key was not issued the ${scope} scope`))
    }

    const membership = yield* roleIn(session, organizationId)
    if (!membership) return yield* Effect.fail(forbidden('Not a member of this organization'))

    if (!roleCanUseScope(membership.role, scope)) {
      return yield* Effect.fail(forbidden('Your role does not allow this action'))
    }

    return { session, membership }
  })

/** Owner-only actions: deleting a workspace and transferring it. No key may ever hold these. */
export const requireOrgOwnerEffect = (organizationId: string) =>
  Effect.gen(function* () {
    const session = yield* requirePrincipal
    if (session.apiKey) {
      return yield* Effect.fail(forbidden('API keys cannot delete or transfer a workspace'))
    }
    const membership = yield* requireOrgMembership(session.session.user.id, organizationId)
    if (!membership) return yield* Effect.fail(forbidden('Not a member of this organization'))
    if (membership.role !== 'owner') return yield* Effect.fail(forbidden('Owner role required'))
    return { session, membership }
  })

/**
 * A signed-in person, never a key. Credentials cannot mint credentials: a leaked key must not be
 * able to issue itself a fresh one with wider scopes or a longer life.
 */
export const requireUserPrincipal = Effect.gen(function* () {
  const session = yield* requirePrincipal
  if (session.apiKey) {
    return yield* Effect.fail(forbidden('API keys cannot manage API keys'))
  }
  return session
})

/** Managing a workspace's keys: a signed-in human who administers that workspace. */
export const requireWorkspaceKeyManager = (organizationId: string) =>
  Effect.gen(function* () {
    const session = yield* requireUserPrincipal
    const membership = yield* requireOrgMembership(session.session.user.id, organizationId)
    if (!membership || !isAdmin(membership.role)) {
      return yield* Effect.fail(forbidden('Admin role required'))
    }
    return { session, membership }
  })
