import { apiKey } from '@better-auth/api-key'
import type { BetterAuthPlugin } from 'better-auth'
import { createAccessControl } from 'better-auth/plugins/access'

import { API_KEY_SCOPES, type ApiKeyKind, type ApiKeyScope } from '@openlink/contracts'
import { WORKSPACE_ROLES, type WorkspaceRole } from '#/lib/perms/permissions'

export { API_KEY_SCOPES, type ApiKeyKind, type ApiKeyScope }

export const API_KEY_PREFIX = 'sk_'

/**
 * How each kind of key is stored in `apikey.config_id`.
 *
 * Personal keys live in the plugin's **default** config, because `verifyApiKey` resolves the
 * default configuration *before* it knows which key it was handed — with no default config it
 * refuses outright. The workspace config is named, since it is the one that needs
 * `references: 'organization'`.
 */
export const PERSONAL_KEY_CONFIG = 'default'
export const WORKSPACE_KEY_CONFIG = 'workspace'

/** The `config_id` a key of this kind is written with. */
export const configIdFor = (kind: ApiKeyKind) => (kind === 'workspace' ? WORKSPACE_KEY_CONFIG : PERSONAL_KEY_CONFIG)

/** The kind a stored `config_id` means, or null when the row is not one of ours. */
export const kindForConfig = (configId: string | null | undefined): ApiKeyKind | null => {
  if (configId === WORKSPACE_KEY_CONFIG) return 'workspace'
  if (!configId || configId === PERSONAL_KEY_CONFIG) return 'user'
  return null
}

/**
 * What a key may do. A key is always the intersection of these three things, never more:
 *
 *   1. the scopes it was issued with,
 *   2. what its owner can do right now (the owner's live role in the workspace), and
 *   3. the workspaces it was granted.
 *
 * Deleting a workspace and transferring ownership have no scope at all: those stay with a
 * signed-in human owner, so no key can ever perform them.
 */
export const isApiKeyScope = (value: string): value is ApiKeyScope =>
  (API_KEY_SCOPES as readonly string[]).includes(value)

/** The lowest workspace role that may hold each scope. One table, so it cannot drift. */
const SCOPE_MIN_ROLE: Record<ApiKeyScope, WorkspaceRole> = {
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

const ROLE_RANK: Record<WorkspaceRole, number> = Object.fromEntries(
  WORKSPACE_ROLES.map((role, rank) => [role, WORKSPACE_ROLES.length - 1 - rank]),
) as Record<WorkspaceRole, number>

/** Whether a member holding `role` may do `scope`. The ceiling a key's scopes are cut against. */
export const roleCanUseScope = (role: WorkspaceRole, scope: ApiKeyScope) =>
  ROLE_RANK[role] >= ROLE_RANK[SCOPE_MIN_ROLE[scope]]

/** Every scope a member holding `role` could be granted. Drives the create dialog's limits. */
export const scopesForRole = (role: WorkspaceRole) => API_KEY_SCOPES.filter((scope) => roleCanUseScope(role, scope))

/** What a key stores as its grant. Empty workspace list would be a key that reaches nothing. */
export type ApiKeyGrant = {
  scopes: ApiKeyScope[]
  workspaces: string[]
}

const asStringArray = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [])

/** Read a grant back out of the plugin's `permissions` blob, dropping anything unrecognised. */
export function parseGrant(permissions: Record<string, string[]> | null | undefined): ApiKeyGrant {
  if (!permissions) return { scopes: [], workspaces: [] }
  return {
    scopes: asStringArray(permissions.scopes).filter(isApiKeyScope),
    workspaces: asStringArray(permissions.workspaces),
  }
}

/** The shape the plugin accepts and returns. Unknown entries are discarded on read. */
export const grantToPermissions = (grant: ApiKeyGrant): Record<string, string[]> => ({
  scopes: [...grant.scopes],
  workspaces: [...grant.workspaces],
})

/**
 * Who may manage a workspace's keys, in the organization access-control shape the plugin
 * checks for organization-owned keys. Owners and admins manage; members and viewers cannot.
 */
const ac = createAccessControl({ apiKey: ['create', 'read', 'update', 'delete'] } as const)
const manageKeys = ac.newRole({ apiKey: ['create', 'read', 'update', 'delete'] })
const noKeys = ac.newRole({ apiKey: [] })
const workspaceKeyAccess = {
  ac,
  creatorRole: 'owner',
  roles: { owner: manageKeys, admin: manageKeys, member: noKeys, viewer: noKeys },
}

/**
 * OpenLink has its own workspaces rather than Better Auth's organization plugin. The API key
 * plugin authorizes organization-owned keys by reading the `member` model and the organization
 * plugin's role options, so this exposes `organization_member` as `member` and supplies those
 * options. Only the `workspace` config consults it. See "API keys" in the root README.
 */
const workspaceMembers = () =>
  ({
    id: 'openlink-workspace-members',
    schema: {
      member: {
        fields: {
          organizationId: { type: 'string', required: true },
          userId: { type: 'string', required: true },
          role: { type: 'string', required: true },
          joinedAt: { type: 'date', required: true },
        },
      },
    },
    init: () => ({ context: { orgOptions: workspaceKeyAccess } as Record<string, unknown> }),
  }) satisfies BetterAuthPlugin

/**
 * The plugin's own HTTP endpoints. The dashboard and API use the `apiKeys` oRPC routes, which
 * add the ownership check and the activity log, so these are switched off. Server code still
 * reaches the same operations through `auth.api.*`, which `disabledPaths` doesn't affect.
 */
export const API_KEY_DISABLED_PATHS = [
  '/api-key/create',
  '/api-key/delete',
  '/api-key/get',
  '/api-key/list',
  '/api-key/update',
]

const sharedKeyOptions = {
  defaultPrefix: API_KEY_PREFIX,
  // The prefix plus six characters, enough to tell keys apart in the list.
  startingCharactersConfig: { shouldStore: true, charactersLength: API_KEY_PREFIX.length + 6 },
  maximumNameLength: 80,
  requireName: true,
  // Per-key request limits are not a product feature; the plugin default is 10 a day.
  rateLimit: { enabled: false },
} as const

/**
 * Two configs, one plugin. `references` decides ownership: personal keys are checked against
 * the caller's own id, workspace keys against their role in the workspace.
 *
 * The personal config is named 'default', which is what the plugin falls back to when it is
 * handed a key and no configId. Every config must be named, so this one cannot simply omit it.
 */
export const apiKeyPlugins = () => [
  workspaceMembers(),
  apiKey([
    { ...sharedKeyOptions, configId: PERSONAL_KEY_CONFIG, references: 'user' },
    { ...sharedKeyOptions, configId: WORKSPACE_KEY_CONFIG, references: 'organization' },
  ]),
] as const
