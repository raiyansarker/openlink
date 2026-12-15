import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useMemo, useState } from 'react'
import SettingsSkeleton from '#/components/settings/SettingsSkeleton'
import { useOrganization } from '#/contexts/OrganizationContext'
import { usePermissions } from '#/hooks/use-permissions'
import { apiErrorMessage } from '#/lib/api/errors'
import { orpc } from '#/lib/api/orpc'
import { useNotify } from '#/hooks/use-notify'
import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Heading } from '@astryxdesign/core/Heading'
import { HStack } from '@astryxdesign/core/HStack'
import { Table, pixel, proportional } from '@astryxdesign/core/Table'
import type { TableColumn } from '@astryxdesign/core/Table'
import { Text } from '@astryxdesign/core/Text'
import { VStack } from '@astryxdesign/core/VStack'
import { PlusIcon } from '#/components/icons/IcnMcp'
import ApiKeyRowMenu from '#/components/settings/ApiKeyRowMenu'
import ApiKeysIllustration from '#/components/settings/ApiKeysIllustration'
import ApiKeySecretRevealDialog from '#/components/settings/ApiKeySecretRevealDialog'
import CreateApiKeyDrawer from '#/components/settings/CreateApiKeyDrawer'
import type { CreateApiKeyInput } from '#/components/settings/CreateApiKeyDrawer'
import { scopeCountLabel, scopeGroupSummary } from '#/components/settings/api-key-scopes'
import type { ApiKey } from '#/lib/api/types'
import type { ApiKeyScope } from '@openlink/contracts'

type ApiKeyRow = ApiKey & Record<string, unknown>

const API_DOCS_HREF = '/api/docs'

/** A workspace key: it reaches this workspace and nothing else, so there is no workspace field. */
export default function ApiKeysSettingsFields() {
  const { activeOrg } = useOrganization()
  const queryClient = useQueryClient()
  // The server only lets signed-in owners and admins manage keys.
  const canManage = usePermissions().canManageApiKeys
  const organizationId = activeOrg.id
  const input = { params: { organizationId } }
  const queryKey = orpc.apiKeys.listApiKeys.queryKey({ input })
  const query = useQuery(orpc.apiKeys.listApiKeys.queryOptions({ input, enabled: canManage }))
  const refresh = () => queryClient.invalidateQueries({ queryKey })
  const createKey = useMutation(orpc.apiKeys.createApiKey.mutationOptions({ onSuccess: refresh }))
  const updateKey = useMutation(orpc.apiKeys.updateApiKey.mutationOptions({ onSuccess: refresh }))
  const rotateKeyMutation = useMutation(orpc.apiKeys.rotateApiKey.mutationOptions({ onSuccess: refresh }))
  const revokeKeyMutation = useMutation(orpc.apiKeys.revokeApiKey.mutationOptions({ onSuccess: refresh }))
  /** Returns the full secret, which the server never shows again. */
  const create = async ({ name, scopes }: CreateApiKeyInput) =>
    (await createKey.mutateAsync({ ...input, body: { name, scopes } })).secret
  const [createOpen, setCreateOpen] = useState(false)
  const notify = useNotify()
  /** The new secret after a rotation. Held here because the rotated row is replaced. */
  const [rotatedSecret, setRotatedSecret] = useState<string | null>(null)

  const apiKeys = query.data?.items ?? []
  const keyRows = apiKeys as ApiKeyRow[]

  /** Runs a key action, showing any failure. Each mutation refreshes the list. */
  const run = useCallback(
    async <T,>(action: () => Promise<T>): Promise<T> => {
      try {
        return await action()
      } catch (e) {
        notify.error(apiErrorMessage(e))
        throw e
      }
    },
    [notify],
  )

  const revokeKey = useCallback(
    (keyId: string) => void run(() => revokeKeyMutation.mutateAsync({ params: { organizationId, keyId } })).catch(() => {}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run, organizationId],
  )

  /** Scopes are the whole grant on a workspace key, so a change replaces them in place. */
  const changeKeyScopes = useCallback(
    (keyId: string, scopes: ApiKeyScope[]) => {
      const key = apiKeys.find((item) => item.id === keyId)
      if (!key) return
      void run(() =>
        updateKey.mutateAsync({ params: { organizationId, keyId }, body: { name: key.name, scopes } }),
      ).catch(() => {})
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run, organizationId, apiKeys],
  )

  const rotateKey = useCallback(
    (keyId: string) =>
      run(async () => (await rotateKeyMutation.mutateAsync({ params: { organizationId, keyId } })).secret)
        .then(setRotatedSecret)
        .catch(() => {}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run, organizationId],
  )

  const keyColumns: TableColumn<ApiKeyRow>[] = useMemo(
    () => [
      {
        key: 'name',
        header: 'Name',
        width: proportional(1, { minWidth: 120 }),
        renderCell: (row) => (
          <VStack gap={0.5} hAlign="start">
            <Text weight="semibold">{row.name}</Text>
            <Text type="supporting" color="secondary" maxLines={1}>
              {row.prefix}••••••••
            </Text>
          </VStack>
        ),
      },
      {
        key: 'scopes',
        header: 'Scopes',
        width: proportional(1.4, { minWidth: 140 }),
        renderCell: (row) => (
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Badge variant="neutral" label={scopeCountLabel(row.scopes.length)} />
            <Text type="supporting" color="secondary" maxLines={2}>
              {scopeGroupSummary(row.scopes)}
            </Text>
          </HStack>
        ),
      },
      {
        key: 'actions',
        header: '',
        width: pixel(56),
        align: 'end',
        renderCell: (row) => (
          <ApiKeyRowMenu
            apiKey={row}
            onChangeScopes={changeKeyScopes}
            onRotate={rotateKey}
            onRevoke={revokeKey}
          />
        ),
      },
    ],
    [changeKeyScopes, rotateKey, revokeKey],
  )

  return (
    <VStack gap={5} hAlign="stretch" width="100%">
      <HStack
        hAlign="between"
        vAlign="center"
        gap={4}
        width="100%"
        wrap="wrap"
      >
        <VStack gap={1} hAlign="start">
          <Heading level={1}>Workspace keys</Heading>
          <Text type="supporting" color="secondary">
            Authenticate scripts and integrations with scoped access to this workspace.
          </Text>
        </VStack>
        <Button
          variant="secondary"
          size="sm"
          label="Open API docs"
          href={API_DOCS_HREF}
          target="_blank"
          rel="noopener noreferrer"
        />
      </HStack>

      {!canManage ? (
        <Text type="supporting" color="secondary">
          Only workspace owners and admins can view and manage workspace keys.
        </Text>
      ) : null}
      {canManage && query.isPending ? <SettingsSkeleton variant="rows" count={3} label="Loading workspace keys…" /> : null}
      {canManage && query.isError ? (
        <VStack gap={2} hAlign="start" aria-live="polite">
          <Text>{apiErrorMessage(query.error, 'Could not load workspace keys.')}</Text>
          <Button size="sm" variant="secondary" label="Try again" onClick={() => void query.refetch()} />
        </VStack>
      ) : null}

      {canManage && query.isSuccess ? (
      <VStack gap={3} hAlign="stretch" width="100%" paddingBlockStart={5}>
        <HStack hAlign="end" width="100%">
          <Button
            variant="secondary"
            size="sm"
            label="Create key"
            icon={<PlusIcon size={14} style={{ display: 'flex' }} />}
            onClick={() => setCreateOpen(true)}
          />
        </HStack>

        {keyRows.length > 0 ? (
        <VStack className="members-table" width="100%" hAlign="stretch">
          <Table<ApiKeyRow>
            className="members-table__grid table-nowrap"
            data={keyRows}
            idKey="id"
            density="balanced"
            dividers="rows"
            textOverflow="wrap"
            columns={keyColumns}
            hasHover
          />
        </VStack>
        ) : (
          <VStack gap={3} hAlign="center" width="100%" paddingBlock={8}>
            <ApiKeysIllustration width={180} />
            <VStack gap={1} hAlign="center">
              <Text weight="semibold">No workspace keys yet</Text>
              <Text type="supporting" color="secondary" justify="center">
                Create a key to call the OpenLink API from scripts or integrations.
              </Text>
            </VStack>
          </VStack>
        )}
      </VStack>
      ) : null}

      <ApiKeySecretRevealDialog
        isOpen={rotatedSecret != null}
        onOpenChange={(open) => {
          if (!open) setRotatedSecret(null)
        }}
        title="Save your new key"
        body="The previous key no longer works. Copy the new key and update your integrations. You cannot view it again after you close this dialog."
        secret={rotatedSecret ?? ''}
      />

      <CreateApiKeyDrawer
        isOpen={createOpen}
        onOpenChange={setCreateOpen}
        onCreate={create}
        requestLink={{ kind: 'workspace' }}
      />
    </VStack>
  )
}
