import { DomainSdkError, normalizeHostname, type DnsRecord } from '@openlink/domain'
import { and, eq, isNull } from 'drizzle-orm'
import { Data, Effect } from 'effect'
import { customDomain } from '@openlink/db/schema'
import { operation } from '#/server/effect/operations'
import { Db } from '#/server/effect/services/db'
import { Bindings } from '#/server/effect/services/bindings'
import { useDomainClient } from '#/server/effect/services/domain-client'

import { notifyDomainReady } from './activation'

/** The hostname is already connected, to this or another workspace. */
export class DomainTaken extends Data.TaggedError('DomainTaken')<{}> {}

function isUniqueViolation(cause: unknown): boolean {
  const seen = new Set<unknown>()
  while (cause instanceof Error && !seen.has(cause)) {
    seen.add(cause)
    if (/UNIQUE/i.test(cause.message)) return true
    cause = cause.cause
  }
  return false
}

/** The form hostnames are stored in. An invalid one is left as typed; the provider rejects it. */
function storedHostname(hostname: string) {
  try {
    return normalizeHostname(hostname)
  } catch {
    return hostname.trim().toLowerCase()
  }
}

const isProviderConflict = (cause: unknown) => cause instanceof DomainSdkError && cause.code === 'DOMAIN_CONFLICT'

function mapReadiness(status: string): (typeof customDomain.$inferSelect)['readiness'] {
  if (status === 'active') return 'active'
  if (status === 'failed' || status === 'misconfigured') return 'failed'
  // Only the certificate is left once the provider has accepted the DNS records.
  if (status === 'pending_certificate') return 'verifying'
  if (status.startsWith('pending')) return 'pending'
  return 'verifying'
}

function mapRecordStatus(status: DnsRecord['status']) {
  if (status === 'valid') return 'verified'
  if (status === 'invalid') return 'failed'
  return 'required'
}

/** Stored records as a list; anything unreadable counts as no records. */
function parseDnsRecords(json: string): { status?: string }[] {
  try {
    const parsed: unknown = JSON.parse(json || '[]')
    return Array.isArray(parsed) ? (parsed as { status?: string }[]) : []
  } catch {
    return []
  }
}

const PURPOSE_ORDER: Record<string, number> = { routing: 0, ownership: 1, certificate: 2 }

/**
 * The records the customer has to create, in a stable order.
 *
 * A provider answers with the routing CNAME plus ownership and certificate
 * records. Every distinct value is kept, because one name can need several at
 * once: a certificate order authorises once per key type, and Cloudflare asks
 * for every TXT value it returns. Only exact repeats are dropped, and because a
 * check replaces the stored set, a value the provider stops asking for
 * disappears instead of piling up.
 */
function canonicalDnsRecords(records: readonly DnsRecord[]): DnsRecord[] {
  const seen = new Set<string>()
  const kept: DnsRecord[] = []
  for (const record of records) {
    // Values are kept as they are (TXT is case-sensitive); names are not.
    const name = record.name.trim().replace(/\.$/, '').toLowerCase()
    const value = record.value.trim()
    if (!name || !value) continue
    const key = `${record.type}\u0000${name}\u0000${value}`
    if (seen.has(key)) continue
    seen.add(key)
    kept.push({ ...record, name, value })
  }
  const purpose = (record: DnsRecord) => PURPOSE_ORDER[record.purpose] ?? 3
  return kept.sort(
    (a, b) =>
      purpose(a) - purpose(b) ||
      a.name.localeCompare(b.name) ||
      a.type.localeCompare(b.type) ||
      a.value.localeCompare(b.value),
  )
}

function serializeDnsRecords(records: readonly DnsRecord[]) {
  return JSON.stringify(
    canonicalDnsRecords(records).map((record) => ({
      type: record.type,
      host: record.name,
      value: record.value,
      purpose: record.purpose === 'other' ? 'routing' : record.purpose,
      status: mapRecordStatus(record.status),
    })),
  )
}

export function listDomainsForOrganization(organizationId: string) {
  return Effect.gen(function* () {
    const db = yield* Db
    return yield* operation('domain.list', () =>
      db.select().from(customDomain).where(eq(customDomain.organizationId, organizationId)),
    )
  })
}

export function refreshCustomDomain(domainId: string, source: 'manual' | 'workflow' = 'manual') {
  return Effect.gen(function* () {
    const db = yield* Db
    const [row] = yield* operation('domain.refresh.select', () =>
      db.select().from(customDomain).where(eq(customDomain.id, domainId)).limit(1),
    )
    if (!row) return null
    if (source === 'workflow' && (row.activeAt || row.provider !== 'cloudflare')) return row

    // Local (memory) domains have nothing to check, and the in-memory provider
    // forgets them between requests: confirm them instead of asking it.
    if (row.provider === 'memory') {
      const [confirmed] = yield* operation('domain.refresh.update', () =>
        db
          .update(customDomain)
          .set({
            readiness: 'active',
            dnsRecordsJson: JSON.stringify(
              parseDnsRecords(row.dnsRecordsJson).map((record) => ({ ...record, status: 'verified' })),
            ),
            activeAt: row.activeAt ?? new Date(),
            updatedAt: new Date(),
          })
          .where(eq(customDomain.id, domainId))
          .returning(),
      )
      return confirmed ?? null
    }

    const client = yield* useDomainClient
    const remote = yield* operation('domain.refresh.provider', () => client.refresh(row.hostname))
    const readiness = mapReadiness(remote.status)
    const activeAt = readiness === 'active' ? row.activeAt ?? new Date() : row.activeAt
    // A provider that answers before it has generated its records (a certificate
    // order still being created) must not clear the instructions being worked from.
    const recordsAnswered = readiness === 'active' || (remote.records?.length ?? 0) > 0

    const [updated] = yield* operation('domain.refresh.update', () =>
      db
        .update(customDomain)
        .set({
          readiness,
          providerDomainId: remote.id ?? row.providerDomainId,
          dnsRecordsJson: recordsAnswered ? serializeDnsRecords(remote.records ?? []) : row.dnsRecordsJson,
          activeAt,
          updatedAt: new Date(),
        })
        // A slow pending check must not overwrite an activation committed while it was in flight.
        .where(and(eq(customDomain.id, domainId), row.activeAt ? undefined : isNull(customDomain.activeAt)))
        .returning(),
    )

    if (!updated) {
      const [current] = yield* operation('domain.refresh.current', () =>
        db.select().from(customDomain).where(eq(customDomain.id, domainId)).limit(1),
      )
      return current ?? null
    }
    if (row.provider === 'cloudflare' && !row.activeAt && updated.activeAt) {
      yield* notifyDomainReady(updated.id, updated.organizationId)
    }
    return updated
  })
}

export function registerCustomDomain(input: {
  organizationId: string
  hostname: string
}) {
  return Effect.gen(function* () {
    const db = yield* Db
    const bindings = yield* Bindings
    // Checked before the provider is asked: for a hostname it already has, the provider hands
    // back the existing registration, which belongs to whoever connected it first.
    const [taken] = yield* operation('domain.register.check', () =>
      db.select({ id: customDomain.id }).from(customDomain).where(eq(customDomain.hostname, storedHostname(input.hostname))).limit(1),
    )
    if (taken) return yield* Effect.fail(new DomainTaken())

    const client = yield* useDomainClient
    const created = yield* operation('domain.register.provider', () => client.add(input.hostname)).pipe(
      Effect.catchIf((error) => isProviderConflict(error.cause), () => Effect.fail(new DomainTaken())),
    )

    // The provider registers the records after the hostname exists (an ownership TXT, and the
    // certificate order that follows it), so the creation answer is often incomplete. Reading it
    // back lists everything the customer has to add up front, instead of the list growing the
    // first time they press "Verify DNS". Failing to read back is not a failed registration.
    const remote = yield* operation('domain.register.records', () => client.refresh(created.hostname)).pipe(
      Effect.catch(() => Effect.succeed(created)),
    )

    const id = crypto.randomUUID()
    const now = new Date()
    const provider = bindings.DOMAIN_PROVIDER === 'cloudflare' ? 'cloudflare' : 'memory'

    const readiness = mapReadiness(remote.status)

    const [row] = yield* operation('domain.register.insert', () =>
      db
        .insert(customDomain)
        .values({
          id,
          organizationId: input.organizationId,
          hostname: created.hostname,
          readiness,
          // Locally (memory provider) a domain is active the moment it's added.
          activeAt: readiness === 'active' ? now : null,
          provider,
          providerDomainId: remote.id ?? created.id,
          dnsRecordsJson: serializeDnsRecords([...(created.records ?? []), ...(remote.records ?? [])]),
          createdAt: now,
          updatedAt: now,
        })
        .returning(),
    ).pipe(
      Effect.catchIf(
        (error) => isUniqueViolation(error.cause),
        // Someone connected it between the check and the insert: the provider entry is theirs, so keep it.
        () => Effect.fail(new DomainTaken()),
      ),
      Effect.tapError((error) =>
        error._tag === 'DomainTaken'
          ? Effect.void
          : // We just registered it and could not record it: undo, so the provider and the table agree.
            operation('domain.register.undo', () => client.remove(created.hostname)).pipe(
              Effect.catch((undo) => Effect.logWarning(`domain.register: could not undo ${created.hostname}: ${String(undo.cause)}`)),
            ),
      ),
    )

    if (row.provider === 'cloudflare' && row.activeAt) yield* notifyDomainReady(row.id, row.organizationId)
    return row
  })
}

export function removeCustomDomain(domainId: string, organizationId: string) {
  return Effect.gen(function* () {
    const db = yield* Db
    const [row] = yield* operation('domain.remove.select', () =>
      db
        .select()
        .from(customDomain)
        .where(
          and(eq(customDomain.id, domainId), eq(customDomain.organizationId, organizationId)),
        )
        .limit(1),
    )
    if (!row) return false

    const client = yield* useDomainClient
    yield* operation('domain.remove.provider', () => client.remove(row.hostname))
    yield* operation('domain.remove.delete', () =>
      db.delete(customDomain).where(eq(customDomain.id, domainId)),
    )
    return true
  })
}
