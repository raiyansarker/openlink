import { createFileRoute } from '@tanstack/react-router'
import GrantKeyPage from '#/components/grant/GrantKeyPage'
import { fetchGrantPage } from '#/lib/apikeys/grant-page-fn'
import { AuthSession } from '#/lib/auth/client'
import { createPageHead } from '#/lib/page-title'

/**
 * Where a key request link lands: `/grant?scopes=…`.
 *
 * The query string is the request, and it is read on the server (`fetchGrantPage` parses it and
 * loads the caller's workspaces) so the first paint is the finished page: permissions, both
 * pickers already filled with the person's workspaces, and the button — no loading state and no
 * second round trip. The URL is passed through untouched rather than parsed in `validateSearch`,
 * because handing the router a canonical shape makes it rewrite the address into something no
 * app could have written.
 */
export const Route = createFileRoute('/grant')({
  // The title says nothing about the permissions, so a shared screen or history entry stays quiet.
  head: createPageHead('Key request'),
  beforeLoad: ({ location }) => AuthSession.requireSignedIn(location),
  validateSearch: (search: Record<string, unknown>) => search,
  loader: ({ location }) => fetchGrantPage({ data: location.search }),
  component: GrantRoute,
})

function GrantRoute() {
  const { request, workspaces } = Route.useLoaderData()
  return <GrantKeyPage request={request} workspaces={workspaces} />
}
