import { organizationMember, user } from '@openlink/db/schema'
import { and, eq } from 'drizzle-orm'
import { Effect } from 'effect'

import { operation } from '../effect/operations'
import { Db } from '../effect/services/db'
import { EmailDispatch } from '../email/dispatch'
import { ServerLog } from '../observability/server-log'

/** Only the insert or update that first sets activeAt may enqueue a notice. */
export const notifyDomainReady = Effect.fn('domain.notifyReady')(function* (domainId: string, organizationId: string) {
  const db = yield* Db
  const owners = yield* operation('domain.verifiedOwners', () => db
    .select({ memberId: organizationMember.id, email: user.email })
    .from(organizationMember)
    .innerJoin(user, eq(user.id, organizationMember.userId))
    .where(and(
      eq(organizationMember.organizationId, organizationId),
      eq(organizationMember.role, 'owner'),
      eq(user.emailVerified, true),
    )))
  const dispatch = yield* EmailDispatch
  for (const { memberId, email } of owners) {
    yield* dispatch.send(email, { type: 'domain-ready', domainId, memberId }, { organizationId })
  }
}, Effect.catch((error) => Effect.sync(() => ServerLog.error('domain.notice_failed', error, { operation: error.operation }))))
