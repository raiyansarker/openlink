import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useMemo, useState } from 'react'
import SettingsSkeleton from '#/components/settings/SettingsSkeleton'
import { useWorkspaceDirectory } from '#/contexts/WorkspaceDirectoryContext'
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
import type { PersonalApiKey } from '#/lib/api/types'
import type { ApiKeyScope } from '@openlink/contracts'

type PersonalApiKeyRow = PersonalApiKey & Record<string, unknown>

const API_DOCS_HREF = '/api/docs'

/**
 * Personal keys: yours, managed here, and able to reach only the workspaces you
 * choose. No workspace in the path, because the owner is the signed-in user.
 */
export default function PersonalApiKeysSettingsFields() {
  const queryClient = useQueryClient()
  const { organizations, status: directoryStatus } = useWorkspaceDirectory()
  const queryKey = orpc.apiKeys.listPersonalApiKeys.queryKey()
  const query = useQuery(orpc.apiKeys.listPersonalApiKeys.queryOptions())
  const refresh = () => queryClient.invalidateQueries({ queryKey })
  const createKey = useMutation(orpc.apiKeys.createPersonalApiKey.mutationOptions({ onSuccess: refresh }))
  const updateKey = useMutation(orpc.apiKeys.updatePersonalApiKey.mutationOptions({ onSuccess: refresh }))
  const rotateKeyMutation = useMutation(orpc.apiKeys.rotatePersonalApiKey.mutationOptions({ onSuccess: refresh }))
  const revokeKeyMutation = useMutation(orpc.apiKeys.revokePersonalApiKey.mutationOptions({ onSuccess: refresh }))
  /** Returns the full secret, which the server never shows again. */
  const create = async ({ name, scopes, workspaces }: CreateApiKeyInput) =>
    (await createKey.mutateAsync({ body: { name, scopes, workspaces } })).secret
  const [createOpen, setCreateOpen] = useState(false)
  const notify = useNotify()
  /** The new secret after a rotation. Held here because the rotated row is replaced. */
  const [rotatedSecret, setRotatedSecret] = useState<string | null>(null)

  const personalKeys = query.data?.items ?? []
  const keyRows = personalKeys as PersonalApiKeyRow[]

  /** The workspaces a key may be granted: only the ones you belong to yourself. */
  const workspaceChoices = useMemo(
    () => organizations.map((organization) => ({ value: organization.id, label: organization.name })),
    [organizations],
  )
  const workspaceNames = useMemo(
    () => new Map(organizations.map((organization) => [organization.id, organization.name])),
    [organizations],
  )
  /** A key keeps reaching a workspace after you leave it, so the id is the fallback. */
  const workspaceList = useCallback(
    (workspaces: readonly string[]) =>
      workspaces.map((id) => workspaceNames.get(id) ?? 'Another workspace').join(', '),
    [workspaceNames],
  )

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
    (keyId: string) => void run(() => revokeKeyMutation.mutateAsync({ params: { keyId } })).catch(() => {}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run],
  )

  /** An update sends the whole grant, so a change to one part re-sends the other. */
  const changeKeyScopes = useCallback(
    (keyId: string, scopes: ApiKeyScope[]) => {
      const key = personalKeys.find((item) => item.id === keyId)
      if (!key) return
      void run(() =>
        updateKey.mutateAsync({
          params: { keyId },
          body: { name: key.name, scopes, workspaces: key.workspaces },
        }),
      ).catch(() => {})
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run, personalKeys],
  )

  const changeKeyWorkspaces = useCallback(
    (keyId: string, workspaces: string[]) => {
      const key = personalKeys.find((item) => item.id === keyId)
      if (!key) return
      void run(() =>
        updateKey.mutateAsync({
          params: { keyId },
          body: { name: key.name, scopes: key.scopes, workspaces },
        }),
      ).catch(() => {})
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run, personalKeys],
  )

  const rotateKey = useCallback(
    (keyId: string) =>
      run(async () => (await rotateKeyMutation.mutateAsync({ params: { keyId } })).secret)
        .then(setRotatedSecret)
        .catch(() => {}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run],
  )

  const keyColumns: TableColumn<PersonalApiKeyRow>[] = useMemo(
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
        key: 'workspaces',
        header: 'Workspaces',
        width: proportional(1.2, { minWidth: 120 }),
        renderCell: (row) => (
          <Text type="supporting" color="secondary" maxLines={2}>
            {workspaceList(row.workspaces)}
          </Text>
        ),
      },
      {
        key: 'scopes',
        header: 'Scopes',
        width: proportional(1.2, { minWidth: 140 }),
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
            workspaces={{
              selected: row.workspaces,
              options: workspaceChoices,
              onChange: changeKeyWorkspaces,
            }}
          />
        ),
      },
    ],
    [changeKeyScopes, changeKeyWorkspaces, rotateKey, revokeKey, workspaceChoices, workspaceList],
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
          <Heading level={1}>Personal keys</Heading>
          <Text type="supporting" color="secondary">
            Authenticate your own scripts and integrations, limited to the workspaces you choose.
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

      {query.isPending ? <SettingsSkeleton variant="rows" count={3} label="Loading personal keys…" /> : null}
      {query.isError ? (
        <VStack gap={2} hAlign="start" aria-live="polite">
          <Text>{apiErrorMessage(query.error, 'Could not load your personal keys.')}</Text>
          <Button size="sm" variant="secondary" label="Try again" onClick={() => void query.refetch()} />
        </VStack>
      ) : null}

      {query.isSuccess ? (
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
          <Table<PersonalApiKeyRow>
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
              <Text weight="semibold">No personal keys yet</Text>
              <Text type="supporting" color="secondary" justify="center">
                Create a key to call the OpenLink API as yourself, limited to the workspaces you choose.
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
        workspaces={{
          choices: workspaceChoices,
          isLoading: directoryStatus === 'loading',
        }}
        onCreate={create}
        requestLink={{ kind: 'personal' }}
      />
    </VStack>
  )
}
