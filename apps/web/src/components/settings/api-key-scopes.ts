import type { MultiSelectorSection } from '@astryxdesign/core/MultiSelector'
import type { ApiKeyScope } from '@openlink/contracts'

/**
 * A key carries an explicit list of scopes, so every screen that shows or edits
 * one needs the same words for them. This module is that vocabulary: the pickers
 * read their groups from here and the tables read their summaries.
 */

/**
 * The fields both key kinds share: enough for a scope picker, a row menu or a
 * summary to work on a personal key or a workspace key alike.
 */
export type ScopedApiKey = { id: string; name: string; scopes: ApiKeyScope[] }

/** What each scope allows, in the words the UI shows. Never render the enum itself. */
export const API_KEY_SCOPE_LABELS: Record<ApiKeyScope, { group: string; label: string }> = {
  'workspace:read': { group: 'Workspace', label: 'Workspace: read' },
  'workspace:write': { group: 'Workspace', label: 'Workspace: write' },
  'members:read': { group: 'Members', label: 'Members: read' },
  'members:write': { group: 'Members', label: 'Members: write' },
  'invites:read': { group: 'Members', label: 'Invites: read' },
  'invites:write': { group: 'Members', label: 'Invites: write' },
  'domains:read': { group: 'Domains', label: 'Domains: read' },
  'domains:write': { group: 'Domains', label: 'Domains: write' },
  'links:read': { group: 'Links', label: 'Links: read' },
  'links:write': { group: 'Links', label: 'Links: write' },
  'folders:read': { group: 'Folders', label: 'Folders: read' },
  'folders:write': { group: 'Folders', label: 'Folders: write' },
  'analytics:read': { group: 'Analytics', label: 'Analytics: read' },
  'activity:read': { group: 'Activity', label: 'Activity: read' },
}

/** Groups in the order the pickers list them; invites belong to the people they bring in. */
const SCOPES_BY_GROUP: readonly { group: string; scopes: readonly ApiKeyScope[] }[] = [
  { group: 'Workspace', scopes: ['workspace:read', 'workspace:write'] },
  { group: 'Members', scopes: ['members:read', 'members:write', 'invites:read', 'invites:write'] },
  { group: 'Domains', scopes: ['domains:read', 'domains:write'] },
  { group: 'Links', scopes: ['links:read', 'links:write'] },
  { group: 'Folders', scopes: ['folders:read', 'folders:write'] },
  { group: 'Analytics', scopes: ['analytics:read'] },
  { group: 'Activity', scopes: ['activity:read'] },
]

/** Every scope, in display order. */
export const API_KEY_SCOPES_IN_ORDER: readonly ApiKeyScope[] = SCOPES_BY_GROUP.flatMap(
  (section) => section.scopes,
)

/** The grouped option list shared by every scope picker. */
export const API_KEY_SCOPE_OPTIONS: MultiSelectorSection[] = SCOPES_BY_GROUP.map((section) => ({
  type: 'section',
  title: section.group,
  options: section.scopes.map((scope) => ({
    value: scope,
    label: API_KEY_SCOPE_LABELS[scope].label,
  })),
}))

/** The area a scope belongs to, e.g. "Links" for both link scopes. */
function scopeGroup(scope: ApiKeyScope): string {
  return API_KEY_SCOPE_LABELS[scope].group
}

/** Sorts scopes the way the pickers list them, so requests and summaries stay stable. */
export function sortScopes(scopes: readonly ApiKeyScope[]): ApiKeyScope[] {
  const chosen = new Set(scopes)
  return API_KEY_SCOPES_IN_ORDER.filter((scope) => chosen.has(scope))
}

/** The areas a key can reach, in display order — what a table row can show on one line. */
export function scopeGroupSummary(scopes: readonly ApiKeyScope[]): string {
  const chosen = new Set(scopes.map(scopeGroup))
  return SCOPES_BY_GROUP.filter((section) => chosen.has(section.group))
    .map((section) => section.group)
    .join(', ')
}

/** How many scopes a key carries, for the count a table row shows. */
export function scopeCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'scope' : 'scopes'}`
}

/** True when two grants are the same, so a dialog can leave a key untouched. */
export function sameScopes(left: readonly ApiKeyScope[], right: readonly ApiKeyScope[]): boolean {
  if (left.length !== right.length) return false
  const chosen = new Set(left)
  return right.every((scope) => chosen.has(scope))
}

/** True when two workspace lists are the same, so a dialog can leave a key untouched. */
export function sameIds(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false
  const chosen = new Set(left)
  return right.every((id) => chosen.has(id))
}
