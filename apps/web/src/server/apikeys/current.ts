import { Effect } from 'effect'

import { type CurrentApiKeyWorkspace } from '@openlink/contracts'
import { roleCanUseScope } from '#/server/auth/api-keys'
import type { ApiKeyPrincipal } from '#/server/effect/principal'
import type { WorkspaceRole } from '#/server/org/permissions'
import { getOrganizationById, listMembershipsForUserIn } from '#/server/org/service'

/** One workspace as this key sees it; the wire shape, so the server and the client cannot drift. */
type KeyWorkspace = typeof CurrentApiKeyWorkspace.infer

/** What a listing needs of a workspace row — satisfied by the row itself or a joined one. */
type WorkspaceRow = Pick<KeyWorkspace, 'id' | 'name' | 'slug'>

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
    /** The intersection rule, applied once here so clients never re-derive the role ladder. */
    const asSeenByThisKey = (organization: WorkspaceRow, role: WorkspaceRole): KeyWorkspace => ({
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
      role,
      canCreateLinks: apiKey.scopes.includes('links:write') && roleCanUseScope(role, 'links:write'),
    })

    // A workspace key is its workspace: one row, read from the workspace itself rather than from
    // the grant, and never anywhere else whatever the stored blob says.
    if (apiKey.kind === 'workspace') {
      const organization = yield* getOrganizationById(apiKey.ownerId)
      return organization ? [asSeenByThisKey(organization, WORKSPACE_KEY_ROLE)] : []
    }

    // A personal key follows its owner's live membership. A repeated id is one workspace, not two
    // — the stored grant is free text the plugin owns — and the memberships come back in a single
    // query, so a key granted N workspaces costs one round trip rather than two per workspace.
    const granted = [...new Set(apiKey.workspaces)]
    if (granted.length === 0) return []
    const memberships = yield* listMembershipsForUserIn(apiKey.ownerId, granted)
    const byOrganization = new Map(memberships.map((row) => [row.organization.id, row]))

    // Grant order is the caller's order, which is the order the key was issued in.
    return granted.flatMap((organizationId) => {
      const membership = byOrganization.get(organizationId)
      return membership ? [asSeenByThisKey(membership.organization, membership.member.role)] : []
    })
  })
