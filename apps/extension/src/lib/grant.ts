import { buildApiKeyGrantLink, type ApiKeyScope } from '@openlink/contracts'

/**
 * The permissions the extension actually exercises, and no others: read and create links,
 * read the folder tree and add a folder to it, and read domains for the domain picker.
 *
 * This list is the whole request — it goes into the key request link, so the key a person
 * creates from the connect page is exactly wide enough for the panels and nothing more.
 */
export const EXTENSION_SCOPES: readonly ApiKeyScope[] = [
  'links:read',
  'links:write',
  'folders:read',
  'folders:write',
  'domains:read',
]

/** What the key is called when it arrives from a request link. Fits the 80-character limit. */
export const EXTENSION_KEY_NAME = 'Browser extension'

/** Who is asking. The grant page shows this to the person; it is never stored on the key. */
export const EXTENSION_APP_NAME = 'OpenLink extension'

/**
 * A key request link for exactly the permissions above: `/grant?kind=personal&scopes=…`.
 *
 * The link is the app's own format (`buildApiKeyGrantLink` in `@openlink/contracts`), so the two
 * sides cannot disagree about it. It asks for a personal key and says which scopes the extension
 * needs; it deliberately says nothing about workspaces, because choosing where a key may go is
 * the person's decision on that page. Nothing is granted by following it either — the page shows
 * the request and the server applies the same role-and-scope ceiling it applies to any key.
 */
export function extensionKeyRequestUrl(origin: string): string {
  return `${origin}${buildApiKeyGrantLink({
    kind: 'personal',
    name: EXTENSION_KEY_NAME,
    app: EXTENSION_APP_NAME,
    scopes: EXTENSION_SCOPES,
  })}`
}
