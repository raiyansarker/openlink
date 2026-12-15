import { Effect } from 'effect'

import { type CurrentApiKeyWorkspace } from '@openlink/contracts'
import { requireOrgMembership } from '#/server/api/access'
import { roleCanUseScope } from '#/server/auth/api-keys'
import type { ApiKeyPrincipal } from '#/server/effect/principal'
import type { WorkspaceRole } from '#/server/org/permissions'
import { getOrganizationById } from '#/server/org/service'

/** One workspace as this key sees it; the wire shape, so the server and the client cannot drift. */
type KeyWorkspace = typeof CurrentApiKeyWorkspace.infer

/** Workspace keys act as the workspace: admin-equivalent, and never the owner. Matches `roleIn`. */
const WORKSPACE_KEY_ROLE: WorkspaceRole = 'admin'

/**
 * The workspaces a presented key reaches, with the role it holds in each right now.
 *
 * This is the same rule `roleIn` applies per request, read out for every workspace at once, so a
 * key-only client can show what it can actually do instead of guessing from the grant. A personal
 * key follows its owner's live membership: a workspace they have left is dropped, and a demotion
 * narrows `canCreateLinks` along with it. A workspace key reaches only its own workspace.
 */
export const currentKeyWorkspaces = (apiKey: ApiKeyPrincipal) =>
  Effect.gen(function* () {
    // A workspace key's grant is already exactly its own workspace; read the owner instead so a
    // key created before a workspace was renamed still lists correctly.
    const organizationIds = apiKey.kind === 'workspace' ? [apiKey.ownerId] : apiKey.workspaces

    const resolved = yield* Effect.forEach(organizationIds, (organizationId) =>
      Effect.gen(function* () {
        const organization = yield* getOrganizationById(organizationId)
        if (!organization) return null

        const role =
          apiKey.kind === 'workspace'
            ? apiKey.ownerId === organizationId
              ? WORKSPACE_KEY_ROLE
              : null
            : ((yield* requireOrgMembership(apiKey.ownerId, organizationId))?.role ?? null)
        if (!role) return null

        return {
          id: organization.id,
          name: organization.name,
          slug: organization.slug,
          role,
          // The intersection rule, applied once here so clients never re-derive the role ladder.
          canCreateLinks: apiKey.scopes.includes('links:write') && roleCanUseScope(role, 'links:write'),
        } satisfies KeyWorkspace
      }),
    )

    return resolved.filter((item): item is KeyWorkspace => item !== null)
  })
