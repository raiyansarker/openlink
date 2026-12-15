import type { ApiKeyKind, ApiKeyScope } from '@openlink/contracts'

export type WorkspaceRole = 'owner' | 'admin' | 'member' | 'viewer'

/** One workspace the connected key can act for, and what it may do there. */
export type KeyWorkspace = {
  organizationId: string
  name: string
  slug: string
  role: WorkspaceRole
  /**
   * The server's verdict for this workspace: the key's `links:write` scope cut against the live
   * role. Read it, never re-derive it — the role ladder stays in one place, on the server.
   */
  canCreateLinks: boolean
}

/**
 * The API key the extension acts through, as last verified against the app.
 *
 * A key is a bearer credential and nothing else: no session, no cookie. `getCurrentApiKey` answers
 * what it is (its kind and scopes) and what it reaches (its workspaces, each with the role it holds
 * there right now), which is the whole picture the panels need.
 */
export type ConnectedKey = {
  /** The `sk_…` secret; sent as a bearer token. */
  apiKey: string
  id: string
  name: string
  kind: ApiKeyKind
  scopes: ApiKeyScope[]
  /** Workspaces reachable right now. Empty means the key reaches nothing and cannot act. */
  workspaces: KeyWorkspace[]
  /** When the app last confirmed it; stale is fine, every panel re-verifies on open. */
  verifiedAt: number
}

/**
 * The hosted app the extension talks to when nobody has said otherwise, so a fresh install only
 * needs a key: no URL to type. A self-hosted app is one saved `origin` away.
 */
export const DEFAULT_APP_ORIGIN = 'https://olnk.tech'

export type Settings = {
  /** Origin of a self-hosted app. Absent means the hosted app; see `appOrigin`. */
  origin?: string
  /** Last workspace picked in the popup or overlay. */
  activeOrganizationId?: string
  /** The connected key; its workspaces are what the panels choose between. */
  connectedKey?: ConnectedKey
}

/** The app to talk to: what the person set, or the hosted app when they set nothing. */
export function appOrigin(settings: Settings): string {
  return settings.origin ?? DEFAULT_APP_ORIGIN
}

/** What earlier versions stored: one key pinned to one workspace, with no scopes. */
type LegacyKeyWorkspace = KeyWorkspace & { apiKey: string }

const KEY = 'settings'

/**
 * Reads a stored key of any age into the current shape.
 *
 * The pre-scopes shape held a single workspace key, so it becomes a `workspace` key whose one
 * workspace is the one it was pinned to. Its scopes are unknown — verification fills them in, and
 * until then it claims nothing, so a stale record cannot widen what the panel offers.
 */
function normalizeKey(stored: Partial<Settings> & { apiKeyWorkspace?: LegacyKeyWorkspace }): ConnectedKey | undefined {
  if (stored.connectedKey) return stored.connectedKey
  const legacy = stored.apiKeyWorkspace
  if (!legacy?.apiKey) return undefined
  return {
    apiKey: legacy.apiKey,
    id: '',
    name: '',
    kind: 'workspace',
    scopes: [],
    workspaces: [
      {
        organizationId: legacy.organizationId,
        name: legacy.name,
        slug: legacy.slug,
        role: legacy.role,
        canCreateLinks: legacy.role !== 'viewer',
      },
    ],
    verifiedAt: 0,
  }
}

export async function loadSettings(): Promise<Settings> {
  const stored = ((await chrome.storage.local.get(KEY))[KEY] ?? {}) as Partial<Settings> & {
    apiKeyWorkspace?: LegacyKeyWorkspace
  }
  // The legacy field is dropped on the next write, which every panel makes once it verifies.
  const { apiKeyWorkspace: _legacy, ...rest } = stored
  const connectedKey = normalizeKey(stored)
  return { ...rest, ...(connectedKey ? { connectedKey } : {}) }
}

export async function saveSettings(settings: Settings): Promise<void> {
  await chrome.storage.local.set({ [KEY]: settings })
}

export async function updateSettings(change: (current: Settings) => Settings): Promise<Settings> {
  const next = change(await loadSettings())
  await saveSettings(next)
  return next
}

/** Normalises user input to a bare origin, or returns null when it is not an http(s) URL. */
export function normalizeOrigin(input: string): string | null {
  try {
    const url = new URL(input.trim())
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    return url.origin
  } catch {
    return null
  }
}

/** Match pattern covering one origin, for `chrome.permissions`. */
export function originPattern(origin: string): string {
  return `${origin}/*`
}

/** Where personal keys are managed in the app. The extension connects with one of these. */
export function personalKeysUrl(origin: string): string {
  return `${origin}/settings/personal-keys`
}

/** The workspace a panel should show: the remembered one when it is still reachable. */
export function pickWorkspace(
  key: ConnectedKey,
  activeOrganizationId: string | undefined,
): KeyWorkspace | undefined {
  return (
    key.workspaces.find((workspace) => workspace.organizationId === activeOrganizationId) ??
    key.workspaces[0]
  )
}
