import type { ReactNode } from 'react'
import type { SettingsSection } from '#/lib/settings/sections'
import {
  UserIcon,
  TimelineViewIcon,
  AllInOneIcon,
  BuildingIcon,
  UsersIcon,
  CodeWindowIcon,
  AppIntegrationIcon,
} from '#/components/icons/IcnMcp'

const ICON_SIZE = 16
const ICON_STROKE = 1.2

const navIconProps = { size: ICON_SIZE, strokeWidth: ICON_STROKE } as const

export const SETTINGS_SECTION_ICONS: Record<SettingsSection, ReactNode> = {
  profile: <UserIcon {...navIconProps} />,
  appearance: <TimelineViewIcon {...navIconProps} />,
  devices: <AllInOneIcon {...navIconProps} />,
  general: <BuildingIcon {...navIconProps} />,
  members: <UsersIcon {...navIconProps} />,
  'personal-keys': <AppIntegrationIcon {...navIconProps} />,
  'api-keys': <CodeWindowIcon {...navIconProps} />,
}
