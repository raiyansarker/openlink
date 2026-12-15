import { and, eq } from 'drizzle-orm'
import { isAPIError } from 'better-auth/api'
import { Effect } from 'effect'

import { apikey } from '@openlink/db/schema'
import {
  configIdFor,
  grantToPermissions,
  kindForConfig,
  parseGrant,
  WORKSPACE_KEY_CONFIG,
  type ApiKeyGrant,
  type ApiKeyKind,
  type ApiKeyScope,
} from '#/server/auth/api-keys'
import { BackendError, operation } from '#/server/effect/operations'
import { Db } from '#/server/effect/services/db'
import { useAuth } from '#/server/effect/services/auth'
import { WorkerRequest } from '#/server/effect/services/request'
import { ApiKeyNotFound } from './errors'

/** A key as the app sees it. The secret itself is never stored. */
export type ApiKeyRecord = {
  id: string
  kind: ApiKeyKind
  /** The user id (personal) or workspace id (workspace) this key belongs to. */
  ownerId: string
  name: string
  /** Leading characters of the secret, for recognition only. */
  prefix: string
  scopes: ApiKeyScope[]
  /** Workspaces this key may touch. A workspace key always has exactly one. */
  workspaces: string[]
  createdAt: Date
  lastUsedAt: Date | null
}

/** What a presented secret resolves to, before the owner's live permissions are consulted. */
export type PresentedApiKey = {
  id: string
  name: string
  kind: ApiKeyKind
  ownerId: string
  scopes: ApiKeyScope[]
  workspaces: string[]
}

/** The plugin's key shape, minus the hashed secret. */
type PluginApiKey = {
  id: string
  configId?: string | null
  name: string | null
  start: string | null
  referenceId: string
  permissions?: Record<string, string[]> | null
  createdAt: Date | string
  lastRequest: Date | string | null
}

const toDate = (value: Date | string) => (value instanceof Date ? value : new Date(value))

/** Keys whose `configId` is not one of ours are invisible to the app and cannot authenticate. */
function toRecord(key: PluginApiKey): ApiKeyRecord | null {
  const kind = kindForConfig(key.configId)
  if (!kind) return null
  const grant = parseGrant(key.permissions)
  return {
    id: key.id,
    kind,
    ownerId: key.referenceId,
    name: key.name ?? '',
    prefix: key.start ?? '',
    scopes: grant.scopes,
    // A workspace key reaches its own workspace and nothing else, whatever its blob says.
    workspaces: kind === WORKSPACE_KEY_CONFIG ? [key.referenceId] : grant.workspaces,
    createdAt: toDate(key.createdAt),
    lastUsedAt: key.lastRequest ? toDate(key.lastRequest) : null,
  }
}

const isNotFound = (error: BackendError) => isAPIError(error.cause) && error.cause.status === 'NOT_FOUND'

const requestHeaders = Effect.gen(function* () {
  const request = yield* WorkerRequest
  return request.headers
})

/**
 * Read one key the caller may see, or fail. Ownership itself is enforced by the plugin from the
 * caller's session — personal keys must belong to them, workspace keys need an admin role — so
 * this only re-checks the result against the expected kind and owner.
 */
function findKey(keyId: string, expected: { kind: ApiKeyKind; ownerId: string }) {
  return Effect.gen(function* () {
    const auth = yield* useAuth
    const headers = yield* requestHeaders
    // `configId` is required here: without it the plugin looks in its default config only, so a
    // workspace key would read as missing.
    const key = yield* operation('apiKeys.get', () =>
      auth.api.getApiKey({ query: { id: keyId, configId: configIdFor(expected.kind) }, headers }),
    ).pipe(
      Effect.catchIf(isNotFound, () => Effect.succeed(null)),
    )
    const record = key ? toRecord(key) : null
    if (!record || record.kind !== expected.kind || record.ownerId !== expected.ownerId) {
      return yield* Effect.fail(new ApiKeyNotFound())
    }
    return record
  })
}

/** Every personal key of the signed-in caller, oldest first. */
export function listPersonalKeys() {
  return Effect.gen(function* () {
    const auth = yield* useAuth
    const headers = yield* requestHeaders
    const { apiKeys } = yield* operation('apiKeys.listPersonal', () =>
      auth.api.listApiKeys({ query: { sortBy: 'createdAt', sortDirection: 'asc' }, headers }),
    )
    return apiKeys.flatMap((key) => {
      const record = toRecord(key)
      return record && record.kind === 'user' ? [record] : []
    })
  })
}

/** Every key of one workspace, oldest first. Uses the caller's session for the admin check. */
export function listWorkspaceKeys(organizationId: string) {
  return Effect.gen(function* () {
    const auth = yield* useAuth
    const headers = yield* requestHeaders
    const { apiKeys } = yield* operation('apiKeys.listWorkspace', () =>
      auth.api.listApiKeys({
        query: { organizationId, sortBy: 'createdAt', sortDirection: 'asc' },
        headers,
      }),
    )
    return apiKeys.flatMap((key) => {
      const record = toRecord(key)
      return record && record.kind === 'workspace' ? [record] : []
    })
  })
}

/**
 * Issue a key and return it with the one-time plaintext secret.
 *
 * Personal keys run as the server on behalf of `ownerId`, which the plugin allows through its
 * explicit `userId` because only the server may pick a key's scopes. The grant is validated by
 * the caller against the owner's live role, so a key is never born wider than its owner.
 */
export function createApiKeyRecord(input: {
  kind: ApiKeyKind
  ownerId: string
  name: string
  grant: ApiKeyGrant
  createdByUserId: string
}) {
  return Effect.gen(function* () {
    const auth = yield* useAuth
    const workspaces =
      input.kind === WORKSPACE_KEY_CONFIG ? [input.ownerId] : input.grant.workspaces
    const created = yield* operation('apiKeys.create', () =>
      auth.api.createApiKey({
        body: {
          configId: configIdFor(input.kind),
          name: input.name.trim(),
          userId: input.kind === WORKSPACE_KEY_CONFIG ? input.createdByUserId : input.ownerId,
          ...(input.kind === WORKSPACE_KEY_CONFIG ? { organizationId: input.ownerId } : {}),
          permissions: grantToPermissions({ scopes: input.grant.scopes, workspaces }),
        },
      }),
    )
    const record = toRecord(created)
    if (!record) return yield* Effect.fail(new ApiKeyNotFound())
    return { row: record, secret: created.key }
  })
}

/** Replace a key with a new one of the same name, scopes and workspaces, returning the new secret. */
export function rotateApiKeyRecord(keyId: string, expected: { kind: ApiKeyKind; ownerId: string; createdByUserId: string }) {
  return Effect.gen(function* () {
    const existing = yield* findKey(keyId, expected)
    const created = yield* createApiKeyRecord({
      kind: existing.kind,
      ownerId: existing.ownerId,
      name: existing.name,
      grant: { scopes: existing.scopes, workspaces: existing.workspaces },
      createdByUserId: expected.createdByUserId,
    })
    yield* revokeApiKeyRecord(keyId, expected).pipe(
      Effect.onError(() =>
        revokeApiKeyRecord(created.row.id, expected).pipe(
          Effect.catch((error) =>
            Effect.logWarning(`apiKeys.rotate: could not undo new key ${created.row.id}: ${String(error)}`),
          ),
        ),
      ),
    )
    return { ...created, previous: existing }
  })
}

/** Change a key's name and grant. Ownership and kind never change; rotating is how a key moves. */
export function updateApiKeyRecord(
  keyId: string,
  expected: { kind: ApiKeyKind; ownerId: string; userId: string },
  next: { name: string; grant: ApiKeyGrant },
) {
  return Effect.gen(function* () {
    const auth = yield* useAuth
    const existing = yield* findKey(keyId, expected)
    const workspaces = existing.kind === WORKSPACE_KEY_CONFIG ? [existing.ownerId] : next.grant.workspaces
    yield* operation('apiKeys.update', () =>
      auth.api.updateApiKey({
        body: {
          keyId: existing.id,
          configId: configIdFor(existing.kind),
          name: next.name.trim(),
          userId: expected.userId,
          permissions: grantToPermissions({ scopes: next.grant.scopes, workspaces }),
        },
      }),
    )
    return {
      row: {
        ...existing,
        name: next.name.trim(),
        scopes: next.grant.scopes,
        workspaces,
      },
      previous: existing,
    }
  })
}

/** Revoked keys stop working immediately: they no longer exist to authenticate against. */
export function revokeApiKeyRecord(keyId: string, expected: { kind: ApiKeyKind; ownerId: string }) {
  return Effect.gen(function* () {
    const auth = yield* useAuth
    const headers = yield* requestHeaders
    const existing = yield* findKey(keyId, expected)
    yield* operation('apiKeys.revoke', () =>
      auth.api.deleteApiKey({
        body: { keyId: existing.id, configId: configIdFor(existing.kind) },
        headers,
      }),
    ).pipe(
      Effect.catchIf(isNotFound, () => Effect.fail(new ApiKeyNotFound())),
    )
    return existing
  })
}

/** Resolve a presented secret to its key, or null when it is unknown, disabled or expired. */
export function authenticateApiKey(secret: string) {
  return Effect.gen(function* () {
    const auth = yield* useAuth
    // No `configId`: the plugin resolves the key in either config and reports which one it hit.
    const result = yield* operation('apiKeys.verify', () => auth.api.verifyApiKey({ body: { key: secret } }))
    const record = result.valid && result.key ? toRecord(result.key) : null
    if (!record || record.scopes.length === 0) return null
    return {
      id: record.id,
      name: record.name,
      kind: record.kind,
      ownerId: record.ownerId,
      scopes: record.scopes,
      workspaces: record.workspaces,
    } satisfies PresentedApiKey
  })
}

/**
 * Remove a workspace's keys when the workspace is deleted.
 *
 * `apikey.referenceId` is polymorphic (a user or a workspace), so it carries no foreign key and
 * the cascade has to be explicit. Personal keys are untouched: their owner still exists, and
 * their workspace list is re-checked per request, so a stale id simply stops matching.
 */
export function deleteWorkspaceApiKeys(organizationId: string) {
  return Effect.gen(function* () {
    const db = yield* Db
    yield* operation('apiKeys.deleteForWorkspace', () =>
      db.delete(apikey).where(and(eq(apikey.configId, WORKSPACE_KEY_CONFIG), eq(apikey.referenceId, organizationId))),
    )
  })
}
