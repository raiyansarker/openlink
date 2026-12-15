import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { Effect } from 'effect'

import { parseApiKeyGrant, type ApiKeyGrantRequest } from '@openlink/contracts'
import type { GrantWorkspace } from '#/lib/apikeys/grant-problem'
import type { WorkspaceRole } from '#/lib/perms/permissions'

export type GrantPageData = {
  /** The link, already read and cleaned up. */
  request: ApiKeyGrantRequest
  workspaces: GrantWorkspace[]
}

/** Search values are strings or lists of them; nothing else survives the URL. */
function plainSearch(search: unknown): Record<string, string | string[]> {
  if (!search || typeof search !== 'object') return {}
  const out: Record<string, string | string[]> = {}
  for (const [key, value] of Object.entries(search as Record<string, unknown>)) {
    if (typeof value === 'string') out[key] = value
    else if (Array.isArray(value)) out[key] = value.filter((item): item is string => typeof item === 'string')
  }
  return out
}

/**
 * Everything `/grant` needs, read on the server: the link's request and the caller's
 * workspaces. The page is then rendered complete — no loading state, no second round trip for
 * the picker options, and the permissions are decided before anything reaches the browser.
 *
 * Server modules are imported inside the handler so they never reach the browser bundle.
 */
export const fetchGrantPage = createServerFn({ method: 'GET' })
  .validator(plainSearch)
  .handler(async ({ data }): Promise<GrantPageData> => {
    const request = parseApiKeyGrant(data)

    const [{ effectRuntime }, { requireSession }, { listOrganizationsForUser }, { toMembershipDto }] =
      await Promise.all([
        import('#/server/effect/runtime'),
        import('#/server/auth/session'),
        import('#/server/org/service'),
        import('#/server/api/serializers'),
      ])

    // Sign-in is the route's job; a request that slipped through still gets an empty list rather
    // than a failed render, and the page says why it cannot continue.
    const workspaces = await effectRuntime
      .runPromise(
        requireSession(getRequest()).pipe(
          Effect.flatMap((session) =>
            session ? listOrganizationsForUser(session.user.id) : Effect.succeed([]),
          ),
        ),
      )
      .then((rows) =>
        rows.map(({ organization, member }) => {
          const dto = toMembershipDto(organization, member)
          return {
            id: dto.organization.id,
            name: dto.organization.name,
            slug: dto.organization.slug,
            role: dto.role as WorkspaceRole,
          }
        }),
      )
      .catch(() => [])

    return { request, workspaces }
  })
