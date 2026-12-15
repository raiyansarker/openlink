import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { Center } from '@astryxdesign/core/Center'
import { Divider } from '@astryxdesign/core/Divider'
import { Heading } from '@astryxdesign/core/Heading'
import { HStack } from '@astryxdesign/core/HStack'
import { Link } from '@astryxdesign/core/Link'
import { StackItem } from '@astryxdesign/core/Layout'
import { Text } from '@astryxdesign/core/Text'
import { TextInput } from '@astryxdesign/core/TextInput'
import { VStack } from '@astryxdesign/core/VStack'
import { Fragment, useEffect, useState, type FormEvent, type ReactNode } from 'react'

import { createClient, errorMessage, isMissingRoute, isUnauthorized } from '../lib/client'
import { extensionKeyRequestUrl } from '../lib/grant'
import { OVERLAY_COMMAND } from '../lib/overlay'
import {
  DEFAULT_APP_ORIGIN,
  loadSettings,
  normalizeOrigin,
  originPattern,
  personalKeysUrl,
  updateSettings,
  type ConnectedKey,
  type KeyWorkspace,
} from '../lib/settings'

type Status =
  | { kind: 'idle' }
  | { kind: 'busy' }
  | { kind: 'ok'; message: string }
  | { kind: 'warning'; message: string }
  | { kind: 'error'; message: string }

/** The key's kind in words: a personal key acts as its owner, a workspace key as the workspace. */
const KIND_LABEL: Record<ConnectedKey['kind'], string> = {
  user: 'Personal key',
  workspace: 'Workspace key',
}

/** Roles in the app's words, not the database's. */
const ROLE_LABEL: Record<KeyWorkspace['role'], string> = {
  owner: 'Owner',
  admin: 'Admin',
  member: 'Member',
  viewer: 'Viewer',
}

const LOGO_URL = chrome.runtime.getURL('images/icon-48.png')

export default function OptionsApp() {
  const [origin, setOrigin] = useState(DEFAULT_APP_ORIGIN)
  /** The app actually saved, which is what the panels talk to — the field above can be mid-edit. */
  const [savedOrigin, setSavedOrigin] = useState<string | undefined>()
  const [apiKey, setApiKey] = useState('')
  const [connectedKey, setConnectedKey] = useState<ConnectedKey | undefined>()
  const [defaultWorkspaceId, setDefaultWorkspaceId] = useState<string | undefined>()
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [shortcut, setShortcut] = useState('')

  useEffect(() => {
    void loadSettings().then((saved) => {
      setOrigin(saved.origin ?? DEFAULT_APP_ORIGIN)
      setSavedOrigin(saved.origin)
      setConnectedKey(saved.connectedKey)
      setDefaultWorkspaceId(saved.activeOrganizationId)
    })
    void chrome.commands.getAll().then((commands) => {
      setShortcut(commands.find((c) => c.name === OVERLAY_COMMAND)?.shortcut ?? '')
    })
  }, [])

  const appOrigin = normalizeOrigin(origin)
  /** The app the stored key belongs to. Shown beside the key, so "which app?" is never a guess. */
  const connectedAppHost = new URL(savedOrigin ?? DEFAULT_APP_ORIGIN).host

  /** Connect: host access for the app, then the key proves what it is and what it reaches. */
  async function connect(event: FormEvent) {
    event.preventDefault()
    const normalized = normalizeOrigin(origin)
    if (!normalized) return setStatus({ kind: 'error', message: 'Enter a valid http(s) URL for the app.' })
    const secret = apiKey.trim()
    if (!secret.startsWith('sk_')) {
      return setStatus({
        kind: 'warning',
        message: 'OpenLink keys start with “sk_”. Create a personal key in the app under Settings → Personal keys.',
      })
    }
    setStatus({ kind: 'busy' })
    try {
      const granted = await chrome.permissions.request({ origins: [originPattern(normalized)] })
      if (!granted) return setStatus({ kind: 'error', message: 'Access to the app origin was not granted.' })

      // The key itself says what it is and what it reaches — no cookie, no guessing.
      const info = await createClient(normalized, secret).apiKeys.getCurrentApiKey()
      const key: ConnectedKey = {
        apiKey: secret,
        id: info.id,
        name: info.name,
        kind: info.kind,
        scopes: info.scopes,
        workspaces: info.workspaces.map((workspace) => ({
          organizationId: workspace.id,
          name: workspace.name,
          slug: workspace.slug,
          role: workspace.role,
          canCreateLinks: workspace.canCreateLinks,
        })),
        verifiedAt: Date.now(),
      }
      const next = await updateSettings((current) => ({
        ...current,
        // Only a self-hosted app is stored: the hosted one stays a default, so it can move
        // without stranding every install on an address that no longer answers.
        origin: normalized === DEFAULT_APP_ORIGIN ? undefined : normalized,
        connectedKey: key,
        // Start on the first workspace it reaches; the panels fall back to it anyway.
        activeOrganizationId: key.workspaces[0]?.organizationId,
      }))
      setOrigin(normalized)
      setApiKey('')
      setSavedOrigin(next.origin)
      setConnectedKey(next.connectedKey)
      setDefaultWorkspaceId(next.activeOrganizationId)
      setStatus(describeConnection(key))
    } catch (error) {
      setStatus(connectFailure(error))
    }
  }

  async function removeKey() {
    const next = await updateSettings((current) => ({ ...current, connectedKey: undefined, activeOrganizationId: undefined }))
    setConnectedKey(next.connectedKey)
    setDefaultWorkspaceId(undefined)
    setStatus({ kind: 'idle' })
  }

  /**
   * Go back to the hosted app. A key that was connected to the old app is useless against this
   * one, so it is dropped rather than left to fail every request — the same rule as connecting:
   * one app, one key.
   */
  async function useHostedApp() {
    setOrigin(DEFAULT_APP_ORIGIN)
    const next = await updateSettings((current) => ({
      ...current,
      origin: undefined,
      connectedKey: undefined,
      activeOrganizationId: undefined,
    }))
    setSavedOrigin(next.origin)
    setConnectedKey(next.connectedKey)
    setDefaultWorkspaceId(undefined)
    setStatus({ kind: 'ok', message: 'Pointing at olnk.tech. Connect a key created there.' })
  }

  /** Which workspace the panels open on. Changing it here is the same choice the panel offers. */
  async function makeDefaultWorkspace(organizationId: string) {
    const next = await updateSettings((current) => ({ ...current, activeOrganizationId: organizationId }))
    setDefaultWorkspaceId(next.activeOrganizationId)
  }

  const workspaces = connectedKey?.workspaces ?? []
  const readOnlyEverywhere = workspaces.length > 0 && workspaces.every((workspace) => !workspace.canCreateLinks)

  return (
    <VStack
      as="main"
      gap={0}
      hAlign="center"
      vAlign="start"
      width="100%"
      padding={6}
      // One surface for the whole page: settings read as a single document, not a stack of cards.
      style={{ minHeight: '100dvh', background: 'var(--color-background-body)' }}
    >
      <VStack gap={6} hAlign="stretch" width="100%" maxWidth={480}>
        <HStack gap={3} vAlign="center" width="100%">
          <img src={LOGO_URL} alt="" width={32} height={32} />
          <VStack gap={0} hAlign="start">
            <Heading level={1}>OpenLink</Heading>
            <Text type="supporting" color="secondary">
              Shorten the page you are on, with a key that acts as you.
            </Text>
          </VStack>
        </HStack>

        <Block>
          <VStack gap={3} hAlign="stretch">
            <VStack gap={1} hAlign="start">
              <Heading level={2}>Connection</Heading>
              <Text type="supporting" color="secondary">
                A personal API key acts as you — never the browser's sign-in session — so it reaches the
                workspaces you belong to, and narrows the moment your access does.
              </Text>
            </VStack>

            {connectedKey && (
              <VStack gap={2} hAlign="stretch">
                <HStack hAlign="between" vAlign="center" gap={3} width="100%" wrap="wrap">
                  <VStack gap={0} hAlign="start">
                    <Text weight="medium">{connectedKey.name || KIND_LABEL[connectedKey.kind]}</Text>
                    <Text type="supporting" size="sm" color="secondary">
                      {KIND_LABEL[connectedKey.kind]} · {connectedAppHost} · {connectedKey.apiKey.slice(0, 9)}…
                    </Text>
                  </VStack>
                  <HStack gap={3} vAlign="center">
                    <Link href={personalKeysUrl(savedOrigin ?? DEFAULT_APP_ORIGIN)} isExternalLink type="supporting">
                      Manage keys
                    </Link>
                    <Button variant="ghost" size="sm" label="Remove" onClick={() => void removeKey()} />
                  </HStack>
                </HStack>

                {readOnlyEverywhere && (
                  <Banner
                    status="warning"
                    title="This key cannot create links anywhere"
                    description="It needs the Links: write scope, and a member role or higher. Everything else still works."
                  />
                )}
              </VStack>
            )}

            {connectedKey && <Divider />}

            <form onSubmit={connect}>
              <VStack gap={3} hAlign="stretch">
                <VStack gap={1} hAlign="stretch">
                  <TextInput
                    label="App"
                    type="url"
                    value={origin}
                    onChange={setOrigin}
                    width="100%"
                    description="olnk.tech by default. Change it for a self-hosted install."
                  />
                  {appOrigin !== DEFAULT_APP_ORIGIN && (
                    <Button variant="ghost" size="sm" label="Use olnk.tech instead" onClick={() => void useHostedApp()} />
                  )}
                </VStack>

                <VStack gap={1} hAlign="stretch">
                  <TextInput
                    label={connectedKey ? 'Replace with another key' : 'Personal API key'}
                    type="password"
                    placeholder="sk_…"
                    value={apiKey}
                    onChange={setApiKey}
                    width="100%"
                    {...(connectedKey ? { isOptional: true } : { isRequired: true })}
                    description="Create one with the link below — it asks for exactly the permissions the extension uses."
                  />
                  {appOrigin && (
                    <Link href={extensionKeyRequestUrl(appOrigin)} isExternalLink type="supporting">
                      Create a personal key in {new URL(appOrigin).host}
                    </Link>
                  )}
                </VStack>

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  label={connectedKey ? 'Replace key' : 'Connect'}
                  width="100%"
                  isLoading={status.kind === 'busy'}
                />

                {(status.kind === 'ok' || status.kind === 'warning' || status.kind === 'error') && (
                  <Banner status={status.kind === 'ok' ? 'success' : status.kind} title={status.message} />
                )}
              </VStack>
            </form>
          </VStack>
        </Block>

        {workspaces.length > 0 && (
          <Block>
            <VStack gap={3} hAlign="stretch">
              <VStack gap={1} hAlign="start">
                <Heading level={2}>Workspaces</Heading>
                <Text type="supporting" color="secondary">
                  {workspaces.length === 1
                    ? 'The one workspace this key reaches.'
                    : 'Select the one the panel opens on.'}
                </Text>
              </VStack>

              {/* One box, one row per workspace: the letters down the left are the only decoration,
                  and the check says which row the panel will open on. */}
              <VStack
                gap={0}
                hAlign="stretch"
                role="radiogroup"
                aria-label="Default workspace"
                style={{
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-container)',
                  overflow: 'hidden',
                }}
              >
                {workspaces.map((workspace, index) => {
                  const isPicked = workspace.organizationId === defaultWorkspaceId
                  return (
                    <Fragment key={workspace.organizationId}>
                      <HStack
                        gap={3}
                        vAlign="center"
                        width="100%"
                        role="radio"
                        aria-checked={isPicked}
                        tabIndex={0}
                        className="olnk-workspace-row"
                        onClick={() => void makeDefaultWorkspace(workspace.organizationId)}
                        onKeyDown={(event) => {
                          if (event.key !== 'Enter' && event.key !== ' ') return
                          event.preventDefault()
                          void makeDefaultWorkspace(workspace.organizationId)
                        }}
                        style={{
                          padding: 'var(--spacing-3)',
                          cursor: 'pointer',
                          backgroundColor: isPicked
                            ? 'var(--color-background-body)'
                            : 'transparent',
                        }}
                      >
                        <Center
                          style={{
                            width: 28,
                            height: 28,
                            flexShrink: 0,
                            borderRadius: 'var(--radius-container)',
                            backgroundColor: 'var(--color-background-muted)',
                          }}
                        >
                          <Text size="sm" weight="semibold" color="secondary">
                            {workspace.name.slice(0, 1)}
                          </Text>
                        </Center>

                        <StackItem size="fill">
                          <Text weight={isPicked ? 'semibold' : 'medium'} display="block">
                            {workspace.name}
                          </Text>
                        </StackItem>

                        {/* Read only rides along only when another row can create links; said on
                            every row it is the banner above, again. */}
                        <Text type="supporting" size="sm" color="secondary">
                          {ROLE_LABEL[workspace.role]}
                          {workspace.canCreateLinks || !workspaces.some((w) => w.canCreateLinks)
                            ? ''
                            : ' · read only'}
                        </Text>

                        <Center style={{ width: 16 }}>
                          {isPicked ? (
                            <Text size="sm" weight="semibold" color="secondary">
                              ✓
                            </Text>
                          ) : null}
                        </Center>
                      </HStack>
                      {index < workspaces.length - 1 && <Divider />}
                    </Fragment>
                  )
                })}
              </VStack>
            </VStack>
          </Block>
        )}

        <Block>
          <HStack hAlign="between" vAlign="center" gap={3} width="100%">
            <VStack gap={0} hAlign="start">
              <Heading level={2}>Shortcut</Heading>
              <Text type="supporting" color="secondary">
                {shortcut ? `${shortcut} · ` : 'No shortcut set · '}right-click any page
              </Text>
            </VStack>
            <Button
              variant="secondary"
              size="sm"
              label="Change"
              onClick={() => void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })}
            />
          </HStack>
        </Block>
      </VStack>
    </VStack>
  )
}

/** A group on the page. Nothing frames it — a heading and the air around it do the separating. */
function Block({ children }: { children: ReactNode }) {
  return (
    <VStack gap={3} hAlign="stretch">
      {children}
    </VStack>
  )
}

/**
 * Why a connect failed, in words someone can act on.
 *
 * The three cases look alike from here and mean different things: a revoked key, an app too old
 * to have the endpoint the extension needs, and a URL that reaches nothing at all.
 */
function connectFailure(error: unknown): Status {
  if (isUnauthorized(error)) {
    return {
      kind: 'warning',
      message: 'That key was not accepted — it may be revoked. Create a fresh personal key in the app under Settings → Personal keys.',
    }
  }
  if (isMissingRoute(error)) {
    return {
      kind: 'error',
      message:
        'That app has no key endpoint yet — it runs an OpenLink older than this extension needs. Update that app, or point the URL at a newer install.',
    }
  }
  return { kind: 'error', message: errorMessage(error, 'Could not reach the app with that key. Check that the URL is right and the app is up.') }
}

/** What a successful connect says: which key it was, and where it can act. */
function describeConnection(key: ConnectedKey): Status {
  const count = key.workspaces.length
  const name = key.name ? `“${key.name}”` : 'This key'
  if (count === 0) {
    return { kind: 'warning', message: `Connected ${name}, but it reaches no workspace right now.` }
  }
  if (key.kind === 'workspace') {
    return {
      kind: 'warning',
      message: `Connected ${name} — a workspace key, so it only ever reaches ${key.workspaces[0]?.name ?? 'its workspace'}. A personal key follows your own access across workspaces.`,
    }
  }
  return { kind: 'ok', message: `Connected ${name} — ${count} ${count === 1 ? 'workspace' : 'workspaces'}.` }
}
