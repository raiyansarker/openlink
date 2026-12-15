import { Effect } from 'effect'

import { requireOrgMembership } from '#/server/api/access'
import { roleCanUseScope, type ApiKeyScope } from '#/server/auth/api-keys'

/**
 * Check a proposed grant against the person granting it.
 *
 * This is the ceiling rule in one place: you can only hand out workspaces you belong to, and only
 * scopes your own role in each of them already allows. A key is therefore never wider than its
 * owner, which is what makes "a key can do anything I can" a safe promise rather than an escalation.
 *
 * Returns null when the grant is acceptable, or the reason it is not.
 */
export const grantProblem = (
  userId: string,
  scopes: readonly ApiKeyScope[],
  workspaces: readonly string[],
) =>
  Effect.gen(function* () {
    if (scopes.length === 0) return 'Choose at least one scope'
    if (workspaces.length === 0) return 'Choose at least one workspace'

    for (const workspaceId of workspaces) {
      const membership = yield* requireOrgMembership(userId, workspaceId)
      if (!membership) return 'You can only grant workspaces you belong to'

      const tooWide = scopes.find((scope) => !roleCanUseScope(membership.role, scope))
      if (tooWide) return `Your role in that workspace does not allow the ${tooWide} scope`
    }
    return null
  })

/** Deduplicate while keeping the caller's order, so audit entries read the way the dialog did. */
export const uniqueScopes = (scopes: readonly ApiKeyScope[]) => [...new Set(scopes)]
export const uniqueWorkspaces = (workspaces: readonly string[]) => [...new Set(workspaces)]
