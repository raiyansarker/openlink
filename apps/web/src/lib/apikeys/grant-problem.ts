import type { ApiKeyGrantKind } from '@openlink/contracts'
import { canManageApiKeys, type WorkspaceRole } from '#/lib/perms/permissions'

/** A workspace as this page needs it: enough to offer it and to judge the reader's role in it. */
export type GrantWorkspace = {
  id: string
  name: string
  slug: string
  role: WorkspaceRole
}

/**
 * What the person accepting a link has chosen so far.
 *
 * The link itself says nothing about workspaces — an app has no business deciding where a key
 * goes — so the page collects the choice and asks this module whether it holds up.
 */
export type ApiKeyGrantTarget = {
  kind: ApiKeyGrantKind
  /** The workspace a workspace key would belong to; null for a personal key. */
  workspace: Pick<GrantWorkspace, 'name' | 'role'> | null
  /** The workspaces a personal key may reach, as ids. */
  workspaces: readonly string[]
}

/**
 * Why the grant cannot be created yet, or null when it can. Written as a sentence, because it
 * is shown as-is: the page says what is missing rather than failing on submit.
 */
export function grantProblem(target: ApiKeyGrantTarget): string | null {
  if (target.kind === 'workspace') {
    if (!target.workspace) return 'Choose the workspace this key belongs to.'
    if (!canManageApiKeys(target.workspace.role)) {
      return `Only owners and admins of ${target.workspace.name} can create its keys.`
    }
    return null
  }
  if (target.workspaces.length === 0) return 'Choose at least one workspace this key may reach.'
  return null
}
