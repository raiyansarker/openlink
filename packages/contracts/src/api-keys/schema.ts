import { type } from 'arktype'

import { OrganizationIdPath } from '../organizations/schema'

/**
 * What a key may do.
 *
 * A key is always the intersection of three things: the scopes it was issued with, what its
 * owner can do at the moment of the request, and the workspaces it was granted. Deleting a
 * workspace and transferring ownership have no scope on purpose — those stay with a signed-in
 * human owner, so no key can ever perform them.
 */
export const API_KEY_SCOPES = [
  'workspace:read',
  'workspace:write',
  'members:read',
  'members:write',
  'invites:read',
  'invites:write',
  'domains:read',
  'domains:write',
  'links:read',
  'links:write',
  'folders:read',
  'folders:write',
  'analytics:read',
  'activity:read',
] as const

export type ApiKeyScope = (typeof API_KEY_SCOPES)[number]

export const ApiKeyScope = type.enumerated(...API_KEY_SCOPES)

export const API_KEY_KINDS = ['user', 'workspace'] as const
export type ApiKeyKind = (typeof API_KEY_KINDS)[number]

/** Longest name the API accepts. The grant link clips to it too, so both agree. */
export const API_KEY_NAME_MAX_LENGTH = 80

export const ApiKeyName = type('string >= 1').and(type(`string <= ${API_KEY_NAME_MAX_LENGTH}` as const))

/**
 * A personal key. It belongs to the signed-in user, which is why there is no owner field: every
 * key this shape describes is yours.
 */
export const PersonalApiKey = type({
  id: 'string',
  name: 'string',
  /** Leading characters of the secret, for recognition only. */
  prefix: 'string',
  scopes: ApiKeyScope.array(),
  /** The workspaces this key may touch, fixed when it was created. */
  workspaces: 'string[]',
  createdAt: 'string',
  lastUsedAt: 'string | null',
})

/** The full secret is returned exactly once, when the key is created or rotated. */
export const CreatedPersonalApiKey = PersonalApiKey.and(type({ secret: 'string' }))

export const ListPersonalApiKeysResponse = type({ items: PersonalApiKey.array() })

export const CreatePersonalApiKeyRequest = type({
  name: ApiKeyName,
  scopes: ApiKeyScope.array(),
  workspaces: 'string[]',
})

export const UpdatePersonalApiKeyRequest = CreatePersonalApiKeyRequest

export const PersonalApiKeyIdPath = type({ keyId: 'string' })

/**
 * A workspace key. It belongs to the workspace and outlives whoever created it, so the shape
 * carries no owner and no workspace list: it reaches exactly the workspace it is listed under.
 */
export const WorkspaceApiKey = type({
  id: 'string',
  name: 'string',
  prefix: 'string',
  scopes: ApiKeyScope.array(),
  createdAt: 'string',
  lastUsedAt: 'string | null',
})

export const CreatedWorkspaceApiKey = WorkspaceApiKey.and(type({ secret: 'string' }))

export const ListWorkspaceApiKeysResponse = type({ items: WorkspaceApiKey.array() })

export const CreateWorkspaceApiKeyRequest = type({
  name: ApiKeyName,
  scopes: ApiKeyScope.array(),
})

export const UpdateWorkspaceApiKeyRequest = CreateWorkspaceApiKeyRequest

export const ApiKeyIdPath = type({
  organizationId: 'string',
  keyId: 'string',
})

export { OrganizationIdPath }
