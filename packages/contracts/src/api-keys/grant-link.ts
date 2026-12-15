import { API_KEY_NAME_MAX_LENGTH, API_KEY_SCOPES, type ApiKeyScope } from './schema'

/**
 * A key request link: the URL an app hands a person so a key can be created with exactly the
 * permissions that app needs.
 *
 * The link is an ordinary query string — nothing opaque, nothing signed, and nothing that
 * grants anything on its own. It carries what the *app* knows and nothing more:
 *
 *   `scopes`      the permissions (comma separated, or repeated: both read the same)
 *   `name`        what the key should be called
 *   `app`         who is asking, shown to the person and never stored on the key
 *   `kind`        `personal` or `workspace`, `personal` when absent
 *
 * A link deliberately says nothing about workspaces. Which workspaces a key reaches — or which
 * workspace it belongs to — is the person's decision on the page, because a third party has no
 * business telling a key where it may go. The dashboard reads the link, shows what is being
 * asked for and where, and creates the key only after the person accepts. The server then
 * applies the same ceiling it applies to any other key, so a link can never hand out more than
 * the person accepting it already has.
 */
export const API_KEY_GRANT_PATH = '/grant'

/** Whose key a link asks for. The words match the two pages that list them. */
export const API_KEY_GRANT_KINDS = ['personal', 'workspace'] as const
export type ApiKeyGrantKind = (typeof API_KEY_GRANT_KINDS)[number]

/** The most unknown scope names reported back, so a junk link cannot fill the page. */
const MAX_UNKNOWN_SCOPES = 20

/** What a link asks for, after the vocabulary and the shape have had their say. */
export type ApiKeyGrantRequest = {
  /** Whose key the link asks for. */
  kind: ApiKeyGrantKind
  /** What the key should be called, clipped to what the API accepts; null when the link is silent. */
  name: string | null
  /** The app that made the link. Shown to the person deciding; never stored. */
  app: string | null
  /** The permissions requested, in display order and without duplicates. */
  scopes: ApiKeyScope[]
  /** Names the link asked for that are not in the vocabulary: dropped, but reported. */
  unknownScopes: string[]
}

const KNOWN_SCOPES: ReadonlySet<string> = new Set(API_KEY_SCOPES)

/** One value out of a query string, trimmed; empty counts as absent. */
function text(value: unknown): string | null {
  const first = Array.isArray(value) ? value[0] : value
  if (typeof first !== 'string') return null
  const trimmed = first.trim()
  return trimmed === '' ? null : trimmed
}

/**
 * A list the router has already turned into JSON, because the link repeated the parameter. It
 * rewrites `?scopes=a&scopes=b` that way before the page sees it, so both spellings are read.
 */
function expandJsonArray(value: string): string[] | null {
  if (!value.startsWith('[')) return null
  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : null
  } catch {
    return null
  }
}

/**
 * A list value, however the link spelled it: repeated (`?scopes=a&scopes=b`) and
 * comma-separated (`?scopes=a,b`) both mean the same thing, and so does a mix of the two.
 */
function items(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : [value]
  const seen = new Set<string>()
  for (const entry of raw) {
    if (typeof entry !== 'string') continue
    for (const part of expandJsonArray(entry) ?? entry.split(',')) {
      const item = part.trim()
      if (item !== '') seen.add(item)
    }
  }
  return [...seen]
}

/** The same scopes in the order every picker and summary shows them. */
function vocabularyOrder(scopes: readonly ApiKeyScope[]): ApiKeyScope[] {
  const chosen = new Set<string>(scopes)
  return API_KEY_SCOPES.filter((scope) => chosen.has(scope))
}

/** Clip a free-text field to what the API accepts, without inventing a value. */
function clipped(value: string | null, maxLength: number): string | null {
  if (value == null) return null
  const head = value.slice(0, maxLength).trim()
  return head === '' ? null : head
}

/** The kind a link asks for. Anything unrecognised means the safer, narrower kind. */
function parseKind(value: unknown): ApiKeyGrantKind {
  return text(value)?.toLowerCase() === 'workspace' ? 'workspace' : 'personal'
}

/**
 * Read a link's query string. Never throws and never rejects: a link that asks for something
 * unknown still opens the page, which says what it did not understand.
 */
export function parseApiKeyGrant(search: Record<string, unknown>): ApiKeyGrantRequest {
  const requested = items(search.scopes)
  return {
    kind: parseKind(search.kind),
    name: clipped(text(search.name), API_KEY_NAME_MAX_LENGTH),
    app: text(search.app),
    scopes: vocabularyOrder(requested.filter((scope): scope is ApiKeyScope => KNOWN_SCOPES.has(scope))),
    unknownScopes: requested.filter((scope) => !KNOWN_SCOPES.has(scope)).slice(0, MAX_UNKNOWN_SCOPES),
  }
}

/** Everything a link needs to say. The optional fields are left out when they are empty. */
export type ApiKeyGrantLinkInput = {
  kind: ApiKeyGrantKind
  scopes: readonly ApiKeyScope[]
  name?: string | null
  app?: string | null
}

/**
 * Build the link for a grant. Values are percent-encoded, so the scopes travel as one
 * readable `scopes=links%3Aread%2Clinks%3Awrite` parameter.
 */
export function buildApiKeyGrantLink(input: ApiKeyGrantLinkInput): string {
  const params = new URLSearchParams()
  params.set('kind', input.kind)
  const name = input.name?.trim()
  if (name) params.set('name', name)
  const app = input.app?.trim()
  if (app) params.set('app', app)
  params.set('scopes', vocabularyOrder(input.scopes).join(','))
  return `${API_KEY_GRANT_PATH}?${params.toString()}`
}
