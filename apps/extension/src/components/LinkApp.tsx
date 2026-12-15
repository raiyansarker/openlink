import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { Heading } from '@astryxdesign/core/Heading'
import { HStack } from '@astryxdesign/core/HStack'
import { Icon } from '@astryxdesign/core/Icon'
import { IconButton } from '@astryxdesign/core/IconButton'
import { Link } from '@astryxdesign/core/Link'
import { List, ListItem } from '@astryxdesign/core/List'
import { Selector } from '@astryxdesign/core/Selector'
import { Skeleton } from '@astryxdesign/core/Skeleton'
import { Text } from '@astryxdesign/core/Text'
import { TextInput } from '@astryxdesign/core/TextInput'
import { VStack } from '@astryxdesign/core/VStack'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'

import { createClient, errorMessage, isUnauthorized, type OpenLinkClient } from '../lib/client'
import { clearCache, loadCache, saveCache, type LinkCache } from '../lib/cache'
import {
  DEFAULT_DOMAIN_VALUE,
  buildDomainOptions,
  defaultDomainId,
  type Domain,
} from '../lib/domains'
import { extensionKeyRequestUrl } from '../lib/grant'
import {
  appOrigin,
  loadSettings,
  personalKeysUrl,
  pickWorkspace,
  updateSettings,
  type ConnectedKey,
  type KeyWorkspace,
} from '../lib/settings'
import FolderPicker, { ROOT, folderPath, type Folder } from './FolderPicker'
import { CheckIcon, ChevronRightIcon, CloseIcon, CopyIcon, SettingsIcon } from './icons'

/** A custom domain, as both the picker and the short-URL builder need it. */
export type { Domain } from '../lib/domains'
export type RecentLink = { id: string; slug: string; title?: string; domainId: string | null; destinationUrl: string }

const LOGO_URL = chrome.runtime.getURL('images/icon-48.png')

type Session =
  | { state: 'loading' }
  /** No API key connected: the extension has nothing to act with. */
  | { state: 'no-key'; origin: string }
  /** A key, but it reaches no workspace — granted workspaces left, or every membership did. */
  | { state: 'no-access'; origin: string }
  | {
      state: 'ready'
      origin: string
      /** Every workspace this key reaches right now, with the role it holds in each. */
      workspaces: KeyWorkspace[]
      organizationId: string
      initial?: LinkCache
      /** The connected key: what it is, and the secret every request carries. */
      key: ConnectedKey
    }

export type LinkAppProps = {
  /** The page being shortened: the active tab, or the page the shortcut was pressed on. */
  initialUrl: string
  initialTitle: string
  /** Set when shown over a page; adds a close button. */
  onClose?: () => void
  /**
   * Called once a link has been created *and* copied. Surfaces that should get out of the way
   * pass it; ones that are also the confirmation do not.
   */
  onCreated?: () => void
}

/** Shorten a page: pick workspace, folder and domain, then create. Used by the popup and the page overlay. */
export default function LinkApp(props: LinkAppProps) {
  const [session, setSession] = useState<Session>({ state: 'loading' })
  // Serializes loads: only the newest run may set the session, so a stale
  // in-flight refresh can never overwrite a fresher result.
  const loadSeq = useRef(0)

  const load = useCallback(async () => {
    const seq = ++loadSeq.current
    const apply = (next: Session) => {
      if (seq === loadSeq.current) setSession(next)
    }
    const saved = await loadSettings()
    if (seq !== loadSeq.current) return
    // The app is the hosted one unless the person saved their own.
    const origin = appOrigin(saved)
    if (!saved.connectedKey) return apply({ state: 'no-key', origin })
    // API-key mode, the only mode: the key says which workspaces it reaches,
    // so the panel paints from the last verification and re-verifies quietly.
    const key = saved.connectedKey
    const workspace = pickWorkspace(key, saved.activeOrganizationId)
    if (!workspace) return apply({ state: 'no-access', origin })
    const cache = await loadCache()
    if (seq !== loadSeq.current) return
    apply({
      state: 'ready',
      origin,
      workspaces: key.workspaces,
      organizationId: workspace.organizationId,
      key,
      // Only paint a cache from this app's copy of this workspace: ids do not travel between apps.
      ...(cache && cache.origin === origin && cache.organizationId === workspace.organizationId
        ? { initial: cache }
        : {}),
    })
    try {
      const info = await createClient(origin, key.apiKey).apiKeys.getCurrentApiKey()
      if (seq !== loadSeq.current) return
      // Workspaces come back as the key reaches them now: a granted workspace the
      // owner has left drops out, and a demotion takes `canCreateLinks` with it.
      const workspaces: KeyWorkspace[] = info.workspaces.map((each) => ({
        organizationId: each.id,
        name: each.name,
        slug: each.slug,
        role: each.role,
        canCreateLinks: each.canCreateLinks,
      }))
      const changed =
        workspaces.length !== key.workspaces.length ||
        workspaces.some((each, index) => {
          const known = key.workspaces[index]
          return (
            !known ||
            known.organizationId !== each.organizationId ||
            known.name !== each.name ||
            known.slug !== each.slug ||
            known.role !== each.role ||
            known.canCreateLinks !== each.canCreateLinks
          )
        }) ||
        info.name !== key.name ||
        info.scopes.length !== key.scopes.length ||
        info.scopes.some((scope, index) => scope !== key.scopes[index])
      if (!changed) return

      const refreshed: ConnectedKey = {
        ...key,
        name: info.name,
        scopes: info.scopes,
        workspaces,
        verifiedAt: Date.now(),
      }
      await updateSettings((current) => {
        // Keep remembering a workspace that is still reachable; otherwise take the first.
        const next = pickWorkspace(refreshed, current.activeOrganizationId)
        return {
          ...current,
          connectedKey: refreshed,
          ...(next ? { activeOrganizationId: next.organizationId } : {}),
        }
      })
      return
    } catch (e) {
      if (seq !== loadSeq.current) return
      // Unreachable for now: keep the painted state; the server stays the judge.
      if (!isUnauthorized(e)) return
      // Rejected (revoked or rotated): drop the key and say so — the settings
      // change restarts this load, landing on the no-key panel.
      void clearCache()
      await updateSettings((current) => ({ ...current, connectedKey: undefined }))
      return apply({ state: 'no-key', origin })
    }
  }, [])

  useEffect(() => {
    void load()
    // Origin changes made in settings show up without reopening. Only settings:
    // the panel writes its own cache to storage, which must not wake it.
    const onChange = (changes: Record<string, unknown>, area: string) => {
      if (area === 'local' && 'settings' in changes) void load()
    }
    chrome.storage.onChanged.addListener(onChange)
    return () => chrome.storage.onChanged.removeListener(onChange)
  }, [load])

  async function selectWorkspace(organizationId: string) {
    if (session.state !== 'ready') return
    setSession({ ...session, organizationId })
    await updateSettings((current) => ({ ...current, activeOrganizationId: organizationId }))
  }

  switch (session.state) {
    case 'loading':
      return (
        <Panel onClose={props.onClose}>
          <VStack gap={3} hAlign="stretch" width="100%">
            <Skeleton height={32} radius="rounded" width="100%" />
            <Skeleton height={18} radius="rounded" width="45%" />
            <Skeleton height={18} radius="rounded" width="70%" />
            <Skeleton height={32} radius="rounded" width="40%" />
          </VStack>
        </Panel>
      )
    case 'no-key':
      return (
        <Panel onClose={props.onClose}>
          <Text type="supporting">
            The extension acts through a personal API key, and none is connected yet. Create one for it — the link
            asks for exactly the permissions the extension uses — then paste it into settings.
          </Text>
          <VStack gap={2} hAlign="stretch" width="100%">
            <Button variant="primary" size="lg" label="Open settings" onClick={() => void chrome.runtime.openOptionsPage()} />
            <Link href={extensionKeyRequestUrl(session.origin)} isExternalLink type="supporting" isStandalone>
              Create a personal key for the extension
            </Link>
          </VStack>
        </Panel>
      )
    case 'no-access':
      return (
        <Panel onClose={props.onClose}>
          <Banner
            status="warning"
            title="This key reaches no workspace"
            description="It was granted workspaces you no longer belong to. Grant it one you are in, or connect a fresh personal key."
          />
          <VStack gap={2} hAlign="stretch" width="100%">
            <Button variant="primary" size="lg" label="Open settings" onClick={() => void chrome.runtime.openOptionsPage()} />
            <HStack gap={4} vAlign="center" width="100%" wrap="wrap">
              <Link href={personalKeysUrl(session.origin)} isExternalLink type="supporting">
                Manage personal keys
              </Link>
              <Link href={extensionKeyRequestUrl(session.origin)} isExternalLink type="supporting">
                Create a fresh one
              </Link>
            </HStack>
          </VStack>
        </Panel>
      )
    case 'ready': {
      const workspace = session.workspaces.find((w) => w.organizationId === session.organizationId)!
      return (
        <Shortener
          // A new workspace starts a fresh form, still aimed at the current page.
          key={session.organizationId}
          {...props}
          origin={session.origin}
          workspaces={session.workspaces}
          workspace={workspace}
          apiKey={session.key.apiKey}
          {...(session.initial ? { initial: session.initial } : {})}
          onSelectWorkspace={(id) => void selectWorkspace(id)}
        />
      )
    }
  }
}

function Header({ onClose }: { onClose?: () => void }) {
  return (
    <HStack hAlign="between" vAlign="center" gap={3} width="100%">
      <HStack gap={2} vAlign="center">
        <img src={LOGO_URL} alt="" width={24} height={24} />
        <Heading level={3}>OpenLink</Heading>
      </HStack>
      <HStack gap={1} vAlign="center">
        <IconButton
          variant="ghost"
          size="sm"
          icon={<Icon icon={SettingsIcon} />}
          label="Settings"
          tooltip="Settings"
          onClick={() => void chrome.runtime.openOptionsPage()}
        />
        {onClose && <IconButton variant="ghost" size="sm" icon={<Icon icon={CloseIcon} />} label="Close" tooltip="Close" onClick={onClose} />}
      </HStack>
    </HStack>
  )
}

/** The card: header and content; the page body carries the surface color,
 * so short states are exactly as tall as their content, nothing more. */
function Panel({ children, footer, onClose }: { children?: ReactNode; footer?: ReactNode; onClose?: (() => void) | undefined }) {
  return (
    <VStack gap={0} hAlign="stretch" width="100%" style={{ background: 'var(--color-background-surface)' }}>
      <VStack gap={4} hAlign="stretch" width="100%" padding={4}>
        <Header {...(onClose ? { onClose } : {})} />
        {children}
      </VStack>
      {footer}
    </VStack>
  )
}

function Shortener({
  origin,
  workspaces,
  workspace,
  initial,
  apiKey,
  onSelectWorkspace,
  initialUrl,
  initialTitle,
  onClose,
  onCreated,
}: LinkAppProps & {
  origin: string
  workspaces: KeyWorkspace[]
  workspace: KeyWorkspace
  /** Last shown state for this workspace; lets the form paint instantly. */
  initial?: LinkCache
  /** The connected key; requests act as this key's workspace. */
  apiKey: string
  onSelectWorkspace: (id: string) => void
}) {
  const { organizationId } = workspace
  const client = useMemo(() => createClient(origin, apiKey), [origin, apiKey])

  const [view, setView] = useState<'form' | 'folders'>('form')
  const [destinationUrl, setDestinationUrl] = useState(initialUrl)
  const [title, setTitle] = useState(initialTitle)
  const [slug, setSlug] = useState('')
  const [tags, setTags] = useState('')
  const [folderId, setFolderId] = useState(ROOT)
  const cachedDomains = initial?.organizationId === organizationId ? initial.domains : []
  const [domains, setDomains] = useState<Domain[]>(cachedDomains)
  // Same rule as the dashboard: the first ready custom domain, or the app's own host.
  const [domainId, setDomainId] = useState(() => defaultDomainId(cachedDomains) ?? DEFAULT_DOMAIN_VALUE)
  // Domains arrive after mount, so seed the choice once — unless the person already made one.
  const domainChosen = useRef(false)
  const [folders, setFolders] = useState<Folder[]>(initial?.organizationId === organizationId ? initial.folders : [])
  const [recent, setRecent] = useState<RecentLink[]>(initial?.organizationId === organizationId ? initial.recent : [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  // Kept in a ref so a workspaces update never re-runs the detail fetch.
  const workspacesRef = useRef(workspaces)
  workspacesRef.current = workspaces
  // Fresh-enough cache means an open costs no network at all.
  const [skipsRefresh] = useState(() => (initial ? Date.now() - initial.savedAt < 30_000 : false))

  // The shortcut (or popup) always aims at the page it was opened on.
  useEffect(() => {
    setDestinationUrl(initialUrl)
    setTitle(initialTitle)
  }, [initialUrl, initialTitle])

  const shortUrlFor = useCallback(
    (linkSlug: string, linkDomainId: string | null) => {
      const domain = linkDomainId ? domains.find((d) => d.id === linkDomainId) : undefined
      return domain ? `https://${domain.hostname}/${linkSlug}` : `${origin}/${linkSlug}`
    },
    [domains, origin],
  )

  /** The picker's sentinel means "the app's own host", which the API spells as no domain at all. */
  const chosenDomainId = domainId === DEFAULT_DOMAIN_VALUE ? null : domainId
  /** Just the host the link will land on, for the line under the back-half. */
  const chosenDomainHost = chosenDomainId
    ? (domains.find((d) => d.id === chosenDomainId)?.hostname ?? hostOf(origin))
    : hostOf(origin)

  // Domains arrive after the panel paints. Seed the dashboard's default once, and never over a
  // choice the person has already made.
  useEffect(() => {
    if (domainChosen.current) return
    const preferred = defaultDomainId(domains)
    if (!preferred) return
    setDomainId((current) => (current === DEFAULT_DOMAIN_VALUE ? preferred : current))
  }, [domains])

  const refreshRecent = useCallback(
    async (api: OpenLinkClient) => {
      const { items } = await api.links.listOrganizationLinks({ params: { organizationId }, query: { limit: '2' } })
      return items
    },
    [organizationId],
  )

  useEffect(() => {
    // Details arrive together (or not at all): the form never pops in bit by bit.
    if (skipsRefresh) return
    let alive = true
    void Promise.all([
      client.domains.listDomains({ params: { organizationId } }).then(({ items }) => items, () => undefined),
      client.folders.listFolders({ params: { organizationId } }).then(({ items }) => items, () => undefined),
      refreshRecent(client).catch(() => undefined),
    ]).then(([freshDomains, freshFolders, freshRecent]) => {
      if (!alive || freshDomains === undefined) return
      setDomains(freshDomains)
      setFolders(freshFolders ?? [])
      setRecent(freshRecent ?? [])
      void saveCache({
        origin,
        organizationId,
        workspaces: workspacesRef.current,
        domains: freshDomains,
        folders: freshFolders ?? [],
        recent: freshRecent ?? [],
        savedAt: Date.now(),
      })
    })
    return () => {
      alive = false
    }
    // The cache saved by the last refresh feeds the next paint via `initial`.
  }, [client, organizationId, origin, refreshRecent, skipsRefresh])

  async function refreshRecentQuietly() {
    try {
      const items = await refreshRecent(client)
      setRecent(items)
      void saveCache({ origin, organizationId, workspaces, domains, folders, recent: items, savedAt: Date.now() })
    } catch {
      // The link was created; a failed re-listing is not worth an error.
    }
  }

  async function createFolder(name: string, parentId: string): Promise<Folder> {
    try {
      const folder = await client.folders.createFolder({
        params: { organizationId },
        body: { name, ...(parentId ? { parentId } : {}) },
      })
      setFolders((current) => [...current, folder])
      return folder
    } catch (e) {
      throw new Error(errorMessage(e, 'Could not create the folder.'))
    }
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setCreated(null)
    try {
      const tagList = tags.split(',').map((t) => t.trim()).filter(Boolean)
      const link = await client.links.createWorkspaceLink({
        params: { organizationId },
        body: {
          destinationUrl: destinationUrl.trim(),
          ...(title.trim() ? { title: title.trim() } : {}),
          ...(slug.trim() ? { slug: slug.trim() } : {}),
          ...(chosenDomainId ? { domainId: chosenDomainId } : {}),
          ...(folderId ? { folderId } : {}),
          ...(tagList.length ? { tags: tagList } : {}),
        },
      })
      const url = shortUrlFor(link.slug, link.domainId)
      setCreated(url)
      setSlug('')
      // Only close when the URL actually reached the clipboard: otherwise the panel is the only
      // copy of it. The refresh runs first so the next open already knows about this link.
      const copied = await copy(url).then(() => true).catch(() => false)
      await refreshRecentQuietly()
      if (copied) onCreated?.()
    } catch (e) {
      setError(
        isUnauthorized(e)
          ? 'The API key was not accepted — it may have been revoked. Connect again in settings.'
          : errorMessage(e, 'Could not create the link.'),
      )
      // A rejected key removes itself and routes the panel to the no-key state.
      if (isUnauthorized(e)) {
        void clearCache()
        await updateSettings((current) => ({ ...current, connectedKey: undefined }))
      }
    } finally {
      setBusy(false)
    }
  }

  async function copy(url: string) {
    await navigator.clipboard.writeText(url)
    setCopied(url)
  }

  if (view === 'folders') {
    return (
      <Panel onClose={onClose}>
        <FolderPicker
          folders={folders}
          selected={folderId}
          onCreate={createFolder}
          onBack={() => setView('form')}
          onSelect={(id) => {
            setFolderId(id)
            setView('form')
          }}
        />
      </Panel>
    )
  }

  return (
    <Panel
      onClose={onClose}
      footer={
        recent.length > 0 ? (
          <RecentLinks
            links={recent}
            shortUrlFor={shortUrlFor}
            linkPage={(id) => `${origin}/w/${workspace.slug}/links/${id}`}
            copied={copied}
            onCopy={(url) => void copy(url)}
          />
        ) : null
      }
    >
      <form onSubmit={onSubmit}>
        <VStack gap={3} hAlign="stretch" width="100%">
          {!workspace.canCreateLinks && (
            <Banner
              status="warning"
              title="This key cannot create links here"
              description={`It needs the Links: write scope, and a member role or higher in ${workspace.name}. Everything else still works.`}
            />
          )}
          <Selector
            label="Workspace"
            value={organizationId}
            onChange={onSelectWorkspace}
            options={workspaces.map((w) => ({
              value: w.organizationId,
              label: w.name,
              description: w.canCreateLinks ? `${w.role} · can create links` : `${w.role} · read only`,
            }))}
          />
          <TextInput label="Destination URL" type="url" value={destinationUrl} onChange={setDestinationUrl} width="100%" isRequired />
          <TextInput label="Title" value={title} onChange={setTitle} width="100%" isOptional />

          <VStack gap={1} hAlign="stretch">
            <Text type="label">Folder</Text>
            <Button
              variant="secondary"
              width="100%"
              label={folderPath(folders, folderId)}
              endContent={<Icon icon={ChevronRightIcon} size="sm" color="secondary" />}
              onClick={() => setView('folders')}
            />
          </VStack>

          {domains.length > 0 && (
            <Selector
              label="Domain"
              value={domainId}
              onChange={(value) => {
                domainChosen.current = true
                setDomainId(value)
              }}
              options={buildDomainOptions(domains, hostOf(origin))}
            />
          )}
          <VStack gap={1} hAlign="stretch">
            <TextInput label="Back-half" placeholder="auto-generated" value={slug} onChange={setSlug} width="100%" isOptional />
            <HStack gap={2} vAlign="center" width="100%">
              <Text type="supporting" size="sm" color="secondary">
                Preview
              </Text>
              <Text type="code" size="sm" maxLines={1}>
                {`${chosenDomainHost}/${slug.trim() || '…'}`}
              </Text>
            </HStack>
          </VStack>
          <TextInput label="Tags" placeholder="launch, docs" value={tags} onChange={setTags} width="100%" isOptional />

          <Button
            type="submit"
            variant="primary"
            size="lg"
            label="Create short link"
            width="100%"
            isLoading={busy}
            isDisabled={!workspace.canCreateLinks}
          />
        </VStack>
      </form>

      {error && <Banner status="error" title={error} />}
      {created && <Banner status="success" title={copied === created ? 'Created and copied' : 'Created'} description={created} />}
    </Panel>
  )
}

/** Edge-to-edge rows: the whole row opens the link in the app, and a copy button fades in on hover. */
function RecentLinks({
  links,
  shortUrlFor,
  linkPage,
  copied,
  onCopy,
}: {
  links: RecentLink[]
  shortUrlFor: (slug: string, domainId: string | null) => string
  linkPage: (id: string) => string
  copied: string | null
  onCopy: (url: string) => void
}) {
  const [hovered, setHovered] = useState<string | null>(null)

  return (
    <VStack gap={1} hAlign="stretch" width="100%" paddingBlockEnd={2}>
      <Text type="label" color="secondary" style={{ paddingInline: 'var(--spacing-4)' }}>
        Recent links
      </Text>
      <List density="compact">
        {links.map((link) => {
          const url = shortUrlFor(link.slug, link.domainId)
          const short = url.replace(/^https?:\/\//, '')
          const isCopied = copied === url
          const visible = hovered === link.id || isCopied
          return (
            <ListItem
              key={link.id}
              href={linkPage(link.id)}
              target="_blank"
              // The title says what it is; the short link is what gets shared.
              label={link.title?.trim() || short}
              description={link.title?.trim() ? short : hostOf(link.destinationUrl)}
              onMouseEnter={() => setHovered(link.id)}
              onMouseLeave={() => setHovered((current) => (current === link.id ? null : current))}
              onFocus={() => setHovered(link.id)}
              style={{ borderRadius: 0, paddingInline: 'var(--spacing-4)', transition: 'background-color 150ms ease' }}
              endContent={
                <IconButton
                  variant="ghost"
                  size="sm"
                  icon={<Icon icon={isCopied ? CheckIcon : CopyIcon} />}
                  label={isCopied ? 'Copied' : 'Copy short link'}
                  tooltip={isCopied ? 'Copied' : 'Copy'}
                  onClick={(event) => {
                    event.preventDefault()
                    event.stopPropagation()
                    onCopy(url)
                  }}
                  style={{ opacity: visible ? 1 : 0, transition: 'opacity 150ms ease' }}
                />
              }
            />
          )
        })}
      </List>
    </VStack>
  )
}

function hostOf(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}
