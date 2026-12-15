import { Effect } from 'effect'

import { toPersonalApiKeyDto, toWorkspaceApiKeyDto } from '#/server/api/serializers'
import { audit } from '#/server/activity/audit'
import { requireUserPrincipal, requireWorkspaceKeyManager } from '#/server/effect/access'
import { requirePrincipal } from '#/server/effect/principal'
import { os } from '#/server/orpc/implement'
import type { ApiKeyScope } from '#/server/auth/api-keys'

import { currentKeyWorkspaces } from './current'
import { grantProblem, uniqueScopes, uniqueWorkspaces } from './grant'
import {
  createApiKeyRecord,
  listPersonalKeys,
  listWorkspaceKeys,
  revokeApiKeyRecord,
  rotateApiKeyRecord,
  updateApiKeyRecord,
} from './service'

/** A compact, human-readable diff of two scope sets for the activity log. */
const scopeChanges = (before: readonly ApiKeyScope[], after: readonly ApiKeyScope[]) => {
  const added = after.filter((scope) => !before.includes(scope))
  const removed = before.filter((scope) => !after.includes(scope))
  return [
    ...(added.length ? [{ label: 'Scopes added', from: '—', to: added.join(', ') }] : []),
    ...(removed.length ? [{ label: 'Scopes removed', from: removed.join(', '), to: '—' }] : []),
  ]
}

export const apiKeysController = {
  /**
   * The one route a key may call about itself. A key-only client has no cookie session, so this is
   * how it learns what it is holding: its kind, its scopes, and the workspaces it can reach with the
   * role it holds in each. It changes nothing and mints nothing.
   */
  getCurrentApiKey: os.apiKeys.getCurrentApiKey.effect(function* ({ errors }) {
    const principal = yield* requirePrincipal
    const apiKey = principal.apiKey
    if (!apiKey) {
      return yield* Effect.fail(errors.UNAUTHORIZED({ message: 'This endpoint needs an API key' }))
    }
    return {
      id: apiKey.id,
      name: apiKey.name,
      kind: apiKey.kind,
      scopes: [...apiKey.scopes],
      workspaces: yield* currentKeyWorkspaces(apiKey),
    }
  }),

  // ---------------------------------------------------------------- personal keys
  // Yours alone. No workspace in the path, because the owner is the caller.

  listPersonalApiKeys: os.apiKeys.listPersonalApiKeys.effect(function* () {
    yield* requireUserPrincipal
    const rows = yield* listPersonalKeys()
    return { items: rows.map(toPersonalApiKeyDto) }
  }),

  createPersonalApiKey: os.apiKeys.createPersonalApiKey.effect(function* ({ input, errors }) {
    const principal = yield* requireUserPrincipal
    const userId = principal.session.user.id
    const name = input.body.name.trim()
    if (!name) return yield* Effect.fail(errors.BAD_REQUEST({ message: 'Enter a name for the key' }))

    const scopes = uniqueScopes(input.body.scopes)
    const workspaces = uniqueWorkspaces(input.body.workspaces)
    const problem = yield* grantProblem(userId, scopes, workspaces)
    if (problem) return yield* Effect.fail(errors.BAD_REQUEST({ message: problem }))

    const { row, secret } = yield* createApiKeyRecord({
      kind: 'user',
      ownerId: userId,
      name,
      grant: { scopes, workspaces },
      createdByUserId: userId,
    })

    // Logged in every workspace it can reach: a personal key is not a secret from the people
    // whose workspace it opens. Admins still cannot see or revoke it — that stays with the owner.
    yield* Effect.forEach(
      row.workspaces,
      (organizationId) =>
        audit(principal, {
          organizationId,
          action: 'apikey.created',
          target: { type: 'api_key', id: row.id, label: row.name },
          changes: [{ label: 'Kind', from: '—', to: 'Personal' }],
        }),
      { discard: true },
    )

    return { ...toPersonalApiKeyDto(row), secret }
  }),

  updatePersonalApiKey: os.apiKeys.updatePersonalApiKey.effect(function* ({ input, errors }) {
    const principal = yield* requireUserPrincipal
    const userId = principal.session.user.id
    const name = input.body.name.trim()
    if (!name) return yield* Effect.fail(errors.BAD_REQUEST({ message: 'Enter a name for the key' }))

    const scopes = uniqueScopes(input.body.scopes)
    const workspaces = uniqueWorkspaces(input.body.workspaces)
    const problem = yield* grantProblem(userId, scopes, workspaces)
    if (problem) return yield* Effect.fail(errors.BAD_REQUEST({ message: problem }))

    const { row, previous } = yield* updateApiKeyRecord(
      input.params.keyId,
      { kind: 'user', ownerId: userId, userId },
      { name, grant: { scopes, workspaces } },
    ).pipe(Effect.catchTag('ApiKeyNotFound', () => Effect.fail(errors.NOT_FOUND({ message: 'API key not found' }))))

    const changes = scopeChanges(previous.scopes, row.scopes)
    if (changes.length > 0) {
      yield* Effect.forEach(
        uniqueWorkspaces([...previous.workspaces, ...row.workspaces]),
        (organizationId) =>
          audit(principal, {
            organizationId,
            action: 'apikey.scopes_changed',
            target: { type: 'api_key', id: row.id, label: row.name },
            changes,
          }),
        { discard: true },
      )
    }
    return toPersonalApiKeyDto(row)
  }),

  rotatePersonalApiKey: os.apiKeys.rotatePersonalApiKey.effect(function* ({ input, errors }) {
    const principal = yield* requireUserPrincipal
    const userId = principal.session.user.id

    const { row, secret, previous } = yield* rotateApiKeyRecord(input.params.keyId, {
      kind: 'user',
      ownerId: userId,
      createdByUserId: userId,
    }).pipe(Effect.catchTag('ApiKeyNotFound', () => Effect.fail(errors.NOT_FOUND({ message: 'API key not found' }))))

    yield* Effect.forEach(
      row.workspaces,
      (organizationId) =>
        audit(principal, {
          organizationId,
          action: 'apikey.rotated',
          target: { type: 'api_key', id: row.id, label: row.name },
        }),
      { discard: true },
    )
    yield* Effect.forEach(
      previous.workspaces,
      (organizationId) =>
        audit(principal, {
          organizationId,
          action: 'apikey.revoked',
          target: { type: 'api_key', id: previous.id, label: previous.name },
        }),
      { discard: true },
    )
    return { ...toPersonalApiKeyDto(row), secret }
  }),

  revokePersonalApiKey: os.apiKeys.revokePersonalApiKey.effect(function* ({ input, errors }) {
    const principal = yield* requireUserPrincipal
    const userId = principal.session.user.id
    const revoked = yield* revokeApiKeyRecord(input.params.keyId, {
      kind: 'user',
      ownerId: userId,
    }).pipe(Effect.catchTag('ApiKeyNotFound', () => Effect.fail(errors.NOT_FOUND({ message: 'API key not found' }))))

    yield* Effect.forEach(
      revoked.workspaces,
      (organizationId) =>
        audit(principal, {
          organizationId,
          action: 'apikey.revoked',
          target: { type: 'api_key', id: revoked.id, label: revoked.name },
        }),
      { discard: true },
    )
    return {}
  }),

  // ---------------------------------------------------------------- workspace keys
  // Owned by the workspace, managed by its owners and admins, unaffected by their departure.

  listApiKeys: os.apiKeys.listApiKeys.effect(function* ({ input }) {
    yield* requireWorkspaceKeyManager(input.params.organizationId)
    const rows = yield* listWorkspaceKeys(input.params.organizationId)
    return { items: rows.map(toWorkspaceApiKeyDto) }
  }),

  createApiKey: os.apiKeys.createApiKey.effect(function* ({ input, errors }) {
    const { session } = yield* requireWorkspaceKeyManager(input.params.organizationId)
    const organizationId = input.params.organizationId
    const name = input.body.name.trim()
    if (!name) return yield* Effect.fail(errors.BAD_REQUEST({ message: 'Enter a name for the key' }))

    const scopes = uniqueScopes(input.body.scopes)
    if (scopes.length === 0) {
      return yield* Effect.fail(errors.BAD_REQUEST({ message: 'Choose at least one scope' }))
    }

    const { row, secret } = yield* createApiKeyRecord({
      kind: 'workspace',
      ownerId: organizationId,
      name,
      grant: { scopes, workspaces: [organizationId] },
      createdByUserId: session.session.user.id,
    })
    yield* audit(session, {
      organizationId,
      action: 'apikey.created',
      target: { type: 'api_key', id: row.id, label: row.name },
      changes: [{ label: 'Kind', from: '—', to: 'Workspace' }],
    })
    return { ...toWorkspaceApiKeyDto(row), secret }
  }),

  updateApiKey: os.apiKeys.updateApiKey.effect(function* ({ input, errors }) {
    const { session } = yield* requireWorkspaceKeyManager(input.params.organizationId)
    const organizationId = input.params.organizationId
    const name = input.body.name.trim()
    if (!name) return yield* Effect.fail(errors.BAD_REQUEST({ message: 'Enter a name for the key' }))

    const scopes = uniqueScopes(input.body.scopes)
    if (scopes.length === 0) {
      return yield* Effect.fail(errors.BAD_REQUEST({ message: 'Choose at least one scope' }))
    }

    const { row, previous } = yield* updateApiKeyRecord(
      input.params.keyId,
      { kind: 'workspace', ownerId: organizationId, userId: session.session.user.id },
      { name, grant: { scopes, workspaces: [organizationId] } },
    ).pipe(Effect.catchTag('ApiKeyNotFound', () => Effect.fail(errors.NOT_FOUND({ message: 'API key not found' }))))

    const changes = scopeChanges(previous.scopes, row.scopes)
    if (changes.length > 0) {
      yield* audit(session, {
        organizationId,
        action: 'apikey.scopes_changed',
        target: { type: 'api_key', id: row.id, label: row.name },
        changes,
      })
    }
    return toWorkspaceApiKeyDto(row)
  }),

  rotateApiKey: os.apiKeys.rotateApiKey.effect(function* ({ input, errors }) {
    const { session } = yield* requireWorkspaceKeyManager(input.params.organizationId)
    const organizationId = input.params.organizationId

    const { row, secret, previous } = yield* rotateApiKeyRecord(input.params.keyId, {
      kind: 'workspace',
      ownerId: organizationId,
      createdByUserId: session.session.user.id,
    }).pipe(Effect.catchTag('ApiKeyNotFound', () => Effect.fail(errors.NOT_FOUND({ message: 'API key not found' }))))

    yield* audit(session, {
      organizationId,
      action: 'apikey.rotated',
      target: { type: 'api_key', id: row.id, label: row.name },
    })
    yield* audit(session, {
      organizationId,
      action: 'apikey.revoked',
      target: { type: 'api_key', id: previous.id, label: previous.name },
    })
    return { ...toWorkspaceApiKeyDto(row), secret }
  }),

  revokeApiKey: os.apiKeys.revokeApiKey.effect(function* ({ input, errors }) {
    const { session } = yield* requireWorkspaceKeyManager(input.params.organizationId)
    const organizationId = input.params.organizationId

    const revoked = yield* revokeApiKeyRecord(input.params.keyId, {
      kind: 'workspace',
      ownerId: organizationId,
    }).pipe(Effect.catchTag('ApiKeyNotFound', () => Effect.fail(errors.NOT_FOUND({ message: 'API key not found' }))))

    yield* audit(session, {
      organizationId,
      action: 'apikey.revoked',
      target: { type: 'api_key', id: revoked.id, label: revoked.name },
    })
    return {}
  }),
}
