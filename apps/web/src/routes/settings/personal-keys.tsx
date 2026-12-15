import { createFileRoute } from '@tanstack/react-router'
import PersonalApiKeysSettingsFields from '#/components/settings/PersonalApiKeysSettingsFields'
import SettingsPage from '#/components/settings/SettingsPage'
import { createPageHead } from '#/lib/page-title'

export const Route = createFileRoute('/settings/personal-keys')({
  head: createPageHead('Personal API keys', 'Settings'),
  component: () => (
    <SettingsPage>
      <PersonalApiKeysSettingsFields />
    </SettingsPage>
  ),
})
