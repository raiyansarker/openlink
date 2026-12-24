import { type } from '../arktype'
import { describe, expect, test } from 'bun:test'
import {
  API_KEY_SCOPES,
  ApiKeyScope,
  CreatePersonalApiKeyRequest,
  CreateWorkspaceApiKeyRequest,
  CreatedPersonalApiKey,
  CreatedWorkspaceApiKey,
  PersonalApiKey,
  WorkspaceApiKey,
} from './schema'

const personal = {
  id: 'k1',
  name: 'Laptop',
  prefix: 'sk_8f3a',
  scopes: ['links:read'],
  workspaces: ['o1'],
  createdAt: '2026-01-01T00:00:00Z',
  lastUsedAt: null,
}
const workspace = { id: 'k2', name: 'CI', prefix: 'sk_1a2b', scopes: ['links:read', 'links:write'], createdAt: '2026-01-01T00:00:00Z', lastUsedAt: null }

describe('api key schemas', () => {
  test('every scope in the vocabulary is accepted, and nothing else', () => {
    for (const scope of API_KEY_SCOPES) expect(ApiKeyScope(scope)).toBe(scope)
    expect(ApiKeyScope('links:destroy')).toBeInstanceOf(type.errors)
    expect(ApiKeyScope('owner')).toBeInstanceOf(type.errors)
  })

  test('a key is a set of scopes, never a role', () => {
    // A leftover `role` is simply not part of the shape; it cannot grant anything.
    expect(CreateWorkspaceApiKeyRequest({ name: 'CI', scopes: ['links:read'], role: 'admin' })).not.toBeInstanceOf(type.errors)
    expect(CreateWorkspaceApiKeyRequest({ name: 'CI', scopes: ['admin'] })).toBeInstanceOf(type.errors)
  })

  test('names are required and bounded', () => {
    expect(CreateWorkspaceApiKeyRequest({ name: '', scopes: ['links:read'] })).toBeInstanceOf(type.errors)
    expect(CreateWorkspaceApiKeyRequest({ name: 'x'.repeat(81), scopes: ['links:read'] })).toBeInstanceOf(type.errors)
    expect(CreateWorkspaceApiKeyRequest({ name: 'x'.repeat(80), scopes: ['links:read'] })).not.toBeInstanceOf(type.errors)
  })

  test('a personal key also says which workspaces it may reach', () => {
    expect(CreatePersonalApiKeyRequest({ name: 'Laptop', scopes: ['links:read'], workspaces: ['o1'] })).toEqual({
      name: 'Laptop',
      scopes: ['links:read'],
      workspaces: ['o1'],
    })
    expect(CreatePersonalApiKeyRequest({ name: 'Laptop', scopes: ['links:read'] })).toBeInstanceOf(type.errors)
    expect(PersonalApiKey(personal)).toEqual(personal)
    // A workspace key has no workspace list of its own: it reaches only the workspace it is listed under.
    expect(WorkspaceApiKey(workspace)).toEqual(workspace)
    expect(WorkspaceApiKey(workspace)).not.toBeInstanceOf(type.errors)
    // And a personal key is not valid without its workspace list.
    expect(PersonalApiKey({ ...personal, workspaces: undefined })).toBeInstanceOf(type.errors)
  })

  test('the secret appears only on the creation response', () => {
    expect(CreatedPersonalApiKey({ ...personal, secret: 'sk_x' })).not.toBeInstanceOf(type.errors)
    expect(CreatedPersonalApiKey(personal)).toBeInstanceOf(type.errors)
    expect(CreatedWorkspaceApiKey({ ...workspace, secret: 'sk_x' })).not.toBeInstanceOf(type.errors)
    expect(CreatedWorkspaceApiKey(workspace)).toBeInstanceOf(type.errors)
  })
})
