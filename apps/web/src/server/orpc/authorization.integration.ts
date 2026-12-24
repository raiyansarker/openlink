// @ts-ignore -- Bun provides this API at runtime; the web app has no Bun test typings.
import { beforeEach, describe, expect, mock, test } from 'bun:test'
import { API_KEY_SCOPES } from '@openlink/contracts'
import type { customDomain, link } from '@openlink/db/schema'
import { Context, Effect } from 'effect'
import type { ApiKeyRecord } from '../apikeys/service'
import type { WorkerBindings } from '../env'
import { Bindings } from '../effect/services/bindings'
import { EmailDispatch } from '../email/dispatch'
import type { OrganizationRole } from '../org/permissions'
import type { ApiKeyPrincipal } from '../effect/principal'

// Explicitly launched by authorization.test.ts, not discovered by `bun test src`.
// Keep the real router, contracts, serializers, permissions and Effect error wrapper.
const now = new Date('2026-01-01T00:00:00.000Z')
const org = { id: 'org-1', name: 'Workspace', slug: 'workspace', weeklyAnalyticsDigest: true, createdAt: now, updatedAt: now }
const domain: typeof customDomain.$inferSelect = {
  id: 'domain-1', organizationId: org.id, hostname: 'go.example.com',
  readiness: 'active', provider: 'memory', providerDomainId: null,
  dnsRecordsJson: '[]', activeAt: now,
  createdAt: now, updatedAt: now,
}
const linkRow: typeof link.$inferSelect = {
  id: 'link-1', organizationId: org.id, domainId: domain.id, slug: 'hello', folderId: null,
  alias: null, title: null, description: null, destinationUrl: 'https://example.com/',
  status: 'active', enabled: true, activateAt: null,
  expiresAt: null, maxClicks: null, clickCount: 0, passwordHash: null,
  expiredDestinationUrl: null, fallbackDestinationUrl: null, tagsJson: '[]',
  utmJson: null, metadataJson: null, deliveryJson: null, createdByUserId: 'user-1', createdAt: now, updatedAt: now,
}
let role: OrganizationRole | null = 'viewer'

let authenticated = true
const session = { session: { user: { id: 'user-1', email: 'user@example.com' }, session: { id: 'sess-current' } } }
/** The principal a cookie request acts as (see effect/principal.ts). */
const cookieActor = expect.objectContaining({ session: { user: session.session.user } })
const requireSession = mock((_request: Request) => Effect.succeed(authenticated ? session : null))
const requireOrgMembership = mock((_userId: string, _organizationId: string) =>
  Effect.succeed(role === null ? null : { role }),
)
const getDomainInOrganization = mock((_domainId: string, _organizationId: string) => Effect.succeed(domain))
const getOrganizationById = mock((_organizationId: string) => Effect.succeed(org))
const listOrganizationsForUser = mock((_userId: string) => Effect.succeed([{ organization: org, member: { role, joinedAt: now } }]))
// The live role in a set of workspaces, in one query. `role = null` models "not a member".
const listMembershipsForUserIn = mock((_userId: string, organizationIds: readonly string[]) =>
  Effect.succeed(
    role === null || !organizationIds.includes(org.id)
      ? []
      : [{ organization: org, member: { role, joinedAt: now } }],
  ),
)
const createMemberInvite = mock((input: { organizationId: string; email: string; role: string; createdByUserId: string }) => Effect.succeed({
  invite: { id: 'invite-1', ...input, expiresAt: now }, token: 'invite-token',
}))
const memberRow = { userId: 'user-2', name: 'Teammate', email: 'mate@example.com', image: null, role: 'member' as const, joinedAt: now }
const inviteRow = { id: 'invite-1', organizationId: org.id, email: 'invitee@example.com', role: 'member' as const, tokenHash: 'h', kind: 'member' as const, expiresAt: now, acceptedAt: null, createdByUserId: null, createdAt: now }
const listMembers = mock((_organizationId: string) => Effect.succeed([memberRow]))
const updateMemberRole = mock((input: { role: 'admin' | 'member' | 'viewer' }) => Effect.succeed({ ...memberRow, role: input.role, previousRole: 'member' as const }))
const removeMember = mock((_input: unknown) => Effect.succeed(memberRow))
const transferOwnership = mock((_input: unknown) => Effect.succeed(memberRow))
const updateOrganization = mock((input: { name?: string; weeklyAnalyticsDigest?: boolean }) => Effect.succeed({
  ...org, name: input.name ?? org.name, weeklyAnalyticsDigest: input.weeklyAnalyticsDigest ?? org.weeklyAnalyticsDigest,
}))
const deleteOrganization = mock((_organizationId: string) => Effect.void)
const listPendingInvites = mock((_organizationId: string) => Effect.succeed([inviteRow]))
const revokeInvite = mock((_organizationId: string, _inviteId: string) => Effect.succeed({ id: 'invite-1', email: 'invitee@example.com' }))
const resendInvite = mock((_organizationId: string, _inviteId: string) => Effect.succeed({ invite: inviteRow, token: 'rotated' }))
const folderRow = { id: 'folder-1', organizationId: org.id, parentId: null, name: 'Docs', createdAt: now, updatedAt: now }
const listFolders = mock((_organizationId: string) => Effect.succeed([folderRow]))
const createFolder = mock((input: { name: string }) => Effect.succeed({ ...folderRow, name: input.name }))
const updateFolder = mock((input: { name?: string }) => Effect.succeed({ ...folderRow, name: input.name ?? folderRow.name }))
const deleteFolder = mock((_input: unknown) => Effect.succeed(folderRow))
const ensureFolderInOrganization = mock((_organizationId: string, _folderId: string) => Effect.succeed(folderRow))
const queryOrganizationLinks = mock((_input: unknown) => Effect.succeed({ items: [linkRow], total: 7 }))
const moveLinks = mock((_input: unknown) => Effect.succeed(2))
const addTagsToLinks = mock((_input: unknown) => Effect.succeed(2))
const deleteLinks = mock((_input: unknown) => Effect.succeed(2))
const activityRow = { id: 'evt-1', organizationId: org.id, actorType: 'member' as const, actorUserId: 'user-1', actorLabel: 'Ada', action: 'link.created', category: 'links' as const, targetType: 'link', targetId: 'link-1', targetLabel: 'hello', source: 'dashboard' as const, detailsJson: JSON.stringify({ changes: [{ label: 'Title', from: '—', to: 'Hi' }] }), ipAddress: '203.0.113.9', createdAt: now }
const listActivity = mock((_input: unknown) => Effect.succeed({ items: [activityRow], nextCursor: undefined as string | undefined }))
const audit = mock((_session: unknown, _event: unknown) => Effect.void)
const workspaceKeyRow: ApiKeyRecord = { id: 'key-1', kind: 'workspace', ownerId: org.id, name: 'CI deploy', prefix: 'sk_8f3a', scopes: ['links:read', 'links:write'], workspaces: [org.id], createdAt: now, lastUsedAt: null }
const personalKeyRow: ApiKeyRecord = { id: 'pkey-1', kind: 'user', ownerId: 'user-1', name: 'Laptop', prefix: 'sk_1a2b', scopes: ['links:read'], workspaces: [org.id], createdAt: now, lastUsedAt: null }
let keyPrincipal: ApiKeyPrincipal | null = null
const authenticateApiKey = mock((_secret: string) => Effect.succeed(keyPrincipal))
const loadKeyOwner = mock((userId: string) =>
  Effect.succeed(userId === 'user-1' ? { id: 'user-1', name: 'Ada', email: 'user@example.com' } : null),
)
const listWorkspaceKeys = mock((_organizationId: string) => Effect.succeed([workspaceKeyRow]))
const listPersonalKeys = mock(() => Effect.succeed([personalKeyRow]))
const keyRowFor = (kind: 'user' | 'workspace') => (kind === 'workspace' ? workspaceKeyRow : personalKeyRow)
const createApiKeyRecord = mock((input: { kind: 'user' | 'workspace'; ownerId: string; name: string; grant: { scopes: string[]; workspaces: string[] }; createdByUserId: string }) =>
  Effect.succeed({
    row: { ...keyRowFor(input.kind), kind: input.kind, ownerId: input.ownerId, name: input.name, scopes: input.grant.scopes as never, workspaces: input.grant.workspaces },
    secret: 'sk_secret-value',
  }))
const updateApiKeyRecord = mock((_keyId: string, expected: { kind: 'user' | 'workspace' }, next: { name: string; grant: { scopes: string[]; workspaces: string[] } }) =>
  Effect.succeed({
    row: { ...keyRowFor(expected.kind), name: next.name, scopes: next.grant.scopes as never, workspaces: next.grant.workspaces },
    previous: keyRowFor(expected.kind),
  }))
const rotateApiKeyRecord = mock((_keyId: string, expected: { kind: 'user' | 'workspace' }) =>
  Effect.succeed({ row: { ...keyRowFor(expected.kind), id: 'key-2' }, secret: 'sk_rotated-value', previous: keyRowFor(expected.kind) }))
const revokeApiKeyRecord = mock((_keyId: string, expected: { kind: 'user' | 'workspace' }) => Effect.succeed(keyRowFor(expected.kind)))
const deleteWorkspaceApiKeys = mock((_organizationId: string) => Effect.void)
const deviceRow = { id: 'sess-current', ipAddress: '203.0.113.7', userAgent: 'UA', city: 'Dhaka', country: 'BD', latitude: 23.8, longitude: 90.4, signInMethod: 'github', createdAt: now, updatedAt: now, expiresAt: now }
const listDeviceSessions = mock((_userId: string) => Effect.succeed([deviceRow, { ...deviceRow, id: 'sess-laptop', city: null, latitude: null, longitude: null }]))
const revokeDeviceSession = mock((_input: unknown) => Effect.void)
const revokeOtherDeviceSessions = mock((_input: unknown) => Effect.succeed(2))
const listDomainsForOrganization = mock((_organizationId: string) => Effect.succeed([domain]))
const registerCustomDomain = mock((_input: unknown) => Effect.succeed(domain))
const removeCustomDomain = mock((_domainId: string, _organizationId: string) => Effect.succeed(true))
const refreshCustomDomain = mock((_domainId: string) => Effect.succeed(domain))
const createLinkRecord = mock((_input: unknown) => Effect.succeed(linkRow))
const getLinkInDomain = mock((_domainId: string, _linkId: string) => Effect.succeed(linkRow))
const getLinkInOrganization = mock((_organizationId: string, _linkId: string) => Effect.succeed(linkRow as typeof linkRow | null))
const listLinksForDomain = mock((_domainId: string) => Effect.succeed([linkRow]))
const updateLinkRecord = mock((existing: typeof linkRow, input: { title?: string; password?: string | null }) => Effect.succeed({
  ...existing, title: input.title ?? existing.title,
  passwordHash: input.password ? 'hashed-password' : existing.passwordHash,
}))
const deleteLinkRecord = mock((_linkId: string) => Effect.void)
const myInviteRow = {
  id: 'invite-9', role: 'admin' as const, expiresAt: now, createdAt: now,
  organizationId: 'org-other', organizationName: 'Other Co', organizationSlug: 'other', organizationLogoKey: null,
  invitedByName: 'Grace', invitedByImage: 'https://example.com/grace.png',
}
const listInvitesForEmail = mock((_email: string) => Effect.succeed([myInviteRow]))
const acceptInviteById = mock((_input: unknown) =>
  Effect.succeed({ org: { ...org, id: 'org-other', name: 'Other Co', slug: 'other' }, member: { id: 'm-9', organizationId: 'org-other', userId: 'user-1', role: 'admin' as const, joinedAt: now } }),
)
const findInviteForEmail = mock((_input: unknown) => Effect.succeed<{ status: 'pending'; row: typeof myInviteRow } | { status: 'accepted' } | null>({ status: 'pending', row: myInviteRow }))
const declineInviteForEmail = mock((_input: unknown) => Effect.succeed({ id: 'invite-9', email: 'user@example.com', organizationId: 'org-other' }))
const createOrganizationForUser = mock((_input: unknown) => Effect.die(new Error('Unexpected organization creation')))
const signIn = mock((_input: unknown) => Effect.die(new Error('Unexpected sign in')))
const signUp = mock((_input: unknown) => Effect.die(new Error('Unexpected sign up')))
const signOut = mock((_request: Request) => Effect.die(new Error('Unexpected sign out')))
const runHealthChecks = mock(() => Effect.die(new Error('Unexpected health check')))
// Boundary workflows are mocked, so infrastructure bindings are intentionally absent.
const testBindings = {
  DOMAIN_PROVIDER: 'memory', BETTER_AUTH_URL: 'http://localhost',
} as WorkerBindings
// Email dispatch is a no-op here: the tests check authorization, not delivery.
const requestEffectContext = Effect.succeed(
  Context.make(Bindings, testBindings).pipe(Context.add(EmailDispatch, { send: () => Effect.void })),
)

mock.module('#/server/auth/session', () => ({ requireSession }))
mock.module('#/server/auth/service', () => ({ signIn, signUp, signOut }))
mock.module('#/server/api/access', () => ({ requireOrgMembership, getDomainInOrganization }))
mock.module('#/server/domain/service', () => ({ listDomainsForOrganization, registerCustomDomain, removeCustomDomain, refreshCustomDomain }))
const domainLinkCounts = mock((_organizationId: string) => Effect.succeed(new Map<string, number>()))
const domainLinkCount = mock((_organizationId: string, _domainId: string) => Effect.succeed(0))
mock.module('#/server/domain/domain-links', () => ({
  DomainLinks: { counts: domainLinkCounts, countFor: domainLinkCount },
}))
mock.module('#/server/links/service', () => ({ createLinkRecord, getLinkInDomain, getLinkInOrganization, listLinksForDomain, updateLinkRecord, deleteLinkRecord }))
mock.module('#/server/org/service', () => ({
  createMemberInvite, getOrganizationById, listOrganizationsForUser, listMembershipsForUserIn,
  createOrganizationForUser,
  listInvitesForEmail, acceptInviteById, declineInviteForEmail, findInviteForEmail,
}))
mock.module('#/server/org/members', () => ({
  listMembers, updateMemberRole, removeMember, transferOwnership, updateOrganization,
  deleteOrganization, listPendingInvites, revokeInvite, resendInvite,
}))
mock.module('#/server/folders/service', () => ({
  listFolders, createFolder, updateFolder, deleteFolder, ensureFolderInOrganization,
}))
mock.module('#/server/links/queries', () => ({ queryOrganizationLinks }))
mock.module('#/server/links/bulk', () => ({ moveLinks, addTagsToLinks, deleteLinks }))
const summarizeTarget = mock((_input: unknown) =>
  Effect.succeed({ total: 3, people: 1, since: now.toISOString(), kinds: { edits: 2, hold: 1 } }),
)
mock.module('#/server/activity/service', () => ({ listActivity, summarizeTarget }))
mock.module('#/server/activity/audit', () => ({ audit }))
mock.module('#/server/apikeys/service', () => ({
  authenticateApiKey, listPersonalKeys, listWorkspaceKeys, createApiKeyRecord,
  updateApiKeyRecord, rotateApiKeyRecord, revokeApiKeyRecord, deleteWorkspaceApiKeys,
}))
mock.module('#/server/apikeys/owner', () => ({ loadKeyOwner }))
const updateProfile = mock((_userId: string, _input: unknown) => Effect.succeed({ name: 'User', imageUrl: '/api/media/avatars/user-1/new.webp' as string | null }))
mock.module('#/server/account/profile', () => ({ Profile: { update: updateProfile } }))
const sendInviteAcceptedEmail = mock((_input: unknown) => Effect.void)
mock.module('#/server/org/invite-email', () => ({ sendInviteEmail: () => Effect.void, sendInviteAcceptedEmail }))
// The verified-email check and per-user limit are covered in invite-guard.test.ts.
mock.module('#/server/account/invite-guard', async () => {
  const { requireAuthSession } = await import('#/server/effect/session')
  return { requireInvitee: requireAuthSession.pipe(Effect.map((session) => ({ ok: true as const, session }))) }
})
// Share-card image storage is tested in links/preview-images.test.ts; here it only has to stay out of the way.
const storePreviewImage = mock((_organizationId: string, _file: Blob) => Effect.succeed('/api/media/previews/org-1/card.png'))
mock.module('#/server/links/preview-images', () => ({
  LinkPreviewImages: {
    store: storePreviewImage,
    discard: () => Effect.void,
    checkOwned: () => Effect.void,
    withImage: (requested: unknown, _current: unknown, image: string | null | undefined) =>
      image ? { ...(requested as object), imageUrl: image } : requested,
    urlOf: () => null,
    urlsOf: () => Effect.succeed([]),
    releaseIfUnused: () => Effect.void,
  },
}))
mock.module('#/server/devices/sessions', () => ({
  DeviceSessions: { list: listDeviceSessions, revoke: revokeDeviceSession, revokeOthers: revokeOtherDeviceSessions },
}))
mock.module('#/server/health/checks', () => ({ runHealthChecks }))
const emptyReport = {
  range: '30d', bucket: 'day', windowStart: now.toISOString(), windowEnd: now.toISOString(),
  totals: { clicks: 0, unique: 0, qr: 0 }, previousTotals: { clicks: 0, unique: 0, qr: 0 },
  traffic: [], totalsSeries: [], previousSeries: [], heatmap: [], heatmapDays: 30,
  links: [], destinations: [], channels: [], referrers: [], countries: [], cities: [], devices: [], browsers: [], operatingSystems: [],
}
const buildReport = mock((_scope: object, _range: string, _tz: number) => Effect.succeed(emptyReport))
const buildSummary = mock((_organizationId: string, _tz: number) => Effect.succeed({ clicksToday: 0, clicksThisWeek: 0, uniqueVisitorsWeek: 0 }))
const frameable = mock((_url: string) => Effect.succeed(false))
mock.module('#/server/redirect/frame-check', () => ({ FrameCheck: { frameable } }))
const listRecent = mock((_scope: object, _limit?: number) => Effect.succeed({ items: [] }))
mock.module('#/server/analytics/report', () => ({
  AnalyticsReports: { build: buildReport },
  AnalyticsSummaries: { build: buildSummary },
  RecentClicks: { list: listRecent },
}))
mock.module('#/server/effect/runtime', () => ({
  requestEffectContext,
  effectRuntime: { runPromise: <A, E>(effect: Effect.Effect<A, E, Bindings>) => Effect.runPromise(effect.pipe(Effect.provideService(Bindings, testBindings))) },
}))

const { handleOpenApiRequest } = await import('./openapi-handler')
const { createApiClient } = await import('#/lib/api/orpc')
const { apiFailure, isRetryable } = await import('#/lib/api/errors')

const sideEffects = [
  createMemberInvite, registerCustomDomain, removeCustomDomain, refreshCustomDomain,
  createLinkRecord, updateLinkRecord, deleteLinkRecord,
  createOrganizationForUser, signIn, signUp, signOut, runHealthChecks,
  updateMemberRole, removeMember, transferOwnership, updateOrganization, deleteOrganization,
  revokeInvite, resendInvite, createFolder, updateFolder, deleteFolder,
  moveLinks, addTagsToLinks, deleteLinks,
  createApiKeyRecord, updateApiKeyRecord, rotateApiKeyRecord, revokeApiKeyRecord, deleteWorkspaceApiKeys,
  revokeDeviceSession, revokeOtherDeviceSessions,
  acceptInviteById, declineInviteForEmail, updateProfile, storePreviewImage,
]
const spies = [
  ...sideEffects, requireSession, requireOrgMembership, getDomainInOrganization,
  getOrganizationById, listOrganizationsForUser, getLinkInDomain, listLinksForDomain,
  listDomainsForOrganization, listMembers, listPendingInvites,
  listFolders, ensureFolderInOrganization, queryOrganizationLinks, listActivity, summarizeTarget, audit,
  authenticateApiKey, loadKeyOwner, listPersonalKeys, listWorkspaceKeys, listDeviceSessions, getLinkInOrganization,
  buildReport, buildSummary, frameable, listRecent, listInvitesForEmail, domainLinkCounts, domainLinkCount,
]
beforeEach(() => {
  role = 'viewer'
  authenticated = true
  keyPrincipal = null
  for (const spy of spies) spy.mockClear()
})

const orgPath = `/organizations/${org.id}`
const domainsPath = `${orgPath}/domains`
const domainPath = `${domainsPath}/${domain.id}`
const linksPath = `${domainPath}/links`
const linkPath = `${linksPath}/${linkRow.id}`
const inviteBody = { email: 'invitee@example.com', role: 'member' }
const createBody = { slug: 'hello', destinationUrl: linkRow.destinationUrl }
const updateBody = { title: 'Updated', password: 'secret-password' }

async function request(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const result = await handleOpenApiRequest(new Request(`http://localhost/api/v1${path}`, {
    method,
    headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }))
  expect(result.matched).toBe(true)
  if (!result.response) throw new Error(`No response for ${method} ${path}`)
  return result.response
}

function expectNoSideEffects(allowed: readonly (typeof sideEffects)[number][] = []) {
  for (const spy of sideEffects) {
    expect(spy).toHaveBeenCalledTimes(allowed.includes(spy) ? 1 : 0)
  }
}

const mutations = [
  {
    name: 'create invitation', method: 'POST', path: `${orgPath}/invites`, body: inviteBody,
    status: 201, allowed: ['owner', 'admin'], effects: [createMemberInvite],
    assertWrite: () => expect(createMemberInvite).toHaveBeenCalledWith({
      organizationId: org.id, ...inviteBody, createdByUserId: 'user-1',
    }),
    response: { id: 'invite-1', organizationId: org.id, ...inviteBody },
  },
  {
    name: 'add domain', method: 'POST', path: domainsPath, body: { hostname: domain.hostname },
    status: 201, allowed: ['owner', 'admin'], effects: [registerCustomDomain],
    assertWrite: () => expect(registerCustomDomain).toHaveBeenCalledWith({ organizationId: org.id, hostname: domain.hostname }),
    response: { id: domain.id, hostname: domain.hostname },
  },
  {
    name: 'remove domain', method: 'DELETE', path: domainPath, body: undefined,
    status: 204, allowed: ['owner', 'admin'], effects: [removeCustomDomain],
    assertWrite: () => expect(removeCustomDomain).toHaveBeenCalledWith(domain.id, org.id),
    response: undefined,
  },
  {
    name: 'refresh domain', method: 'POST', path: `${domainPath}/refresh`, body: undefined,
    status: 200, allowed: ['owner', 'admin'], effects: [refreshCustomDomain],
    assertWrite: () => expect(refreshCustomDomain).toHaveBeenCalledWith(domain.id),
    response: { id: domain.id, readiness: 'active' },
  },
  {
    name: 'create link', method: 'POST', path: linksPath, body: createBody,
    status: 201, allowed: ['owner', 'admin', 'member'], effects: [createLinkRecord],
    assertWrite: () => expect(createLinkRecord).toHaveBeenCalledWith(expect.objectContaining({
      organizationId: org.id, domainId: domain.id, userId: 'user-1', ...createBody,
    })),
    response: { id: linkRow.id, ...createBody },
  },
  {
    name: 'update link', method: 'PATCH', path: linkPath, body: updateBody,
    status: 200, allowed: ['owner', 'admin', 'member'], effects: [updateLinkRecord],
    assertWrite: () => expect(updateLinkRecord).toHaveBeenCalledWith(linkRow, updateBody),
    response: { id: linkRow.id, title: updateBody.title, passwordProtected: true },
  },
  {
    name: 'delete link', method: 'DELETE', path: linkPath, body: undefined,
    status: 204, allowed: ['owner', 'admin', 'member'], effects: [deleteLinkRecord],
    assertWrite: () => expect(deleteLinkRecord).toHaveBeenCalledWith(linkRow.id),
    response: undefined,
  },
  {
    name: 'update organization', method: 'PATCH', path: orgPath, body: { name: 'Renamed' },
    status: 200, allowed: ['owner', 'admin'], effects: [updateOrganization],
    assertWrite: () => expect(updateOrganization).toHaveBeenCalledWith({ organizationId: org.id, name: 'Renamed' }),
    response: { id: org.id, name: 'Renamed' },
  },
  {
    name: 'change weekly analytics digest', method: 'PATCH', path: orgPath, body: { weeklyAnalyticsDigest: false },
    status: 200, allowed: ['owner'], effects: [updateOrganization],
    assertWrite: () => expect(updateOrganization).toHaveBeenCalledWith({ organizationId: org.id, weeklyAnalyticsDigest: false }),
    response: { id: org.id, weeklyAnalyticsDigest: false },
  },
  {
    name: 'delete organization', method: 'DELETE', path: orgPath, body: undefined,
    status: 204, allowed: ['owner'], effects: [deleteOrganization, deleteWorkspaceApiKeys],
    assertWrite: () => expect(deleteOrganization).toHaveBeenCalledWith(org.id),
    response: undefined,
  },
  {
    name: 'transfer ownership', method: 'POST', path: `${orgPath}/transfer-ownership`, body: { userId: 'user-2' },
    status: 200, allowed: ['owner'], effects: [transferOwnership],
    assertWrite: () => expect(transferOwnership).toHaveBeenCalledWith({ organizationId: org.id, actorUserId: 'user-1', targetUserId: 'user-2' }),
    response: { id: org.id },
  },
  {
    name: 'update member role', method: 'PATCH', path: `${orgPath}/members/user-2`, body: { role: 'viewer' },
    status: 200, allowed: ['owner', 'admin'], effects: [updateMemberRole],
    assertWrite: () => expect(updateMemberRole).toHaveBeenCalledWith(expect.objectContaining({
      organizationId: org.id, targetUserId: 'user-2', role: 'viewer', actorRole: role,
    })),
    response: { userId: 'user-2', role: 'viewer' },
  },
  {
    name: 'remove member', method: 'DELETE', path: `${orgPath}/members/user-2`, body: undefined,
    status: 204, allowed: ['owner', 'admin'], effects: [removeMember],
    assertWrite: () => expect(removeMember).toHaveBeenCalledWith(expect.objectContaining({
      organizationId: org.id, actorUserId: 'user-1', targetUserId: 'user-2',
    })),
    response: undefined,
  },
  {
    name: 'resend invitation', method: 'POST', path: `${orgPath}/invites/invite-1/resend`, body: undefined,
    status: 200, allowed: ['owner', 'admin'], effects: [resendInvite],
    assertWrite: () => expect(resendInvite).toHaveBeenCalledWith(org.id, 'invite-1'),
    response: { id: 'invite-1', organizationId: org.id },
  },
  {
    name: 'revoke invitation', method: 'DELETE', path: `${orgPath}/invites/invite-1`, body: undefined,
    status: 204, allowed: ['owner', 'admin'], effects: [revokeInvite],
    assertWrite: () => expect(revokeInvite).toHaveBeenCalledWith(org.id, 'invite-1'),
    response: undefined,
  },
  {
    name: 'create folder', method: 'POST', path: `${orgPath}/folders`, body: { name: 'Docs' },
    status: 201, allowed: ['owner', 'admin', 'member'], effects: [createFolder],
    assertWrite: () => expect(createFolder).toHaveBeenCalledWith({ organizationId: org.id, name: 'Docs' }),
    response: { id: 'folder-1', name: 'Docs' },
  },
  {
    name: 'update folder', method: 'PATCH', path: `${orgPath}/folders/folder-1`, body: { name: 'Renamed', parentId: null },
    status: 200, allowed: ['owner', 'admin', 'member'], effects: [updateFolder],
    assertWrite: () => expect(updateFolder).toHaveBeenCalledWith({ organizationId: org.id, folderId: 'folder-1', name: 'Renamed', parentId: null }),
    response: { id: 'folder-1', name: 'Renamed' },
  },
  {
    name: 'delete folder', method: 'DELETE', path: `${orgPath}/folders/folder-1?mode=cascade`, body: undefined,
    status: 204, allowed: ['owner', 'admin', 'member'], effects: [deleteFolder],
    assertWrite: () => expect(deleteFolder).toHaveBeenCalledWith({ organizationId: org.id, folderId: 'folder-1', mode: 'cascade' }),
    response: undefined,
  },
  {
    name: 'bulk move links', method: 'POST', path: `${orgPath}/links/move`, body: { linkIds: ['l1', 'l2'], folderId: 'folder-1' },
    status: 200, allowed: ['owner', 'admin', 'member'], effects: [moveLinks],
    assertWrite: () => expect(moveLinks).toHaveBeenCalledWith({ organizationId: org.id, linkIds: ['l1', 'l2'], folderId: 'folder-1' }),
    response: { affected: 2 },
  },
  {
    name: 'bulk add tags', method: 'POST', path: `${orgPath}/links/tags`, body: { linkIds: ['l1'], tags: ['x'] },
    status: 200, allowed: ['owner', 'admin', 'member'], effects: [addTagsToLinks],
    assertWrite: () => expect(addTagsToLinks).toHaveBeenCalledWith({ organizationId: org.id, linkIds: ['l1'], tags: ['x'] }),
    response: { affected: 2 },
  },
  {
    name: 'bulk delete links', method: 'POST', path: `${orgPath}/links/delete`, body: { linkIds: ['l1'] },
    status: 200, allowed: ['owner', 'admin', 'member'], effects: [deleteLinks],
    assertWrite: () => expect(deleteLinks).toHaveBeenCalledWith({ organizationId: org.id, linkIds: ['l1'] }),
    response: { affected: 2 },
  },
] as const

const roles = ['owner', 'admin', 'member', 'viewer', null] as const
for (const endpoint of mutations) {
  describe(endpoint.name, () => {
    for (const actor of roles) {
      const permitted = endpoint.allowed.some((allowed) => allowed === actor)
      test(`${actor ?? 'non-member'} ${permitted ? 'succeeds' : 'is forbidden without side effects'}`, async () => {
        role = actor
        const response = await request(endpoint.method, endpoint.path, endpoint.body)
        expect(response.status).toBe(permitted ? endpoint.status : 403)
        expect(requireOrgMembership).toHaveBeenCalledWith('user-1', org.id)
        if (!permitted) {
          expect(await response.json()).toMatchObject({ code: 'FORBIDDEN' })
          expectNoSideEffects()
          expect(getDomainInOrganization).not.toHaveBeenCalled()
          expect(getLinkInDomain).not.toHaveBeenCalled()
        } else {
          endpoint.assertWrite()
          expectNoSideEffects(endpoint.effects)
          if (endpoint.response) expect(await response.json()).toMatchObject(endpoint.response)
          else expect(response.status === 204 ? response.body : await response.json()).toEqual(response.status === 204 ? null : {})
        }
      })
    }
  })
}

for (const actor of ['owner', 'admin'] as const) {
  test(`${actor} cannot invite an owner (HTTP input validation)`, async () => {
    role = actor
    const response = await request('POST', `${orgPath}/invites`, { ...inviteBody, role: 'owner' })
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ code: 'BAD_REQUEST' })
    expect(requireSession).not.toHaveBeenCalled()
    expect(requireOrgMembership).not.toHaveBeenCalled()
    expectNoSideEffects()
  })
}

const reads = [
  { name: 'list organizations', path: '/organizations', expected: { items: [{ role: 'viewer', organization: { id: org.id } }] }, read: listOrganizationsForUser, args: ['user-1'] },
  { name: 'get organization', path: orgPath, expected: { id: org.id }, read: getOrganizationById, args: [org.id] },
  { name: 'list domains', path: domainsPath, expected: { items: [{ id: domain.id }] }, read: listDomainsForOrganization, args: [org.id] },
  { name: 'get domain', path: domainPath, expected: { id: domain.id }, read: getDomainInOrganization, args: [domain.id, org.id] },
  { name: 'list folders', path: `${orgPath}/folders`, expected: { items: [{ id: 'folder-1', name: 'Docs' }] }, read: listFolders, args: [org.id] },
  { name: 'search workspace links', path: `${orgPath}/links`, expected: { total: 7, items: [{ id: linkRow.id }] }, read: queryOrganizationLinks, args: [{ organizationId: org.id }] },
  { name: 'list links', path: linksPath, expected: { items: [{ id: linkRow.id }] }, read: listLinksForDomain, args: [domain.id] },
  { name: 'get link', path: linkPath, expected: { id: linkRow.id }, read: getLinkInDomain, args: [domain.id, linkRow.id] },
] as const
for (const endpoint of reads) {
  test(`viewer can ${endpoint.name}`, async () => {
    const response = await request('GET', endpoint.path)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject(endpoint.expected)
    expect(endpoint.read).toHaveBeenCalledWith(...endpoint.args)
    expect(requireSession).toHaveBeenCalledWith(expect.any(Request))
    if (endpoint.path !== '/organizations') {
      expect(requireOrgMembership).toHaveBeenCalledWith('user-1', org.id)
    }
    expectNoSideEffects()
  })

  test(`unauthenticated caller cannot ${endpoint.name}`, async () => {
    authenticated = false
    const response = await request('GET', endpoint.path)
    expect(response.status).toBe(401)
    expect(await response.json()).toMatchObject({ code: 'UNAUTHORIZED' })
    expect(requireSession).toHaveBeenCalledWith(expect.any(Request))
    expect(requireOrgMembership).not.toHaveBeenCalled()
    expect(endpoint.read).not.toHaveBeenCalled()
    expectNoSideEffects()
  })

  if (endpoint.path !== '/organizations') {
    test(`non-member cannot ${endpoint.name}`, async () => {
      role = null
      const response = await request('GET', endpoint.path)
      expect(response.status).toBe(403)
      expect(await response.json()).toMatchObject({ code: 'FORBIDDEN' })
      expect(requireOrgMembership).toHaveBeenCalledWith('user-1', org.id)
      expect(endpoint.read).not.toHaveBeenCalled()
      expectNoSideEffects()
    })
  }
}

test('any member may leave the workspace themselves', async () => {
  role = 'viewer'
  const response = await request('DELETE', `${orgPath}/members/user-1`)
  expect(response.status).toBe(204)
  expect(removeMember).toHaveBeenCalledWith(expect.objectContaining({ actorUserId: 'user-1', targetUserId: 'user-1', actorRole: 'viewer' }))
})

test('invite tokens are only returned when exposure is enabled', async () => {
  role = 'admin'
  const response = await request('POST', `${orgPath}/invites/invite-1/resend`)
  expect(await response.json()).not.toHaveProperty('token')
})

test('domain errors from member workflows map to typed HTTP errors', async () => {
  role = 'admin'
  updateMemberRole.mockImplementationOnce(() => Effect.fail({ _tag: 'MemberPermissionDenied', reason: 'You cannot assign this role' }) as never)
  let response = await request('PATCH', `${orgPath}/members/user-2`, { role: 'admin' })
  expect(response.status).toBe(403)
  expect(await response.json()).toMatchObject({ code: 'FORBIDDEN', message: 'You cannot assign this role' })
  updateMemberRole.mockImplementationOnce(() => Effect.fail({ _tag: 'MemberNotFound' }) as never)
  response = await request('PATCH', `${orgPath}/members/ghost`, { role: 'member' })
  expect(response.status).toBe(404)
  revokeInvite.mockImplementationOnce(() => Effect.fail({ _tag: 'InviteNotFound' }) as never)
  response = await request('DELETE', `${orgPath}/invites/missing`)
  expect(response.status).toBe(404)
})

test('an owner role cannot be assigned through the API', async () => {
  role = 'owner'
  const response = await request('PATCH', `${orgPath}/members/user-2`, { role: 'owner' })
  expect(response.status).toBe(400)
  expect(updateMemberRole).not.toHaveBeenCalled()
})

test('members can be listed by viewers, invites only by admins', async () => {
  role = 'viewer'
  let response = await request('GET', `${orgPath}/members`)
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({ items: [{ userId: 'user-2', role: 'member' }] })
  response = await request('GET', `${orgPath}/invites`)
  expect(response.status).toBe(403)
  expect(listPendingInvites).not.toHaveBeenCalled()
  role = 'admin'
  response = await request('GET', `${orgPath}/invites`)
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({ items: [{ id: 'invite-1' }] })
  expect(await (await request('GET', `${orgPath}/invites`)).text()).not.toContain('tokenHash')
})

test('links can only be filed into folders of their own workspace', async () => {
  role = 'member'
  ensureFolderInOrganization.mockImplementationOnce(() => Effect.fail({ _tag: 'FolderNotFound' }) as never)
  let response = await request('POST', linksPath, { ...createBody, folderId: 'foreign' })
  expect(response.status).toBe(400)
  expect(await response.json()).toMatchObject({ message: 'Folder not found' })
  expect(createLinkRecord).not.toHaveBeenCalled()

  response = await request('POST', linksPath, { ...createBody, folderId: 'folder-1' })
  expect(response.status).toBe(201)
  expect(ensureFolderInOrganization).toHaveBeenCalledWith(org.id, 'folder-1')
  expect(createLinkRecord).toHaveBeenCalledWith(expect.objectContaining({ folderId: 'folder-1' }))
})

test('moving a link to the root skips the folder lookup', async () => {
  role = 'member'
  const response = await request('PATCH', linkPath, { folderId: null })
  expect(response.status).toBe(200)
  expect(ensureFolderInOrganization).not.toHaveBeenCalled()
  expect(updateLinkRecord).toHaveBeenCalledWith(linkRow, { folderId: null })
})

test('folder workflow failures map to typed HTTP errors', async () => {
  role = 'member'
  const cases = [
    [{ _tag: 'FolderNotFound' }, 404, 'NOT_FOUND'],
    [{ _tag: 'FolderRuleViolation', message: 'Folders can only be nested 10 levels deep.' }, 400, 'BAD_REQUEST'],
    [{ _tag: 'FolderNameTaken' }, 409, 'CONFLICT'],
  ] as const
  for (const [failure, status, code] of cases) {
    updateFolder.mockImplementationOnce(() => Effect.fail(failure) as never)
    const response = await request('PATCH', `${orgPath}/folders/folder-1`, { name: 'x' })
    expect(response.status).toBe(status)
    expect(await response.json()).toMatchObject({ code })
  }
  deleteFolder.mockImplementationOnce(() => Effect.fail({ _tag: 'FolderNotFound' }) as never)
  expect((await request('DELETE', `${orgPath}/folders/missing`)).status).toBe(404)
})

test('workspace link search parses query parameters', async () => {
  role = 'viewer'
  const response = await request('GET', `${orgPath}/links?q=launch&folderId=root&tag=q4&status=expired&limit=25&offset=50`)
  expect(response.status).toBe(200)
  expect(queryOrganizationLinks).toHaveBeenCalledWith({
    organizationId: org.id, q: 'launch', folderId: 'root', tag: 'q4', status: 'expired', limit: 25, offset: 50,
  })
})

test('workspace link search rejects unknown statuses and non-numeric paging', async () => {
  role = 'viewer'
  expect((await request('GET', `${orgPath}/links?status=archived`)).status).toBe(400)
  expect((await request('GET', `${orgPath}/links?limit=lots`)).status).toBe(400)
  expect(queryOrganizationLinks).not.toHaveBeenCalled()
})

test('bulk requests are bounded and need at least one id', async () => {
  role = 'member'
  expect((await request('POST', `${orgPath}/links/delete`, { linkIds: [] })).status).toBe(400)
  expect((await request('POST', `${orgPath}/links/delete`, { linkIds: Array.from({ length: 201 }, (_, i) => `l${i}`) })).status).toBe(400)
  expect((await request('POST', `${orgPath}/links/tags`, { linkIds: ['l1'], tags: [] })).status).toBe(400)
  expect(deleteLinks).not.toHaveBeenCalled()
  expect(addTagsToLinks).not.toHaveBeenCalled()
})

test('bulk move validates the destination folder belongs to the workspace', async () => {
  role = 'member'
  ensureFolderInOrganization.mockImplementationOnce(() => Effect.fail({ _tag: 'FolderNotFound' }) as never)
  const response = await request('POST', `${orgPath}/links/move`, { linkIds: ['l1'], folderId: 'foreign' })
  expect(response.status).toBe(400)
  expect(moveLinks).not.toHaveBeenCalled()
  expect((await request('POST', `${orgPath}/links/move`, { linkIds: ['l1'], folderId: null })).status).toBe(200)
})

const auditedMutations = [
  { name: 'create invitation', method: 'POST', path: `${orgPath}/invites`, body: inviteBody, action: 'member.invited' },
  { name: 'add domain', method: 'POST', path: domainsPath, body: { hostname: domain.hostname }, action: 'domain.added' },
  { name: 'remove domain', method: 'DELETE', path: domainPath, body: undefined, action: 'domain.removed' },
  { name: 'create link', method: 'POST', path: linksPath, body: createBody, action: 'link.created' },
  { name: 'delete link', method: 'DELETE', path: linkPath, body: undefined, action: 'link.deleted' },
  { name: 'create folder', method: 'POST', path: `${orgPath}/folders`, body: { name: 'Docs' }, action: 'folder.created' },
  { name: 'update folder', method: 'PATCH', path: `${orgPath}/folders/folder-1`, body: { name: 'New' }, action: 'folder.updated' },
  { name: 'delete folder', method: 'DELETE', path: `${orgPath}/folders/folder-1`, body: undefined, action: 'folder.deleted' },
  { name: 'update member role', method: 'PATCH', path: `${orgPath}/members/user-2`, body: { role: 'viewer' }, action: 'member.role_changed' },
  { name: 'remove member', method: 'DELETE', path: `${orgPath}/members/user-2`, body: undefined, action: 'member.removed' },
  { name: 'revoke invitation', method: 'DELETE', path: `${orgPath}/invites/invite-1`, body: undefined, action: 'invite.revoked' },
  { name: 'update workspace', method: 'PATCH', path: orgPath, body: { name: 'Renamed' }, action: 'workspace.updated' },
  { name: 'transfer ownership', method: 'POST', path: `${orgPath}/transfer-ownership`, body: { userId: 'user-2' }, action: 'workspace.ownership_transferred' },
  { name: 'bulk move', method: 'POST', path: `${orgPath}/links/move`, body: { linkIds: ['l1'], folderId: null }, action: 'link.moved' },
  { name: 'bulk tag', method: 'POST', path: `${orgPath}/links/tags`, body: { linkIds: ['l1'], tags: ['x'] }, action: 'link.tagged' },
  { name: 'bulk delete', method: 'POST', path: `${orgPath}/links/delete`, body: { linkIds: ['l1'] }, action: 'link.deleted' },
] as const
for (const endpoint of auditedMutations) {
  test(`${endpoint.name} writes a ${endpoint.action} audit event for the actor`, async () => {
    role = 'owner'
    const response = await request(endpoint.method, endpoint.path, endpoint.body)
    expect(response.status).toBeLessThan(300)
    expect(audit).toHaveBeenCalledTimes(1)
    expect(audit).toHaveBeenCalledWith(cookieActor, expect.objectContaining({ organizationId: org.id, action: endpoint.action }))
  })
  test(`${endpoint.name} writes nothing when the caller is forbidden`, async () => {
    role = 'viewer'
    const response = await request(endpoint.method, endpoint.path, endpoint.body)
    expect(response.status).toBe(403)
    expect(audit).not.toHaveBeenCalled()
  })
}

test('role changes and link edits carry before/after changes', async () => {
  role = 'owner'
  await request('PATCH', `${orgPath}/members/user-2`, { role: 'viewer' })
  expect(audit).toHaveBeenLastCalledWith(cookieActor, expect.objectContaining({
    target: { type: 'member', id: 'user-2', label: 'Teammate' },
    changes: [{ label: 'Role', from: 'member', to: 'viewer' }],
  }))
  await request('PATCH', linkPath, { title: 'Updated' })
  expect(audit).toHaveBeenLastCalledWith(cookieActor, expect.objectContaining({
    action: 'link.updated',
    changes: [{ label: 'Title', from: '—', to: 'Updated' }],
  }))
})

test('a link edit that changes nothing is not audited', async () => {
  role = 'owner'
  updateLinkRecord.mockImplementationOnce((existing: typeof linkRow) => Effect.succeed(existing))
  await request('PATCH', linkPath, {})
  expect(audit).not.toHaveBeenCalled()
})

test('a failed workflow is not audited', async () => {
  role = 'owner'
  createLinkRecord.mockImplementationOnce(() => Effect.fail({ _tag: 'SlugConflict' }) as never)
  expect((await request('POST', linksPath, createBody)).status).toBe(409)
  expect(audit).not.toHaveBeenCalled()
})

test('the activity feed hides IP addresses from non-admins and forwards filters', async () => {
  role = 'member'
  let response = await request('GET', `${orgPath}/activity?category=links&limit=10&cursor=abc`)
  expect(response.status).toBe(200)
  expect(listActivity).toHaveBeenCalledWith({ organizationId: org.id, category: 'links', limit: 10, cursor: 'abc' })
  let body = (await response.json()) as { items: Record<string, unknown>[] }
  expect(body.items[0]).toMatchObject({
    action: 'link.created', phrase: 'created link', actor: { type: 'member', label: 'Ada' },
    target: { type: 'link', id: 'link-1', label: 'hello' }, changes: [{ label: 'Title', to: 'Hi' }],
  })
  expect(body.items[0]).not.toHaveProperty('ipAddress')
  role = 'admin'
  body = (await (await request('GET', `${orgPath}/activity`)).json()) as { items: Record<string, unknown>[] }
  expect(body.items[0].ipAddress).toBe('203.0.113.9')
})

test('the activity feed requires membership and a valid category', async () => {
  role = null
  expect((await request('GET', `${orgPath}/activity`)).status).toBe(403)
  role = 'viewer'
  expect((await request('GET', `${orgPath}/activity?category=billing`)).status).toBe(400)
  expect(listActivity).not.toHaveBeenCalled()
})

test('link history is scoped to the link and verifies it belongs to the domain', async () => {
  role = 'viewer'
  const response = await request('GET', `${linkPath}/history`)
  expect(response.status).toBe(200)
  expect(listActivity).toHaveBeenCalledWith({ organizationId: org.id, target: { type: 'link', id: linkRow.id }, limit: 30 })
  expect(await response.json()).toMatchObject({ summary: { total: 3, edits: 2, holds: 1, people: 1 } })
  getLinkInDomain.mockImplementationOnce(() => Effect.succeed(null as never))
  expect((await request('GET', `${linkPath}/history`)).status).toBe(404)
})

describe('workspace link history (no domain in the path)', () => {
  const workspaceLinkPath = `${orgPath}/links/${linkRow.id}`

  test('history works for links found by workspace and id', async () => {
    role = 'viewer'
    expect((await request('GET', `${workspaceLinkPath}/history`)).status).toBe(200)
    expect(listActivity).toHaveBeenCalledWith({ organizationId: org.id, target: { type: 'link', id: linkRow.id }, limit: 30 })
    expect(getLinkInOrganization).toHaveBeenCalledWith(org.id, linkRow.id)
    expect(getLinkInDomain).not.toHaveBeenCalled()
  })

  test('pages by cursor and filters by kind; totals come only with the first page', async () => {
    role = 'viewer'
    const next = await request('GET', `${workspaceLinkPath}/history?kind=hold&cursor=123:e1&limit=10`)
    expect(next.status).toBe(200)
    expect(listActivity).toHaveBeenCalledWith({
      organizationId: org.id, target: { type: 'link', id: linkRow.id }, limit: 10, cursor: '123:e1', actions: ['link.held', 'link.released'],
    })
    expect(summarizeTarget).not.toHaveBeenCalled()
    expect(((await next.json()) as { summary?: unknown }).summary).toBeUndefined()
    expect((await request('GET', `${workspaceLinkPath}/history?kind=checks`)).status).toBe(400)
  })

  test('unknown links are 404', async () => {
    role = 'viewer'
    getLinkInOrganization.mockImplementationOnce(() => Effect.succeed(null))
    expect((await request('GET', `${workspaceLinkPath}/history`)).status).toBe(404)
  })
})

const keysPath = `${orgPath}/api-keys`
const personalKeysPath = '/api-keys'

describe('workspace API keys', () => {
  for (const actor of ['owner', 'admin', 'member', 'viewer', null] as const) {
    const permitted = actor === 'owner' || actor === 'admin'
    test(`${actor ?? 'non-member'} ${permitted ? 'can' : 'cannot'} manage workspace keys`, async () => {
      role = actor
      const list = await request('GET', keysPath)
      const create = await request('POST', keysPath, { name: 'CI', scopes: ['links:read'] })
      const update = await request('PATCH', `${keysPath}/key-1`, { name: 'CI', scopes: ['links:read'] })
      const revoke = await request('DELETE', `${keysPath}/key-1`)
      expect([list.status, create.status, update.status, revoke.status]).toEqual(
        permitted ? [200, 201, 200, 204] : [403, 403, 403, 403],
      )
      expect(createApiKeyRecord).toHaveBeenCalledTimes(permitted ? 1 : 0)
      expect(revokeApiKeyRecord).toHaveBeenCalledTimes(permitted ? 1 : 0)
    })
  }

  test('a workspace key is pinned to its own workspace', async () => {
    role = 'admin'
    const created = (await (await request('POST', keysPath, { name: ' CI ', scopes: ['links:read', 'links:write'] })).json()) as Record<string, unknown>
    expect(created).toMatchObject({ secret: 'sk_secret-value', scopes: ['links:read', 'links:write'], prefix: 'sk_8f3a' })
    expect(createApiKeyRecord).toHaveBeenCalledWith({
      kind: 'workspace',
      ownerId: org.id,
      name: 'CI',
      grant: { scopes: ['links:read', 'links:write'], workspaces: [org.id] },
      createdByUserId: 'user-1',
    })
  })

  test('the secret is returned once on creation and never when listing', async () => {
    role = 'admin'
    await request('POST', keysPath, { name: 'CI', scopes: ['links:read'] })
    const listed = (await (await request('GET', keysPath)).json()) as { items: Record<string, unknown>[] }
    expect(JSON.stringify(listed)).not.toContain('secret')
    expect(listed.items[0]).toMatchObject({ id: 'key-1', lastUsedAt: null })
  })

  test('a key must be named and carry at least one known scope', async () => {
    role = 'admin'
    expect((await request('POST', keysPath, { name: 'CI', scopes: [] })).status).toBe(400)
    expect((await request('POST', keysPath, { name: '', scopes: ['links:read'] })).status).toBe(400)
    expect((await request('POST', keysPath, { name: '   ', scopes: ['links:read'] })).status).toBe(400)
    expect((await request('POST', keysPath, { name: 'CI', scopes: ['links:destroy'] })).status).toBe(400)
    expect(createApiKeyRecord).not.toHaveBeenCalled()
  })

  test('the lifecycle is audited, and an unchanged grant is not', async () => {
    role = 'admin'
    await request('POST', keysPath, { name: 'CI', scopes: ['links:read'] })
    expect(audit).toHaveBeenLastCalledWith(cookieActor, expect.objectContaining({ action: 'apikey.created' }))

    await request('PATCH', `${keysPath}/key-1`, { name: 'CI', scopes: ['links:read', 'links:write', 'domains:write'] })
    expect(audit).toHaveBeenLastCalledWith(cookieActor, expect.objectContaining({
      action: 'apikey.scopes_changed',
      changes: [{ label: 'Scopes added', from: '—', to: 'domains:write' }],
    }))

    audit.mockClear()
    await request('PATCH', `${keysPath}/key-1`, { name: 'CI', scopes: ['links:read', 'links:write'] })
    expect(audit).not.toHaveBeenCalled()

    await request('POST', `${keysPath}/key-1/rotate`)
    expect(audit).toHaveBeenCalledWith(cookieActor, expect.objectContaining({ action: 'apikey.rotated' }))

    audit.mockClear()
    await request('DELETE', `${keysPath}/key-1`)
    expect(audit).toHaveBeenLastCalledWith(cookieActor, expect.objectContaining({ action: 'apikey.revoked' }))
  })

  test('rotating returns the new secret', async () => {
    role = 'admin'
    const response = await request('POST', `${keysPath}/key-1/rotate`)
    expect(response.status).toBe(201)
    expect(await response.json()).toMatchObject({ id: 'key-2', secret: 'sk_rotated-value' })
    expect(rotateApiKeyRecord).toHaveBeenCalledWith('key-1', {
      kind: 'workspace', ownerId: org.id, createdByUserId: 'user-1',
    })
  })

  test('unknown keys are a 404', async () => {
    role = 'admin'
    rotateApiKeyRecord.mockImplementationOnce(() => Effect.fail({ _tag: 'ApiKeyNotFound' }) as never)
    expect((await request('POST', `${keysPath}/missing/rotate`)).status).toBe(404)
    revokeApiKeyRecord.mockImplementationOnce(() => Effect.fail({ _tag: 'ApiKeyNotFound' }) as never)
    expect((await request('DELETE', `${keysPath}/missing`)).status).toBe(404)
    updateApiKeyRecord.mockImplementationOnce(() => Effect.fail({ _tag: 'ApiKeyNotFound' }) as never)
    expect((await request('PATCH', `${keysPath}/missing`, { name: 'X', scopes: ['links:read'] })).status).toBe(404)
  })

  test('deleting a workspace deletes its keys', async () => {
    role = 'owner'
    deleteWorkspaceApiKeys.mockClear()
    const response = await request('DELETE', orgPath)
    expect([200, 204]).toContain(response.status)
    expect(deleteWorkspaceApiKeys).toHaveBeenCalledWith(org.id)
  })
})

describe('personal API keys', () => {
  test('you manage your own keys whatever your workspace role', async () => {
    role = null
    expect((await request('GET', personalKeysPath)).status).toBe(200)
    role = 'viewer'
    expect((await request('GET', personalKeysPath)).status).toBe(200)
    expect(listPersonalKeys).toHaveBeenCalledTimes(2)
  })

  test('a key lists the workspaces it may reach, and never its secret', async () => {
    role = 'viewer'
    const listed = (await (await request('GET', personalKeysPath)).json()) as { items: Record<string, unknown>[] }
    expect(listed.items[0]).toMatchObject({ id: 'pkey-1', workspaces: [org.id] })
    expect(JSON.stringify(listed)).not.toContain('secret')
  })

  test('a grant may only name workspaces you belong to and scopes your role allows', async () => {
    role = 'viewer'
    expect((await request('POST', personalKeysPath, { name: 'Laptop', scopes: ['links:read'], workspaces: [org.id] })).status).toBe(201)
    expect(createApiKeyRecord).toHaveBeenCalledWith({
      kind: 'user',
      ownerId: 'user-1',
      name: 'Laptop',
      grant: { scopes: ['links:read'], workspaces: [org.id] },
      createdByUserId: 'user-1',
    })

    createApiKeyRecord.mockClear()
    // Beyond the role: a viewer cannot hand out a write scope.
    expect((await request('POST', personalKeysPath, { name: 'X', scopes: ['links:write'], workspaces: [org.id] })).status).toBe(400)
    // Beyond the memberships: a workspace the person is not in.
    role = null
    expect((await request('POST', personalKeysPath, { name: 'X', scopes: ['links:read'], workspaces: [org.id] })).status).toBe(400)
    expect(createApiKeyRecord).not.toHaveBeenCalled()
  })

  test('a grant must name at least one workspace and one scope', async () => {
    role = 'owner'
    expect((await request('POST', personalKeysPath, { name: 'X', scopes: ['links:read'], workspaces: [] })).status).toBe(400)
    expect((await request('POST', personalKeysPath, { name: 'X', scopes: [], workspaces: [org.id] })).status).toBe(400)
    expect((await request('POST', personalKeysPath, { name: '  ', scopes: ['links:read'], workspaces: [org.id] })).status).toBe(400)
    expect(createApiKeyRecord).not.toHaveBeenCalled()
  })

  test('what you may grant follows your rank', async () => {
    role = 'owner'
    expect((await request('POST', personalKeysPath, { name: 'All', scopes: ['workspace:write', 'members:write', 'invites:write'], workspaces: [org.id] })).status).toBe(201)
    role = 'admin'
    expect((await request('POST', personalKeysPath, { name: 'All', scopes: ['invites:write'], workspaces: [org.id] })).status).toBe(201)
    role = 'member'
    expect((await request('POST', personalKeysPath, { name: 'All', scopes: ['invites:write'], workspaces: [org.id] })).status).toBe(400)
  })

  test('creating a personal key is logged in every workspace it can reach', async () => {
    role = 'owner'
    audit.mockClear()
    await request('POST', personalKeysPath, { name: 'CI', scopes: ['links:read'], workspaces: [org.id] })
    expect(audit).toHaveBeenCalledWith(cookieActor, expect.objectContaining({
      organizationId: org.id,
      action: 'apikey.created',
    }))
  })

  test('rotation returns the new secret; unknown keys are a 404', async () => {
    role = 'viewer'
    const rotated = await request('POST', `${personalKeysPath}/pkey-1/rotate`)
    expect(rotated.status).toBe(201)
    expect(await rotated.json()).toMatchObject({ secret: 'sk_rotated-value', workspaces: [org.id] })
    expect(rotateApiKeyRecord).toHaveBeenCalledWith('pkey-1', {
      kind: 'user', ownerId: 'user-1', createdByUserId: 'user-1',
    })
    expect((await request('DELETE', `${personalKeysPath}/pkey-1`)).status).toBe(204)
    revokeApiKeyRecord.mockImplementationOnce(() => Effect.fail({ _tag: 'ApiKeyNotFound' }) as never)
    expect((await request('DELETE', `${personalKeysPath}/missing`)).status).toBe(404)
  })
})

describe('requests authenticated with an API key', () => {
  const bearer = { authorization: 'Bearer sk_test-secret' }

  const asPersonal = (overrides: Partial<ApiKeyPrincipal> = {}) => {
    keyPrincipal = {
      id: 'pkey-1', name: 'Laptop', kind: 'user', ownerId: 'user-1',
      scopes: ['links:read', 'links:write'], workspaces: [org.id], ...overrides,
    }
  }
  const asWorkspace = (overrides: Partial<ApiKeyPrincipal> = {}) => {
    keyPrincipal = {
      id: 'wkey-1', name: 'Deploy', kind: 'workspace', ownerId: org.id,
      scopes: ['links:read', 'links:write', 'members:read', 'domains:write', 'activity:read'],
      workspaces: [org.id], ...overrides,
    }
  }

  test('a personal key acts as its owner, without a session', async () => {
    role = 'viewer'
    asPersonal()
    authenticated = false
    const response = await request('GET', `${orgPath}/links`, undefined, bearer)
    expect(response.status).toBe(200)
    expect(authenticateApiKey).toHaveBeenCalledWith('sk_test-secret')
    expect(loadKeyOwner).toHaveBeenCalledWith('user-1')
    expect(requireSession).not.toHaveBeenCalled()
  })

  test('writes through a personal key are attributed to the person', async () => {
    role = 'member'
    asPersonal()
    authenticated = false
    expect((await request('POST', linksPath, createBody, bearer)).status).toBe(201)
    expect(createLinkRecord).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-1' }))
  })

  test('writes through a workspace key have no user author', async () => {
    asWorkspace()
    authenticated = false
    expect((await request('POST', linksPath, createBody, bearer)).status).toBe(201)
    expect(createLinkRecord).toHaveBeenCalledWith(expect.objectContaining({ userId: null }))
  })

  test('a personal key cannot reach a workspace it was not granted', async () => {
    role = 'owner'
    asPersonal({ workspaces: ['org-other'] })
    authenticated = false
    expect((await request('GET', `${orgPath}/members`, undefined, bearer)).status).toBe(403)
  })

  test('a personal key cannot exceed its own scopes', async () => {
    role = 'owner'
    asPersonal({ scopes: ['links:read'] })
    authenticated = false
    expect((await request('GET', `${orgPath}/links`, undefined, bearer)).status).toBe(200)
    expect((await request('POST', linksPath, createBody, bearer)).status).toBe(403)
    expect((await request('GET', `${orgPath}/members`, undefined, bearer)).status).toBe(403)
    expect(createLinkRecord).not.toHaveBeenCalled()
  })

  test('a missing scope is refused before the owner’s role is even read', async () => {
    role = 'owner'
    asPersonal({ scopes: ['links:read'] })
    authenticated = false
    requireOrgMembership.mockClear()

    expect((await request('GET', `${orgPath}/members`, undefined, bearer)).status).toBe(403)
    // The scope gate comes first, so a key that lacks the scope never costs a membership read —
    // and its refusal cannot be confused with a rank failure.
    expect(requireOrgMembership).not.toHaveBeenCalled()
  })

  test('a personal key cannot be escalated through its own update route', async () => {
    role = 'viewer'
    expect((await request('POST', personalKeysPath, { name: 'X', scopes: ['links:read'], workspaces: [org.id] })).status).toBe(201)
    createApiKeyRecord.mockClear()

    // The owner is a viewer, so a write scope is refused on update exactly as on create.
    expect((await request('PATCH', `${personalKeysPath}/pkey-1`, { name: 'X', scopes: ['links:write'], workspaces: [org.id] })).status).toBe(400)
    // And widening the workspace list to one they are not in is refused too. The mocked
    // membership answers for any id, so "not a member" is modelled as role = null here.
    role = null
    expect((await request('PATCH', `${personalKeysPath}/pkey-1`, { name: 'X', scopes: ['links:read'], workspaces: ['org-elsewhere'] })).status).toBe(400)
    expect(updateApiKeyRecord).not.toHaveBeenCalled()
  })

  test('even a key holding every scope cannot delete or transfer the workspace', async () => {
    role = 'owner'
    authenticated = false
    for (const key of [asPersonal, asWorkspace]) {
      key({ scopes: [...API_KEY_SCOPES] })
      expect((await request('DELETE', orgPath, undefined, bearer)).status).toBe(403)
      expect((await request('POST', `${orgPath}/transfer-ownership`, { userId: 'user-2' }, bearer)).status).toBe(403)
    }
    expect(deleteOrganization).not.toHaveBeenCalled()
    expect(transferOwnership).not.toHaveBeenCalled()
  })

  test('demoting the owner weakens their personal key immediately', async () => {
    asPersonal({ scopes: ['domains:write'] })
    authenticated = false
    role = 'admin'
    expect((await request('POST', domainsPath, { hostname: 'x.example.com' }, bearer)).status).toBe(201)
    // Same key, no edit: the rank that justified the scope is gone.
    role = 'viewer'
    expect((await request('POST', domainsPath, { hostname: 'y.example.com' }, bearer)).status).toBe(403)
    expect(registerCustomDomain).toHaveBeenCalledTimes(1)
  })

  test('removing the owner kills their personal key but not the workspace key', async () => {
    authenticated = false
    role = null

    asPersonal({ scopes: ['members:read'] })
    expect((await request('GET', `${orgPath}/members`, undefined, bearer)).status).toBe(403)
    // The refusal comes from re-reading membership, not from the key's workspace list:
    // org-1 is still granted, and the lookup was actually made.
    expect(requireOrgMembership).toHaveBeenCalledWith('user-1', org.id)

    // The workspace's own key still works: it borrows nobody's membership.
    requireOrgMembership.mockClear()
    asWorkspace()
    expect((await request('GET', `${orgPath}/members`, undefined, bearer)).status).toBe(200)
    expect(requireOrgMembership).not.toHaveBeenCalled()
  })

  test('a workspace key reaches only its own workspace', async () => {
    asWorkspace({ ownerId: 'org-other', workspaces: ['org-other'] })
    authenticated = false
    expect((await request('GET', `${orgPath}/members`, undefined, bearer)).status).toBe(403)
  })

  test('an unknown key is a 401, even with a valid cookie session', async () => {
    keyPrincipal = null
    authenticated = true
    expect((await request('GET', `${orgPath}/members`, undefined, bearer)).status).toBe(401)
    expect(requireSession).not.toHaveBeenCalled()
  })

  test('neither kind of key can mint or manage keys', async () => {
    role = 'owner'
    authenticated = false
    for (const key of [asPersonal, asWorkspace]) {
      key({ scopes: ['workspace:read', 'workspace:write', 'members:write', 'invites:write', 'links:read'] })
      expect((await request('GET', personalKeysPath, undefined, bearer)).status).toBe(403)
      expect((await request('POST', personalKeysPath, { name: 'X', scopes: ['links:read'], workspaces: [org.id] }, bearer)).status).toBe(403)
      expect((await request('GET', keysPath, undefined, bearer)).status).toBe(403)
      expect((await request('POST', keysPath, { name: 'X', scopes: ['links:read'] }, bearer)).status).toBe(403)
    }
    expect(createApiKeyRecord).not.toHaveBeenCalled()
  })

  test('a key cannot delete or transfer the workspace, even for its owner', async () => {
    role = 'owner'
    authenticated = false
    for (const key of [asPersonal, asWorkspace]) {
      key()
      expect((await request('DELETE', orgPath, undefined, bearer)).status).toBe(403)
      expect((await request('POST', `${orgPath}/transfer-ownership`, { userId: 'user-2' }, bearer)).status).toBe(403)
    }
    expect(deleteOrganization).not.toHaveBeenCalled()
    expect(transferOwnership).not.toHaveBeenCalled()
  })

  test('personal endpoints stay closed to keys', async () => {
    role = 'owner'
    asPersonal()
    authenticated = false
    expect((await request('GET', '/me/invites', undefined, bearer)).status).toBe(401)
    expect((await request('PATCH', '/me', { name: 'X' }, bearer)).status).toBe(401)
    expect((await request('POST', '/me/sessions/revoke-others', undefined, bearer)).status).toBe(401)
  })

  test('non-OpenLink bearer tokens fall through to the cookie session', async () => {
    role = 'viewer'
    const response = await request('GET', `${orgPath}/members`, undefined, { authorization: 'Bearer something-else' })
    expect(response.status).toBe(200)
    expect(authenticateApiKey).not.toHaveBeenCalled()
    expect(requireSession).toHaveBeenCalled()
  })
})

/**
 * The one route a key calls about itself. A key-only client has no cookie, so this is its whole
 * picture: what the key is, what it may do, and where.
 */
describe('the calling key (GET /api-keys/current)', () => {
  const currentPath = '/api-keys/current'
  const bearer = { authorization: 'Bearer sk_test-secret' }

  const asPersonal = (overrides: Partial<ApiKeyPrincipal> = {}) => {
    keyPrincipal = {
      id: 'pkey-1', name: 'Laptop', kind: 'user', ownerId: 'user-1',
      scopes: ['links:read', 'links:write'], workspaces: [org.id], ...overrides,
    }
  }
  const asWorkspace = (overrides: Partial<ApiKeyPrincipal> = {}) => {
    keyPrincipal = {
      id: 'wkey-1', name: 'Deploy', kind: 'workspace', ownerId: org.id,
      scopes: ['links:read', 'links:write'], workspaces: [org.id], ...overrides,
    }
  }

  type CurrentKeyBody = {
    id: string
    name: string
    kind: string
    scopes: string[]
    workspaces: { id: string; name: string; slug: string; role: string; canCreateLinks: boolean }[]
  }

  test('a personal key reports its kind, scopes and the role it holds now', async () => {
    role = 'member'
    asPersonal()
    authenticated = false
    const body = (await (await request('GET', currentPath, undefined, bearer)).json()) as CurrentKeyBody
    expect(body).toEqual({
      id: 'pkey-1',
      name: 'Laptop',
      kind: 'user',
      scopes: ['links:read', 'links:write'],
      workspaces: [{ id: org.id, name: org.name, slug: org.slug, role: 'member', canCreateLinks: true }],
    })
    // Key-only: the cookie path is never consulted.
    expect(requireSession).not.toHaveBeenCalled()
  })

  test('a personal key narrows with its owner’s live role', async () => {
    role = 'viewer'
    asPersonal()
    authenticated = false
    const body = (await (await request('GET', currentPath, undefined, bearer)).json()) as CurrentKeyBody
    expect(body.workspaces[0]).toMatchObject({ role: 'viewer', canCreateLinks: false })
  })

  test('a key without the links:write scope cannot create links, whatever the role', async () => {
    role = 'owner'
    asPersonal({ scopes: ['links:read'] })
    authenticated = false
    const body = (await (await request('GET', currentPath, undefined, bearer)).json()) as CurrentKeyBody
    expect(body.scopes).toEqual(['links:read'])
    expect(body.workspaces[0]?.canCreateLinks).toBe(false)
  })

  test('a workspace key acts as its workspace, and as nothing else', async () => {
    role = 'viewer'
    asWorkspace({ workspaces: [org.id, 'org-elsewhere'] })
    authenticated = false
    const body = (await (await request('GET', currentPath, undefined, bearer)).json()) as CurrentKeyBody
    expect(body.kind).toBe('workspace')
    // Admin-equivalent inside its own workspace, and never the owner.
    expect(body.workspaces).toEqual([
      { id: org.id, name: org.name, slug: org.slug, role: 'admin', canCreateLinks: true },
    ])
  })

  test('a repeated workspace in the stored grant lists once', async () => {
    role = 'member'
    asPersonal({ workspaces: [org.id, org.id] })
    authenticated = false
    const body = (await (await request('GET', currentPath, undefined, bearer)).json()) as CurrentKeyBody
    expect(body.workspaces).toHaveLength(1)
    expect(listMembershipsForUserIn).toHaveBeenCalledWith('user-1', [org.id])
  })

  test('a workspace the owner has left drops out instead of lingering', async () => {
    role = null
    asPersonal({ workspaces: [org.id] })
    authenticated = false
    const body = (await (await request('GET', currentPath, undefined, bearer)).json()) as CurrentKeyBody
    expect(body.workspaces).toEqual([])
  })

  test('a cookie session has no key to report', async () => {
    keyPrincipal = null
    authenticated = true
    expect((await request('GET', currentPath)).status).toBe(401)
  })
})

// The real browser client against the real router: proves the two sides agree on the wire format.
describe('frontend API client against the real server', () => {
  const client = createApiClient({
    origin: () => 'http://localhost',
    fetch: async (url, init) => {
      const result = await handleOpenApiRequest(new Request(url, init))
      if (!result.response) throw new Error(`unmatched ${url}`)
      return result.response
    },
  })
  const failure = async (promise: Promise<unknown>) => {
    const error = await promise.then(() => null, (e) => e)
    return { ...apiFailure(error), isRetryable: isRetryable(error) }
  }

  test('parses successful, validated responses', async () => {
    role = 'viewer'
    const orgs = await client.organizations.listOrganizations()
    expect(orgs.items[0]).toMatchObject({ role: 'viewer', organization: { id: org.id } })
    const links = await client.links.listOrganizationLinks({ params: { organizationId: org.id }, query: { q: 'x', limit: '10' } })
    expect(links.total).toBe(7)
  })

  test('sends bodies and path params the server accepts', async () => {
    role = 'member'
    const folder = await client.folders.createFolder({ params: { organizationId: org.id }, body: { name: 'Docs', parentId: null } })
    expect(folder.name).toBe('Docs')
    const created = await client.links.createLink({
      params: { organizationId: org.id, domainId: domain.id },
      body: { slug: 'hello', destinationUrl: 'https://example.com/' },
    })
    expect(created.id).toBe(linkRow.id)
    await client.links.deleteLink({ params: { organizationId: org.id, domainId: domain.id, linkId: linkRow.id } })
    expect(deleteLinkRecord).toHaveBeenCalledWith(linkRow.id)
  })

  test('maps HTTP errors to codes, statuses and server messages', async () => {
    authenticated = false
    expect(await failure(client.organizations.listOrganizations())).toMatchObject({ code: 'UNAUTHORIZED', status: 401 })
    authenticated = true
    role = null
    expect(await failure(client.organizations.getOrganization({ params: { organizationId: org.id } }))).toMatchObject({
      code: 'FORBIDDEN', status: 403, message: 'Not a member of this organization',
    })
    role = 'owner'
    createLinkRecord.mockImplementationOnce(() => Effect.fail({ _tag: 'SlugConflict' }) as never)
    expect(await failure(client.links.createLink({
      params: { organizationId: org.id, domainId: domain.id },
      body: { slug: 'hello', destinationUrl: 'https://example.com/' },
    }))).toMatchObject({ code: 'CONFLICT', status: 409, message: 'Slug already exists on this domain', isRetryable: false })
  })

  test('input the contract rejects never reaches the network call as a success', async () => {
    role = 'owner'
    const error = await failure(client.organizations.createOrganizationInvite({
      params: { organizationId: org.id },
      body: { email: 'a@example.com', role: 'owner' as never },
    }))
    expect(error.status).toBe(400)
  })
})

describe('your invites', () => {
  test('lists invites sent to your signed-in email, with workspace and sender', async () => {
    role = null
    const response = await request('GET', '/me/invites')
    expect(response.status).toBe(200)
    expect(listInvitesForEmail).toHaveBeenCalledWith('user@example.com')
    expect(await response.json()).toEqual({
      items: [{
        id: 'invite-9', role: 'admin', invitedAt: now.toISOString(), expiresAt: now.toISOString(),
        organization: { id: 'org-other', name: 'Other Co', slug: 'other' },
        invitedBy: { name: 'Grace', imageUrl: 'https://example.com/grace.png' },
      }],
    })
  })

  test('one invite: pending with its details, accepted as a bare status, anything else 404', async () => {
    role = null
    const pending = await request('GET', '/me/invites/invite-9')
    expect(pending.status).toBe(200)
    expect(findInviteForEmail).toHaveBeenCalledWith({ inviteId: 'invite-9', email: 'user@example.com' })
    expect(await pending.json()).toMatchObject({ status: 'pending', invite: { id: 'invite-9', organization: { name: 'Other Co' } } })

    findInviteForEmail.mockImplementationOnce(() => Effect.succeed({ status: 'accepted' as const }))
    const accepted = await request('GET', '/me/invites/invite-9')
    expect(await accepted.json()).toEqual({ status: 'accepted' })

    findInviteForEmail.mockImplementationOnce(() => Effect.succeed(null))
    const missing = await request('GET', '/me/invites/invite-x')
    expect(missing.status).toBe(404)
    expect(await missing.text()).not.toContain('invite-x')
  })

  test('accepting joins the workspace by invite id and records it there', async () => {
    role = null
    const response = await request('POST', '/me/invites/invite-9/accept')
    expect(response.status).toBe(200)
    expect(acceptInviteById).toHaveBeenCalledWith({ inviteId: 'invite-9', userId: 'user-1', userEmail: 'user@example.com' })
    expect(sendInviteAcceptedEmail).toHaveBeenCalledWith({ inviteId: 'invite-9', memberUserId: 'user-1', ip: null })
    expect(audit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ organizationId: 'org-other', action: 'member.joined' }))
  })

  test("someone else's, expired or missing invites all answer 404", async () => {
    for (const tag of ['InviteEmailMismatch', 'InvalidInvite']) {
      acceptInviteById.mockImplementationOnce(() => Effect.fail({ _tag: tag }) as never)
      expect((await request('POST', '/me/invites/invite-x/accept')).status).toBe(404)
    }
    declineInviteForEmail.mockImplementationOnce(() => Effect.fail({ _tag: 'InvalidInvite' }) as never)
    expect((await request('DELETE', '/me/invites/invite-x')).status).toBe(404)
    expect(audit).not.toHaveBeenCalled()
  })

  test('declining removes the invite and tells the workspace', async () => {
    expect((await request('DELETE', '/me/invites/invite-9')).status).toBe(204)
    expect(declineInviteForEmail).toHaveBeenCalledWith({ inviteId: 'invite-9', userEmail: 'user@example.com' })
    expect(audit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ organizationId: 'org-other', action: 'invite.declined' }))
  })

  test('signed-out callers and API keys get nothing', async () => {
    authenticated = false
    for (const [method, path] of [['GET', '/me/invites'], ['GET', '/me/invites/i'], ['POST', '/me/invites/i/accept'], ['DELETE', '/me/invites/i']] as const) {
      expect((await request(method, path)).status).toBe(401)
    }
    keyPrincipal = { id: 'key-1', kind: 'workspace', ownerId: org.id, scopes: ['links:read'], workspaces: [org.id], name: 'CI' }
    expect((await request('GET', '/me/invites', undefined, { authorization: 'Bearer sk_x' })).status).toBe(401)
    expect(listInvitesForEmail).not.toHaveBeenCalled()
    expect(acceptInviteById).not.toHaveBeenCalled()
  })
})

describe('links with a share-card image in the same request', () => {
  const sendForm = (method: string, path: string, fields: Record<string, string | Blob>, origin = 'http://localhost') => {
    const form = new FormData()
    for (const [key, value] of Object.entries(fields)) form.append(key, value)
    return handleOpenApiRequest(new Request(`http://localhost/api/v1${path}`, { method, body: form, headers: { origin } })).then((result) => result.response!)
  }
  const card = () => new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' })

  test('creating stores the image and saves it as the card, with form fields typed by the contract', async () => {
    role = 'member'
    const response = await sendForm('POST', `${orgPath}/links`, {
      destinationUrl: 'https://example.com', slug: 'launch', maxClicks: '5', cloaked: 'false',
      'tags[0]': 'spring', 'socialPreview[title]': 'Launch', previewImage: card(),
    })
    expect(response.status).toBe(201)
    expect(storePreviewImage).toHaveBeenCalledWith(org.id, expect.any(Blob))
    expect(createLinkRecord).toHaveBeenCalledWith(expect.objectContaining({
      slug: 'launch', maxClicks: 5, cloaked: false, tags: ['spring'],
      socialPreview: { title: 'Launch', imageUrl: '/api/media/previews/org-1/card.png' },
    }))
  })

  test('updating with a file replaces the image in the same PATCH', async () => {
    role = 'member'
    const response = await sendForm('PATCH', `${orgPath}/links/${linkRow.id}`, { title: 'New title', previewImage: card() })
    expect(response.status).toBe(200)
    expect(updateLinkRecord).toHaveBeenCalledWith(linkRow, expect.objectContaining({
      title: 'New title', socialPreview: { imageUrl: '/api/media/previews/org-1/card.png' },
    }))
  })

  test('JSON bodies keep strict types: a number sent as text is refused', async () => {
    role = 'member'
    const response = await request('POST', `${orgPath}/links`, { destinationUrl: 'https://example.com', maxClicks: '5' })
    expect(response.status).toBe(400)
    expect(createLinkRecord).not.toHaveBeenCalled()
  })

  test('viewers cannot store images, and a form from another site is blocked', async () => {
    role = 'viewer'
    expect((await sendForm('POST', `${orgPath}/links`, { destinationUrl: 'https://example.com', previewImage: card() })).status).toBe(403)
    role = 'member'
    expect((await sendForm('POST', `${orgPath}/links`, { destinationUrl: 'https://example.com', previewImage: card() }, 'https://evil.example')).status).toBe(403)
    expect(storePreviewImage).not.toHaveBeenCalled()
  })
})

describe('your profile (PATCH /me)', () => {
  const profileForm = (origin = 'http://localhost') => {
    const form = new FormData()
    form.append('name', 'Ada Lovelace')
    form.append('image', new Blob([new Uint8Array([0x52, 0x49, 0x46, 0x46])], { type: 'image/webp' }), 'p.webp')
    return { method: 'PATCH', body: form, headers: { origin } }
  }
  const send = (init: { method: string; body?: FormData; headers?: Record<string, string> }) =>
    handleOpenApiRequest(new Request('http://localhost/api/v1/me', init)).then((result) => result.response!)

  test('name and picture arrive together in one multipart request', async () => {
    const response = await send(profileForm())
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ name: 'User', imageUrl: '/api/media/avatars/user-1/new.webp' })
    expect(updateProfile).toHaveBeenCalledWith('user-1', { name: 'Ada Lovelace', image: expect.any(Blob) })
  })

  test('null removes the picture over JSON', async () => {
    updateProfile.mockImplementationOnce(() => Effect.succeed({ name: 'User', imageUrl: null }))
    const response = await request('PATCH', '/me', { image: null })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ name: 'User' })
    expect(updateProfile).toHaveBeenCalledWith('user-1', { image: null })
  })

  test('a refused name or image is a 400', async () => {
    updateProfile.mockImplementationOnce(() => Effect.fail({ _tag: 'ProfileFieldRejected', message: 'Enter your name.' }) as never)
    const response = await request('PATCH', '/me', { name: ' ' })
    expect(response.status).toBe(400)
    expect(((await response.json()) as { message: string }).message).toBe('Enter your name.')
  })

  test('a form posted from another site is blocked before anything runs', async () => {
    expect((await send(profileForm('https://evil.example'))).status).toBe(403)
    expect(updateProfile).not.toHaveBeenCalled()
  })

  test('signed-out callers and API keys cannot change a profile', async () => {
    authenticated = false
    expect((await request('PATCH', '/me', { name: 'X' })).status).toBe(401)
    keyPrincipal = { id: 'key-1', kind: 'workspace', ownerId: org.id, scopes: ['links:read'], workspaces: [org.id], name: 'CI' }
    expect((await request('PATCH', '/me', { name: 'X' }, { authorization: 'Bearer sk_x' })).status).toBe(401)
    expect(updateProfile).not.toHaveBeenCalled()
  })
})

describe('device sessions', () => {
  test('lists your sessions, marks this one, and never includes tokens', async () => {
    const response = await request('GET', '/me/sessions')
    expect(response.status).toBe(200)
    const body = (await response.json()) as { items: Record<string, unknown>[] }
    expect(listDeviceSessions).toHaveBeenCalledWith('user-1')
    expect(body.items.map((i) => [i.id, i.current])).toEqual([['sess-current', true], ['sess-laptop', false]])
    expect(body.items[0]).toMatchObject({ city: 'Dhaka', latitude: 23.8, signInMethod: 'github' })
    expect(body.items[1]).not.toHaveProperty('city')
    expect(JSON.stringify(body)).not.toContain('token')
  })

  test('revokes another session for the signed-in person only', async () => {
    expect((await request('DELETE', '/me/sessions/sess-laptop')).status).toBe(204)
    expect(revokeDeviceSession).toHaveBeenCalledWith({ userId: 'user-1', sessionId: 'sess-laptop', currentSessionId: 'sess-current' })
  })

  test('maps service failures to clear HTTP errors', async () => {
    revokeDeviceSession.mockImplementationOnce(() => Effect.fail({ _tag: 'DeviceSessionNotFound' }) as never)
    expect((await request('DELETE', '/me/sessions/gone')).status).toBe(404)
    revokeDeviceSession.mockImplementationOnce(() => Effect.fail({ _tag: 'CannotRevokeCurrentSession' }) as never)
    const current = await request('DELETE', '/me/sessions/sess-current')
    expect(current.status).toBe(400)
    expect(await current.json()).toMatchObject({ message: 'Use Log out to sign out this device' })
  })

  test('signs out every other device and reports how many', async () => {
    const response = await request('POST', '/me/sessions/revoke-others')
    expect(await response.json()).toEqual({ revoked: 2 })
    expect(revokeOtherDeviceSessions).toHaveBeenCalledWith({ userId: 'user-1', currentSessionId: 'sess-current' })
  })

  test('signed-out callers and API keys cannot see or end sessions', async () => {
    authenticated = false
    for (const [method, path] of [['GET', '/me/sessions'], ['DELETE', '/me/sessions/x'], ['POST', '/me/sessions/revoke-others']] as const) {
      expect((await request(method, path)).status).toBe(401)
    }
    keyPrincipal = { id: 'key-1', kind: 'workspace', ownerId: org.id, scopes: ['links:read'], workspaces: [org.id], name: 'CI' }
    expect((await request('POST', '/me/sessions/revoke-others', undefined, { authorization: 'Bearer sk_x' })).status).toBe(401)
    expect(revokeOtherDeviceSessions).not.toHaveBeenCalled()
    expect(listDeviceSessions).not.toHaveBeenCalled()
  })
})

// Bun tolerates a body on 204; Workers do not. Every no-content response must be truly empty.
describe('no-content responses', () => {
  const deletes = [
    ['DELETE', linkPath], ['DELETE', domainPath], ['DELETE', `${orgPath}/folders/folder-1`],
    ['DELETE', `${orgPath}/members/user-2`], ['DELETE', `${orgPath}/invites/invite-1`],
    ['DELETE', `${orgPath}/api-keys/key-1`], ['DELETE', orgPath], ['DELETE', '/me/sessions/sess-laptop'],
  ] as const
  for (const [method, path] of deletes) {
    test(`${method} ${path} returns 204 with no body`, async () => {
      role = 'owner'
      const response = await request(method, path)
      expect(response.status).toBe(204)
      expect(response.body).toBeNull()
      // Rebuilding with the strict Fetch rules must not throw, as it does in Workers.
      expect(() => new Response(response.body, { status: response.status })).not.toThrow()
    })
  }
})

describe('workspace links (app host by default)', () => {
  const create = (body: Record<string, unknown>) => request('POST', `${orgPath}/links`, body)

  test('a link without a domain goes on the app host', async () => {
    role = 'member'
    const response = await create({ slug: 'launch', destinationUrl: 'https://example.com/' })
    expect(response.status).toBe(201)
    expect(createLinkRecord).toHaveBeenCalledWith(expect.objectContaining({ organizationId: org.id, domainId: null, slug: 'launch' }))
    expect(getDomainInOrganization).not.toHaveBeenCalled()
  })

  test('a custom domain must belong to the workspace', async () => {
    role = 'member'
    expect((await create({ slug: 'x', destinationUrl: 'https://example.com/', domainId: domain.id })).status).toBe(201)
    expect(getDomainInOrganization).toHaveBeenCalledWith(domain.id, org.id)
    expect(createLinkRecord).toHaveBeenLastCalledWith(expect.objectContaining({ domainId: domain.id }))
    getDomainInOrganization.mockImplementationOnce(() => Effect.succeed(null as never))
    expect((await create({ slug: 'y', destinationUrl: 'https://example.com/', domainId: 'foreign' })).status).toBe(404)
  })

  test('app-host slugs cannot shadow app pages; custom domains can use them', async () => {
    role = 'member'
    for (const slug of ['login', 'Settings', 'w', 'api', 'onboarding']) {
      const response = await create({ slug, destinationUrl: 'https://example.com/' })
      expect(response.status).toBe(400)
      expect(await response.json()).toMatchObject({ message: expect.stringContaining('reserved') })
    }
    expect(createLinkRecord).not.toHaveBeenCalled()
    expect((await create({ slug: 'login', destinationUrl: 'https://example.com/', domainId: domain.id })).status).toBe(201)
  })

  test('a taken back-half is a conflict', async () => {
    role = 'member'
    createLinkRecord.mockImplementationOnce(() => Effect.fail({ _tag: 'SlugConflict' }) as never)
    const response = await create({ slug: 'taken', destinationUrl: 'https://example.com/' })
    expect(response.status).toBe(409)
  })

  test('viewers cannot create, and get/update are scoped to the workspace', async () => {
    role = 'viewer'
    expect((await create({ slug: 'v', destinationUrl: 'https://example.com/' })).status).toBe(403)
    expect((await request('GET', `${orgPath}/links/${linkRow.id}`)).status).toBe(200)
    expect(getLinkInOrganization).toHaveBeenCalledWith(org.id, linkRow.id)
    expect((await request('PATCH', `${orgPath}/links/${linkRow.id}`, { title: 'x' })).status).toBe(403)
    role = 'member'
    expect((await request('PATCH', `${orgPath}/links/${linkRow.id}`, { title: 'New' })).status).toBe(200)
    getLinkInOrganization.mockImplementationOnce(() => Effect.succeed(null))
    expect((await request('GET', `${orgPath}/links/other`)).status).toBe(404)
  })
})

// catchTags matches structural tags; do not load real service modules just for error constructors.
const typedFailures = [
  {
    name: 'organization conflict', workflow: createOrganizationForUser,
    path: '/organizations', body: { name: org.name, slug: org.slug },
    tag: 'OrganizationConflict', status: 409, code: 'CONFLICT', message: 'Unable to create organization',
  },
  {
    name: 'organization backend failure', workflow: createOrganizationForUser,
    path: '/organizations', body: { name: org.name, slug: org.slug },
    tag: 'BackendError', status: 409, code: 'CONFLICT', message: 'Unable to create organization',
  },
  {
    name: 'domain backend failure', workflow: registerCustomDomain,
    path: domainsPath, body: { hostname: domain.hostname },
    tag: 'BackendError', status: 400, code: 'BAD_REQUEST', message: 'Unable to register domain',
  },
  {
    name: 'domain already connected', workflow: registerCustomDomain,
    path: domainsPath, body: { hostname: domain.hostname },
    tag: 'DomainTaken', status: 409, code: 'CONFLICT', message: 'That domain is already connected to a workspace',
  },
  {
    name: 'slug conflict', workflow: createLinkRecord,
    path: linksPath, body: createBody,
    tag: 'SlugConflict', status: 409, code: 'CONFLICT', message: 'Slug already exists on this domain',
  },
  {
    name: 'link backend failure', workflow: createLinkRecord,
    path: linksPath, body: createBody,
    tag: 'BackendError', status: 400, code: 'BAD_REQUEST', message: 'Unable to create link',
  },
] as const

for (const failure of typedFailures) {
  test(`${failure.name} maps to HTTP ${failure.status}`, async () => {
    role = 'owner'
    failure.workflow.mockImplementationOnce(() => Effect.fail({ _tag: failure.tag }))
    const response = await request('POST', failure.path, failure.body)
    expect(response.status).toBe(failure.status)
    expect(await response.json()).toMatchObject({ code: failure.code, message: failure.message })
    expectNoSideEffects([failure.workflow])
  })
}

describe('analytics', () => {
  test('every member can read workspace and link analytics, in their time zone', async () => {
    role = 'viewer'
    expect((await request('GET', `${orgPath}/analytics?range=7d&tzOffset=360`)).status).toBe(200)
    expect(buildReport).toHaveBeenLastCalledWith({ organizationId: org.id }, '7d', 360)
    expect((await request('GET', `${orgPath}/analytics?linkId=${linkRow.id}`)).status).toBe(200)
    expect(buildReport).toHaveBeenLastCalledWith({ organizationId: org.id, linkId: linkRow.id }, '30d', 0)
    expect((await request('GET', `${orgPath}/analytics/summary?tzOffset=-300`)).status).toBe(200)
    expect(buildSummary).toHaveBeenLastCalledWith(org.id, -300)
    expect((await request('GET', `${orgPath}/analytics/recent?linkId=${linkRow.id}&limit=5`)).status).toBe(200)
    expect(listRecent).toHaveBeenLastCalledWith({ organizationId: org.id, linkId: linkRow.id }, 5)
    expect((await request('GET', `${orgPath}/analytics/recent?limit=500`)).status).toBe(400)
  })

  test('non-members, foreign links and bad ranges are refused', async () => {
    role = null
    expect((await request('GET', `${orgPath}/analytics`)).status).toBe(403)
    role = 'viewer'
    getLinkInOrganization.mockImplementationOnce(() => Effect.succeed(null))
    expect((await request('GET', `${orgPath}/analytics?linkId=elsewhere`)).status).toBe(404)
    expect((await request('GET', `${orgPath}/analytics?range=1y`)).status).toBe(400)
    expect((await request('GET', `${orgPath}/analytics?tzOffset=9999`)).status).toBe(400)
    expect(buildReport).not.toHaveBeenCalled()
  })
})

describe('removing a domain with links', () => {
  test('lists and gets domains with their link counts', async () => {
    role = 'viewer'
    domainLinkCounts.mockImplementationOnce(() => Effect.succeed(new Map([[domain.id, 7]])))
    const list = (await (await request('GET', domainsPath)).json()) as { items: { id: string; linkCount: number }[] }
    expect(list.items.find((d) => d.id === domain.id)?.linkCount).toBe(7)
  })

  test('its links are deleted with it, and the log records how many', async () => {
    role = 'admin'
    domainLinkCount.mockImplementationOnce(() => Effect.succeed(4))
    expect((await request('DELETE', domainPath)).status).toBe(204)
    expect(removeCustomDomain).toHaveBeenCalledWith(domain.id, org.id)
    expect(audit).toHaveBeenCalledWith(cookieActor, expect.objectContaining({
      action: 'domain.removed', changes: [{ label: 'Links deleted', from: '4', to: '0' }],
    }))
  })

  test('a domain with no links logs no change', async () => {
    role = 'admin'
    expect((await request('DELETE', domainPath)).status).toBe(204)
    expect(audit).toHaveBeenCalledWith(cookieActor, expect.not.objectContaining({ changes: expect.anything() }))
  })
})

describe('frame check', () => {
  test('link editors can ask whether a destination can be framed; viewers cannot', async () => {
    role = 'viewer'
    expect((await request('POST', `${orgPath}/links/frame-check`, { url: 'https://github.com/' })).status).toBe(403)
    expect(frameable).not.toHaveBeenCalled()
    role = 'member'
    const response = await request('POST', `${orgPath}/links/frame-check`, { url: 'https://github.com/' })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ frameable: false })
    expect((await request('POST', `${orgPath}/links/frame-check`, { url: 'file:///etc/passwd' })).status).toBe(400)
  })
})
