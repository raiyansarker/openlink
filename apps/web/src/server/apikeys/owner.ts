import { eq } from 'drizzle-orm'
import { Effect } from 'effect'

import { user } from '@openlink/db/schema'
import { operation } from '#/server/effect/operations'
import { Db } from '#/server/effect/services/db'

export type KeyOwner = { id: string; name: string; email: string }

/**
 * Load the person behind a personal key, so `session.user` is genuinely them.
 *
 * Kept in its own module because it is the one place a key request touches the user table: the
 * router tests mock this to describe who a key acts for without a database.
 */
export const loadKeyOwner = (userId: string) =>
  Effect.gen(function* () {
    const db = yield* Db
    const [owner] = yield* operation('apiKeys.owner', () =>
      db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, userId)).limit(1),
    )
    return (owner as KeyOwner | undefined) ?? null
  })
