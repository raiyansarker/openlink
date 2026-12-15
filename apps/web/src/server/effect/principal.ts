import { Effect } from 'effect'

import type { ApiKeyKind, ApiKeyScope } from '#/server/auth/api-keys'
import { loadKeyOwner } from '#/server/apikeys/owner'
import { authenticateApiKey } from '#/server/apikeys/service'
import { readBearerApiKey } from '#/server/apikeys/secret'
import { unauthorized } from '#/server/orpc/errors'

import { readSessionEffect } from './session'
import { WorkerRequest } from './services/request'

export type PrincipalUser = { id: string; name: string; email: string }

/**
 * Who an API key acts for.
 *
 * A personal key acts for a person: `ownerId` is their user id and `scopes`/`workspaces` only
 * narrow what they can already do. A workspace key acts for the workspace itself: `ownerId` is
 * the workspace id, it reaches nothing else, and no person's permissions are consulted.
 */
export type ApiKeyPrincipal = {
  id: string
  name: string
  kind: ApiKeyKind
  /** The user id (personal) or workspace id (workspace) the key belongs to. */
  ownerId: string
  scopes: readonly ApiKeyScope[]
  /** Workspaces this key may touch. Always exactly one for a workspace key. */
  workspaces: readonly string[]
}

/**
 * Who is calling: a signed-in member, or an API key. `session.user` is shaped like a Better Auth
 * session so handlers can treat every credential the same way.
 */
export type Principal = {
  session: { user: PrincipalUser }
  apiKey?: ApiKeyPrincipal
}

/** The workspace key's stand-in actor id. It matches no `user` row, so anything user-scoped skips it. */
const workspaceKeyActor = (keyId: string) => `apikey:${keyId}`

/**
 * The user a request runs as, or null when there is no person behind it.
 *
 * This is the one place that decides attribution: a personal key is its owner, a workspace key
 * is nobody. Rows written by a workspace key store a null user; rows written by a personal key
 * are attributed to the person, exactly as if they had used the dashboard.
 */
export const principalUserId = (principal: Principal) =>
  principal.apiKey?.kind === 'workspace' ? null : principal.session.user.id

/**
 * Resolve the caller from either credential.
 *
 * A request that presents an OpenLink API key is judged by that key alone: an unknown, disabled
 * or expired key is a 401 and never falls back to a cookie. Anything that is not an `sk_` bearer
 * token is ignored here and handled as a cookie session.
 */
export const requirePrincipal = Effect.gen(function* () {
  const request = yield* WorkerRequest
  const secret = readBearerApiKey(request.headers.get('authorization'))
  if (secret) {
    const apiKey = yield* authenticateApiKey(secret)
    if (!apiKey) return yield* Effect.fail(unauthorized())

    if (apiKey.kind === 'workspace') {
      return {
        session: { user: { id: workspaceKeyActor(apiKey.id), name: apiKey.name, email: '' } },
        apiKey,
      } satisfies Principal
    }

    // The owner may have been deleted since the key was issued; the key dies with them.
    const owner = yield* loadKeyOwner(apiKey.ownerId)
    if (!owner) return yield* Effect.fail(unauthorized())
    return { session: { user: owner }, apiKey } satisfies Principal
  }

  const session = yield* readSessionEffect
  if (!session) return yield* Effect.fail(unauthorized())
  return { session: { user: session.session.user } } satisfies Principal
})
