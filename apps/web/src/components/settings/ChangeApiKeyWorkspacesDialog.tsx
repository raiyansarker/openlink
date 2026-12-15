import { useState } from 'react'
import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { HStack } from '@astryxdesign/core/HStack'
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout'
import { MultiSelector } from '@astryxdesign/core/MultiSelector'
import { Text } from '@astryxdesign/core/Text'
import { VStack } from '@astryxdesign/core/VStack'
import { useOpenSession } from '#/hooks/use-open-session'
import { sameIds } from '#/components/settings/api-key-scopes'

export type WorkspaceChoice = { value: string; label: string }

type ChangeApiKeyWorkspacesDialogProps = {
  keyId: string
  keyName: string
  selected: string[]
  /** Workspaces the signed-in user belongs to; keys can only reach those. */
  options: WorkspaceChoice[]
  isOpen: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: (keyId: string, workspaces: string[]) => void
}

/**
 * Only personal keys carry a workspace list: a workspace key already belongs to
 * exactly one workspace. Which workspaces a personal key may reach is fixed when
 * the key is created, then changed here one grant at a time.
 */
export default function ChangeApiKeyWorkspacesDialog(
  props: ChangeApiKeyWorkspacesDialogProps,
) {
  const session = useOpenSession(props.isOpen, props.keyId)
  return (
    <Dialog
      isOpen={props.isOpen}
      onOpenChange={props.onOpenChange}
      purpose="form"
      width={440}
    >
      <ChangeApiKeyWorkspacesForm key={session} {...props} />
    </Dialog>
  )
}

function ChangeApiKeyWorkspacesForm({
  keyId,
  keyName,
  selected,
  options,
  onOpenChange,
  onConfirm,
}: ChangeApiKeyWorkspacesDialogProps) {
  const [selectedWorkspaces, setSelectedWorkspaces] = useState<string[]>(selected)

  const isEmpty = selectedWorkspaces.length === 0
  const unchanged = sameIds(selectedWorkspaces, selected)

  const handleSave = () => {
    if (!unchanged && !isEmpty) {
      onConfirm(keyId, selectedWorkspaces)
    }
    onOpenChange(false)
  }

  return (
    <Layout
      header={<DialogHeader title="Change workspaces" onOpenChange={onOpenChange} />}
      content={
        <LayoutContent>
          <VStack gap={4} hAlign="stretch" width="100%">
            <Text type="supporting" color="secondary">
              Choose which workspaces the {keyName} key may reach. A key can never
              reach a workspace you do not belong to.
            </Text>
            <MultiSelector
              label="Workspaces"
              options={options}
              value={selectedWorkspaces}
              onChange={setSelectedWorkspaces}
              placeholder="Choose workspaces"
              emptyText="You do not belong to any workspace yet."
              size="sm"
              width="100%"
              status={isEmpty ? { type: 'error', message: 'Choose at least one workspace.' } : undefined}
            />
          </VStack>
        </LayoutContent>
      }
      footer={
        <LayoutFooter hasDivider>
          <HStack gap={2} hAlign="end" width="100%" wrap="wrap">
            <Button
              variant="ghost"
              size="sm"
              label="Cancel"
              onClick={() => onOpenChange(false)}
            />
            <Button
              variant="secondary"
              size="sm"
              label={unchanged ? 'Done' : 'Save workspaces'}
              isDisabled={isEmpty}
              onClick={handleSave}
            />
          </HStack>
        </LayoutFooter>
      }
    />
  )
}
