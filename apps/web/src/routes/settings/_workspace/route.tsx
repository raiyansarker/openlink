import { createFileRoute, Outlet } from '@tanstack/react-router'
import SettingsPage from '#/components/settings/SettingsPage'
import { OrganizationProvider } from '#/contexts/OrganizationContext'

/** Workspace settings run inside the active workspace; personal ones do not need one. */
export const Route = createFileRoute('/settings/_workspace')({
  validateSearch: (search: Record<string, unknown>): { workspace?: string } =>
    typeof search.workspace === 'string' ? { workspace: search.workspace } : {},
  component: WorkspaceSettings,
})

function WorkspaceSettings() {
  const { workspace } = Route.useSearch()
  return (
    <SettingsPage>
      <OrganizationProvider presentation="inline" orgSlugFromRoute={workspace}>
        <Outlet />
      </OrganizationProvider>
    </SettingsPage>
  )
}
