import { type } from '../arktype'

import { EmptyResponse } from '../system/schema'
import { oc, openapi } from '../oc'
import {
  ApiKeyIdPath,
  CreatePersonalApiKeyRequest,
  CreateWorkspaceApiKeyRequest,
  CreatedPersonalApiKey,
  CreatedWorkspaceApiKey,
  CurrentApiKey,
  ListPersonalApiKeysResponse,
  ListWorkspaceApiKeysResponse,
  OrganizationIdPath,
  PersonalApiKey,
  PersonalApiKeyIdPath,
  UpdatePersonalApiKeyRequest,
  UpdateWorkspaceApiKeyRequest,
  WorkspaceApiKey,
} from './schema'

const op = (
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  operationId: string,
  path: `/${string}`,
  extra: { successStatus?: 201 | 204; summary?: string; tags?: string[] } = {},
) => {
  const { tags = ['API keys'], ...rest } = extra
  return oc.meta(openapi({ method, operationId, path, inputStructure: 'detailed', tags, ...rest }))
}

/**
 * Personal keys: your own, and nobody else's. These are the only routes that can mint a
 * credential, and they refuse API keys outright so a leaked key cannot issue itself a new one.
 */
export const listPersonalApiKeys = op('GET', 'listPersonalApiKeys', '/api-keys', {
  summary: 'Your personal keys',
}).output(ListPersonalApiKeysResponse)

export const createPersonalApiKey = op('POST', 'createPersonalApiKey', '/api-keys', {
  successStatus: 201,
  summary: 'Create a personal key; the secret is shown once',
})
  .input(type({ body: CreatePersonalApiKeyRequest }))
  .output(CreatedPersonalApiKey)

export const updatePersonalApiKey = op('PATCH', 'updatePersonalApiKey', '/api-keys/{keyId}', {
  summary: 'Change a personal key’s name, scopes or workspaces',
})
  .input(type({ params: PersonalApiKeyIdPath, body: UpdatePersonalApiKeyRequest }))
  .output(PersonalApiKey)

export const rotatePersonalApiKey = op('POST', 'rotatePersonalApiKey', '/api-keys/{keyId}/rotate', {
  successStatus: 201,
  summary: 'Replace a personal key with one of the same name and grant; the new secret is shown once',
})
  .input(type({ params: PersonalApiKeyIdPath }))
  .output(CreatedPersonalApiKey)

export const revokePersonalApiKey = op('DELETE', 'revokePersonalApiKey', '/api-keys/{keyId}', {
  successStatus: 204,
  summary: 'Revoke a personal key immediately',
})
  .input(type({ params: PersonalApiKeyIdPath }))
  .output(EmptyResponse)

/**
 * Workspace keys: owned by the workspace, managed by its owners and admins, and unaffected by
 * whoever created them leaving. Scoped in the same vocabulary as personal keys.
 */
export const listApiKeys = op('GET', 'listApiKeys', '/organizations/{organizationId}/api-keys', {
  summary: 'List workspace keys (owner or admin, signed-in session only)',
})
  .input(type({ params: OrganizationIdPath }))
  .output(ListWorkspaceApiKeysResponse)

export const createApiKey = op('POST', 'createApiKey', '/organizations/{organizationId}/api-keys', {
  successStatus: 201,
  summary: 'Create a workspace key; the secret is shown once',
})
  .input(type({ params: OrganizationIdPath, body: CreateWorkspaceApiKeyRequest }))
  .output(CreatedWorkspaceApiKey)

export const updateApiKey = op('PATCH', 'updateApiKey', '/organizations/{organizationId}/api-keys/{keyId}', {
  summary: 'Change a workspace key’s name or scopes',
})
  .input(type({ params: ApiKeyIdPath, body: UpdateWorkspaceApiKeyRequest }))
  .output(WorkspaceApiKey)

export const revokeApiKey = op('DELETE', 'revokeApiKey', '/organizations/{organizationId}/api-keys/{keyId}', {
  successStatus: 204,
  summary: 'Revoke a workspace key immediately',
})
  .input(type({ params: ApiKeyIdPath }))
  .output(EmptyResponse)

export const rotateApiKey = op(
  'POST',
  'rotateApiKey',
  '/organizations/{organizationId}/api-keys/{keyId}/rotate',
  { successStatus: 201, summary: 'Replace a workspace key with one of the same name and scopes' },
)
  .input(type({ params: ApiKeyIdPath }))
  .output(CreatedWorkspaceApiKey)

/**
 * The key making the request, and the workspaces it reaches.
 *
 * The only route here that a key may call: a key-only client has no cookie session to read, so
 * it needs one way to learn what it can do. It mints nothing, and it is deliberately outside both
 * the personal and the workspace groups because it answers the same question for either kind.
 */
export const getCurrentApiKey = op('GET', 'getCurrentApiKey', '/api-keys/current', {
  summary: 'The calling API key, its scopes, and the workspaces it reaches',
}).output(CurrentApiKey)

export const contract = {
  listApiKeys,
  createApiKey,
  updateApiKey,
  rotateApiKey,
  revokeApiKey,
  listPersonalApiKeys,
  createPersonalApiKey,
  updatePersonalApiKey,
  rotatePersonalApiKey,
  revokePersonalApiKey,
  getCurrentApiKey,
} as const
