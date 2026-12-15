import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { type ReactNode, useState } from 'react'
import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { Center } from '@astryxdesign/core/Center'
import { Heading } from '@astryxdesign/core/Heading'
import { HStack } from '@astryxdesign/core/HStack'
import { MultiSelector } from '@astryxdesign/core/MultiSelector'
import { Selector } from '@astryxdesign/core/Selector'
import { Text } from '@astryxdesign/core/Text'
import { TextInput } from '@astryxdesign/core/TextInput'
import { Token } from '@astryxdesign/core/Token'
import { VStack } from '@astryxdesign/core/VStack'
import { buildApiKeyGrantLink, type ApiKeyGrantRequest, type ApiKeyScope } from '@openlink/contracts'
import OpenLinkAppMark from '#/components/dashboard/icons/OpenLinkAppMark'
import {
  DASHBOARD_CONTENT_PANEL_BG,
  DASHBOARD_CONTENT_PANEL_BORDER,
  DASHBOARD_CONTENT_PANEL_RADIUS,
  DASHBOARD_CONTENT_PANEL_SHADOW,
} from '#/components/dashboard/layout/dashboard-shell-colors'
import ApiKeyScopePicker from '#/components/settings/ApiKeyScopePicker'
import ApiKeySecretField from '#/components/settings/ApiKeySecretField'
import { API_KEY_SCOPE_LABELS } from '#/components/settings/api-key-scopes'
import { useNotify } from '#/hooks/use-notify'
import { apiErrorMessage } from '#/lib/api/errors'
import { orpc } from '#/lib/api/orpc'
import { grantProblem, type GrantWorkspace } from '#/lib/apikeys/grant-problem'

/**
 * The page a key request link opens.
 *
 * One card, centred in the window, holding everything the decision needs: what the app asks
 * for, where the key may work, what to call it, and the button that creates it. The
 * permissions are chips you can read in one glance rather than rows to scan, every field
 * carries its own label, and the buttons sit directly under the last field — nothing here is
 * further from the eye than it has to be.
 *
 * The link decides the permissions and the kind of key, and nothing else — a third party has no
 * business choosing which workspace a key reaches, so both selectors start empty. The server
 * applies the same ceiling it applies to any other key, so a link can never hand out more than
 * the person accepting it already has.
 */
type GrantKeyPageProps = {
  request: ApiKeyGrantRequest
  /** The caller's workspaces, read on the server so the page renders complete. */
  workspaces: GrantWorkspace[]
}

/** Comfortable measure for a one-decision card. */
const CARD_MAX_WIDTH = 480

export default function GrantKeyPage({ request, workspaces }: GrantKeyPageProps) {
  const navigate = useNavigate()
  const notify = useNotify()
  const queryClient = useQueryClient()

  const createPersonal = useMutation(orpc.apiKeys.createPersonalApiKey.mutationOptions())
  const createWorkspace = useMutation(orpc.apiKeys.createApiKey.mutationOptions())
  const isCreating = createPersonal.isPending || createWorkspace.isPending

  const [name, setName] = useState(request.name ?? `${request.app ?? 'Requested'} key`)
  const [scopes, setScopes] = useState<ApiKeyScope[]>(request.scopes)
  const [editingScopes, setEditingScopes] = useState(false)
  /** Both start empty on purpose: the link cannot choose a workspace for the person. */
  const [chosenWorkspaces, setChosenWorkspaces] = useState<string[]>([])
  const [chosenWorkspaceId, setChosenWorkspaceId] = useState<string | null>(null)
  const [secret, setSecret] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const isPersonal = request.kind === 'personal'
  const keysPath = isPersonal ? '/settings/personal-keys' : '/settings/api-keys'
  const workspaceOptions = workspaces.map((organization) => ({
    value: organization.id,
    label: organization.name,
  }))
  const chosenWorkspace = workspaces.find((organization) => organization.id === chosenWorkspaceId) ?? null
  const problem = grantProblem({ kind: request.kind, workspace: chosenWorkspace, workspaces: chosenWorkspaces })
  const canCreate = name.trim() !== '' && scopes.length > 0 && problem == null

  const create = async () => {
    setError(null)
    try {
      if (isPersonal) {
        const created = await createPersonal.mutateAsync({
          body: { name: name.trim(), scopes, workspaces: chosenWorkspaces },
        })
        setSecret(created.secret)
        await queryClient.invalidateQueries({ queryKey: orpc.apiKeys.listPersonalApiKeys.queryKey() })
      } else {
        if (!chosenWorkspace) return
        const created = await createWorkspace.mutateAsync({
          params: { organizationId: chosenWorkspace.id },
          body: { name: name.trim(), scopes },
        })
        setSecret(created.secret)
        await queryClient.invalidateQueries({
          queryKey: orpc.apiKeys.listApiKeys.queryKey({ input: { params: { organizationId: chosenWorkspace.id } } }),
        })
      }
      notify.info('Key created. Copy it now: it is shown once.')
    } catch (caught) {
      setError(apiErrorMessage(caught, 'Could not create the key.'))
    }
  }

  // A key's secret is shown exactly once, so accepting and saving are the same card.
  if (secret != null) {
    return (
      <Page
        title="Save your key"
        note="This is the only time it is shown. Copy it into your app before you leave."
        footnote="Lost keys cannot be recovered — rotate the key instead."
      >
        <ApiKeySecretField value={secret} label="Secret key" />
        <CardActions>
          <Button variant="primary" size="sm" label="Done" onClick={() => void navigate({ to: keysPath })} />
        </CardActions>
      </Page>
    )
  }

  // A link with no permissions at all is not a request: it is someone exploring the URL.
  if (request.scopes.length === 0 && request.unknownScopes.length === 0) {
    return (
      <Page
        title="This link names no permission"
        note="A request link asks for a key with the permissions an app needs. Send one with a scopes parameter, or create a key from the dashboard instead."
        footnote=""
      >
        <ApiKeySecretField
          label="Example link"
          description="Scopes travel as one comma-separated, URL-encoded parameter."
          value={buildApiKeyGrantLink({
            kind: 'personal',
            name: 'Chrome extension',
            app: 'OpenLink for Chrome',
            scopes: ['links:read', 'links:write'],
          })}
        />
        <CardActions>
          <Button variant="secondary" size="sm" label="Create a key instead" onClick={() => void navigate({ to: keysPath })} />
        </CardActions>
      </Page>
    )
  }

  const workspaceField = isPersonal ? (
    <MultiSelector
      label="Workspaces"
      options={workspaceOptions}
      value={chosenWorkspaces}
      onChange={setChosenWorkspaces}
      placeholder="Choose workspaces"
      emptyText="You do not belong to any workspace yet."
      // The names are the answer; a count would make the reader open it again to check.
      triggerDisplay="labels"
      isRequired
      size="sm"
      width="100%"
    />
  ) : (
    <Selector
      label="Workspace"
      options={workspaceOptions}
      value={chosenWorkspaceId ?? undefined}
      onChange={setChosenWorkspaceId}
      placeholder="Choose a workspace"
      emptyText="You do not belong to any workspace yet."
      isRequired
      size="sm"
    />
  )

  return (
    <Page
      title={`${request.app ?? 'This link'} asks for a key`}
      note={
        isPersonal
          ? 'It acts as you, and only inside the workspaces you choose.'
          : 'It belongs to the workspace you choose and reaches nothing else.'
      }
      footnote={
        isPersonal
          ? 'You can revoke it any time in Settings → Personal keys.'
          : 'Workspace owners and admins can revoke it in the workspace’s keys page.'
      }
    >
      {request.unknownScopes.length > 0 ? (
        <Banner
          status="warning"
          title="Some requested permissions do not exist"
          description={`Ignored: ${request.unknownScopes.join(', ')}.`}
        />
      ) : null}

      {workspaces.length === 0 ? (
        <Banner
          status="warning"
          title="You do not belong to a workspace yet"
          description="Create a workspace first, then follow this link again."
        />
      ) : null}

      {error ? <Banner status="error" title={error} /> : null}

      <VStack gap={2} hAlign="stretch" width="100%">
        <HStack hAlign="between" vAlign="center" gap={2}>
          <HStack gap={2} vAlign="center">
            <Text weight="semibold" size="sm">
              Permissions
            </Text>
            <Text size="sm" color="secondary">
              {scopes.length}
            </Text>
          </HStack>
          <Button
            variant="ghost"
            size="sm"
            label={editingScopes ? 'Done' : 'Edit'}
            onClick={() => setEditingScopes(!editingScopes)}
          />
        </HStack>
        {editingScopes ? (
          <ApiKeyScopePicker value={scopes} onChange={setScopes} isRequired />
        ) : (
          <HStack gap={2} wrap="wrap" width="100%">
            {scopes.map((scope) => (
              <Token key={scope} size="sm" label={API_KEY_SCOPE_LABELS[scope].label} />
            ))}
          </HStack>
        )}
      </VStack>

      <VStack gap={2} hAlign="stretch" width="100%">
        {workspaceField}
        {problem ? (
          <Text size="sm" color="secondary">
            {problem}
          </Text>
        ) : null}
      </VStack>

      <TextInput
        label="Name"
        value={name}
        onChange={setName}
        isRequired
        width="100%"
      />

      <VStack gap={5} hAlign="stretch" width="100%">
        <CardActions>
          <Button variant="ghost" size="sm" label="Cancel" onClick={() => void navigate({ to: keysPath })} />
          <Button
            variant="primary"
            size="sm"
            label="Create key"
            isDisabled={!canCreate}
            isLoading={isCreating}
            onClick={() => void create()}
          />
        </CardActions>
      </VStack>
    </Page>
  )
}

/**
 * The whole page: mark, one card, one footnote, centred in the window. A decision this size
 * should not make anybody scroll or hunt.
 */
function Page({
  title,
  note,
  footnote,
  children,
}: {
  title: string
  note: string
  footnote: string
  children?: ReactNode
}) {
  return (
    <VStack
      as="main"
      gap={0}
      hAlign="stretch"
      width="100%"
      style={{ minHeight: '100dvh', backgroundColor: 'var(--color-background-body)' }}
    >
      {/* The same centring the auth pages use: `Center` owns the leftover height, the column keeps its measure. */}
      <Center axis="both" padding={6} style={{ flex: 1 }}>
      <VStack gap={5} hAlign="stretch" width="100%" style={{ maxWidth: CARD_MAX_WIDTH }}>
        <HStack gap={2} vAlign="center" hAlign="center" width="100%">
          <OpenLinkAppMark size={22} />
          <Text weight="medium" size="sm" color="secondary" style={{ letterSpacing: '-0.01em' }}>
            OpenLink
          </Text>
        </HStack>

        <VStack
          gap={5}
          hAlign="stretch"
          width="100%"
          padding={6}
          // The same surface, radius and hairline as every other panel in the product: flat in
          // daylight, lifted only in dark mode.
          style={{
            backgroundColor: DASHBOARD_CONTENT_PANEL_BG,
            border: DASHBOARD_CONTENT_PANEL_BORDER,
            borderRadius: DASHBOARD_CONTENT_PANEL_RADIUS,
            boxShadow: DASHBOARD_CONTENT_PANEL_SHADOW,
          }}
        >
          <VStack gap={1} hAlign="start">
            <Heading level={1} style={{ fontSize: 'var(--font-size-xl)', letterSpacing: '-0.03em', lineHeight: 1.25 }}>
              {title}
            </Heading>
            <Text size="sm" color="secondary" style={{ lineHeight: 1.5 }}>
              {note}
            </Text>
          </VStack>
          {children}
        </VStack>

        {footnote ? (
          <Text size="sm" color="secondary" justify="center">
            {footnote}
          </Text>
        ) : null}
      </VStack>
      </Center>
    </VStack>
  )
}

/** The verbs, together at the end of the card, where the eye finishes. */
function CardActions({ children }: { children: ReactNode }) {
  return (
    <HStack gap={2} hAlign="end" width="100%" wrap="wrap">
      {children}
    </HStack>
  )
}
