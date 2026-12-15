import { useState } from 'react'
import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { HStack } from '@astryxdesign/core/HStack'
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout'
import { Text } from '@astryxdesign/core/Text'
import { VStack } from '@astryxdesign/core/VStack'
import { useOpenSession } from '#/hooks/use-open-session'
import ApiKeyScopePicker from '#/components/settings/ApiKeyScopePicker'
import { sameScopes, sortScopes } from '#/components/settings/api-key-scopes'
import type { ScopedApiKey } from '#/components/settings/api-key-scopes'
import type { ApiKeyScope } from '@openlink/contracts'

type ChangeApiKeyScopesDialogProps = {
  apiKey: ScopedApiKey
  isOpen: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: (keyId: string, scopes: ApiKeyScope[]) => void
}

export default function ChangeApiKeyScopesDialog(props: ChangeApiKeyScopesDialogProps) {
  const session = useOpenSession(props.isOpen, props.apiKey.id)
  return (
    <Dialog
      isOpen={props.isOpen}
      onOpenChange={props.onOpenChange}
      purpose="form"
      width={440}
    >
      <ChangeApiKeyScopesForm key={session} {...props} />
    </Dialog>
  )
}

function ChangeApiKeyScopesForm({
  apiKey,
  onOpenChange,
  onConfirm,
}: ChangeApiKeyScopesDialogProps) {
  const [selectedScopes, setSelectedScopes] = useState<ApiKeyScope[]>(() =>
    sortScopes(apiKey.scopes),
  )

  const isEmpty = selectedScopes.length === 0
  const unchanged = sameScopes(selectedScopes, apiKey.scopes)

  const handleSave = () => {
    if (!unchanged && !isEmpty) {
      onConfirm(apiKey.id, selectedScopes)
    }
    onOpenChange(false)
  }

  return (
    <Layout
      header={<DialogHeader title="Change scopes" onOpenChange={onOpenChange} />}
      content={
        <LayoutContent>
          <VStack gap={4} hAlign="stretch" width="100%">
            <Text type="supporting" color="secondary">
              Choose what the {apiKey.name} key may do. A key can never do more than
              you can yourself.
            </Text>
            <ApiKeyScopePicker
              value={selectedScopes}
              onChange={setSelectedScopes}
              description="Grouped by the part of the workspace each scope covers."
              status={isEmpty ? { type: 'error', message: 'Choose at least one scope.' } : undefined}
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
              label={unchanged ? 'Done' : 'Save scopes'}
              isDisabled={isEmpty}
              onClick={handleSave}
            />
          </HStack>
        </LayoutFooter>
      }
    />
  )
}
