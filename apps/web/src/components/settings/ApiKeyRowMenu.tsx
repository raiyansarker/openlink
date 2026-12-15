import { useState } from 'react'
import { AlertDialog } from '@astryxdesign/core/AlertDialog'
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu'
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu'
import { IconButton } from '@astryxdesign/core/IconButton'
import { MoreHorizontalIcon } from '#/components/icons/IcnMcp'
import ChangeApiKeyScopesDialog from '#/components/settings/ChangeApiKeyScopesDialog'
import ChangeApiKeyWorkspacesDialog from '#/components/settings/ChangeApiKeyWorkspacesDialog'
import type { WorkspaceChoice } from '#/components/settings/ChangeApiKeyWorkspacesDialog'
import type { ScopedApiKey } from '#/components/settings/api-key-scopes'
import type { ApiKeyScope } from '@openlink/contracts'

/** Personal keys reach a chosen set of workspaces; workspace keys do not. */
type ApiKeyWorkspacesMenu = {
  selected: string[]
  options: WorkspaceChoice[]
  onChange: (keyId: string, workspaces: string[]) => void
}

type ApiKeyRowMenuProps = {
  apiKey: ScopedApiKey
  onChangeScopes: (keyId: string, scopes: ApiKeyScope[]) => void
  /** Replaces the key. The new secret is shown by the parent, since this row goes away with the old key. */
  onRotate: (keyId: string) => void
  onRevoke: (keyId: string) => void
  workspaces?: ApiKeyWorkspacesMenu
}

export default function ApiKeyRowMenu({
  apiKey,
  onChangeScopes,
  onRotate,
  onRevoke,
  workspaces,
}: ApiKeyRowMenuProps) {
  const [scopesDialogOpen, setScopesDialogOpen] = useState(false)
  const [workspacesDialogOpen, setWorkspacesDialogOpen] = useState(false)
  const [revokeAlertOpen, setRevokeAlertOpen] = useState(false)
  const [rotateAlertOpen, setRotateAlertOpen] = useState(false)

  const items: DropdownMenuOption[] = [
    {
      id: 'change-scopes',
      label: 'Change scopes',
      onClick: () => setScopesDialogOpen(true),
    },
    ...(workspaces
      ? [
          {
            id: 'change-workspaces',
            label: 'Change workspaces',
            onClick: () => setWorkspacesDialogOpen(true),
          },
        ]
      : []),
    {
      id: 'rotate',
      label: 'Rotate key',
      onClick: () => setRotateAlertOpen(true),
    },
    { type: 'divider' },
    {
      id: 'revoke',
      label: 'Revoke key',
      variant: 'destructive',
      onClick: () => setRevokeAlertOpen(true),
    },
  ]

  const confirmRotate = () => {
    setRotateAlertOpen(false)
    onRotate(apiKey.id)
  }

  const confirmRevoke = () => {
    onRevoke(apiKey.id)
    setRevokeAlertOpen(false)
  }

  return (
    <>
      <DropdownMenu
        hasChevron={false}
        presentation="popover"
        placement="below"
        alignment="end"
        menuWidth={200}
        renderTrigger={(triggerProps) => (
          <IconButton
            {...triggerProps}
            variant="ghost"
            size="sm"
            icon={<MoreHorizontalIcon size={16} />}
            label={`More actions for ${apiKey.name}`}
            tooltip={`Actions for ${apiKey.name}`}
          />
        )}
        items={items}
      />
      <ChangeApiKeyScopesDialog
        apiKey={apiKey}
        isOpen={scopesDialogOpen}
        onOpenChange={setScopesDialogOpen}
        onConfirm={onChangeScopes}
      />
      {workspaces ? (
        <ChangeApiKeyWorkspacesDialog
          keyId={apiKey.id}
          keyName={apiKey.name}
          selected={workspaces.selected}
          options={workspaces.options}
          isOpen={workspacesDialogOpen}
          onOpenChange={setWorkspacesDialogOpen}
          onConfirm={workspaces.onChange}
        />
      ) : null}
      <AlertDialog
        isOpen={rotateAlertOpen}
        onOpenChange={setRotateAlertOpen}
        title={`Rotate ${apiKey.name}?`}
        description="The current secret stops working immediately. Update every integration with the new key after you rotate."
        actionLabel="Rotate key"
        actionVariant="destructive"
        onAction={confirmRotate}
      />
      <AlertDialog
        isOpen={revokeAlertOpen}
        onOpenChange={setRevokeAlertOpen}
        title={`Revoke ${apiKey.name}?`}
        description="This API key will stop working immediately. Anything still using it will fail until you create or rotate a replacement."
        actionLabel="Revoke key"
        onAction={confirmRevoke}
      />
    </>
  )
}
