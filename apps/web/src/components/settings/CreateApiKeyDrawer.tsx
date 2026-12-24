import { useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { type } from '#/lib/arktype'
import { Button } from '@astryxdesign/core/Button'
import { MultiSelector } from '@astryxdesign/core/MultiSelector'
import { useClipboard } from '@astryxdesign/core/hooks'
import ResponsiveDetailSheet from '#/components/common/ResponsiveDetailSheet'
import { HStack } from '@astryxdesign/core/HStack'
import { Text } from '@astryxdesign/core/Text'
import { TextInput } from '@astryxdesign/core/TextInput'
import { VStack } from '@astryxdesign/core/VStack'
import ApiKeyScopePicker from '#/components/settings/ApiKeyScopePicker'
import ApiKeySecretField from '#/components/settings/ApiKeySecretField'
import type { WorkspaceChoice } from '#/components/settings/ChangeApiKeyWorkspacesDialog'
import { buildApiKeyGrantLink, type ApiKeyGrantKind, type ApiKeyScope } from '@openlink/contracts'
import { useOpenSession } from '#/hooks/use-open-session'
import { fieldStatus, firstError, requiredText, submitWith } from '#/lib/forms/fields'
import { buildUrl } from '#/lib/url/base-url'

/** Everything a create request carries; a workspace key ignores `workspaces`. */
export type CreateApiKeyInput = {
  name: string
  scopes: ApiKeyScope[]
  workspaces: string[]
}

/** Personal keys only: which workspaces the new key may reach. */
export type CreateApiKeyWorkspaces = {
  choices: WorkspaceChoice[]
  isLoading?: boolean
}

/** The grant a request link hands out, so the drawer can offer the link alongside the form. */
export type ApiKeyRequestLinkTarget = {
  kind: ApiKeyGrantKind
}

type CreateApiKeyDrawerProps = {
  isOpen: boolean
  onOpenChange: (open: boolean) => void
  /** Omitted for workspace keys, which reach the workspace they belong to. */
  workspaces?: CreateApiKeyWorkspaces
  /** Creates the key on the server and resolves with its one-time secret. */
  onCreate: (input: CreateApiKeyInput) => Promise<string>
  /**
   * Set when this page can hand the same grant to an app instead: the drawer then offers a
   * request link built from whatever is in the form. Omitted, no link is offered.
   */
  requestLink?: ApiKeyRequestLinkTarget
}

const atLeastOne = (message: string) =>
  type('string[]').narrow((value, ctx) => value.length > 0 || ctx.reject({ message }))

/** A grant is a name plus scopes; a personal key also names the workspaces it may reach. */
const createApiKeySchema = (needsWorkspaces: boolean) =>
  type({
    name: requiredText('Give the key a name.'),
    scopes: atLeastOne('Choose at least one scope.'),
    workspaces: needsWorkspaces ? atLeastOne('Choose at least one workspace.') : type('string[]'),
  })

export default function CreateApiKeyDrawer(props: CreateApiKeyDrawerProps) {
  const session = useOpenSession(props.isOpen)
  // The form owns the panel: its title and footer depend on reveal mode.
  return <CreateApiKeyForm key={session} {...props} />
}

function CreateApiKeyForm({ isOpen, onOpenChange, workspaces, onCreate, requestLink }: CreateApiKeyDrawerProps) {
  const [createdSecret, setCreatedSecret] = useState<string | null>(null)
  const needsWorkspaces = workspaces != null
  const { copy, isCopied } = useClipboard()

  /** The same grant as a link, so an app can send its own users here. Empty when not offered. */
  const requestLinkFor = (values: { name: string; scopes: ApiKeyScope[]; workspaces: string[] }) =>
    requestLink
      ? buildUrl(
          buildApiKeyGrantLink({
            kind: requestLink.kind,
            name: values.name.trim(),
            scopes: values.scopes,
          }),
        )
      : ''

  const form = useForm({
    defaultValues: {
      name: '',
      scopes: [] as ApiKeyScope[],
      workspaces: [] as string[],
    },
    validators: {
      onSubmit: createApiKeySchema(needsWorkspaces),
      onSubmitAsync: async ({ value }) => {
        try {
          setCreatedSecret(
            await onCreate({
              name: value.name.trim(),
              scopes: value.scopes,
              workspaces: needsWorkspaces ? value.workspaces : [],
            }),
          )
          return undefined
        } catch (e) {
          return e instanceof Error ? e.message : 'Could not create the key.'
        }
      },
    },
  })

  const revealMode = createdSecret != null

  return (
    // Phone: a bottom sheet; desktop: the floating right-side drawer.
    <ResponsiveDetailSheet
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      label="Create API key"
      title={revealMode ? 'Save your API key' : 'Create API key'}
      subtitle={
        revealMode
          ? 'This is the only time the full key is shown.'
          : 'Keys authenticate server-side scripts and integrations.'
      }
      width={440}
      purpose="form"
      hasFooterDivider
      footer={
        <HStack gap={2} hAlign="end" width="100%" wrap="wrap">
          {revealMode ? (
            <Button
              variant="primary"
              size="sm"
              label="Done"
              onClick={() => onOpenChange(false)}
            />
          ) : (
            <>
              <Button
                variant="ghost"
                size="sm"
                label="Cancel"
                onClick={() => onOpenChange(false)}
              />
              <form.Subscribe
                selector={(state) =>
                  [
                    firstError(state.errors),
                    state.isSubmitting,
                    state.values.name.trim() !== '' &&
                      state.values.scopes.length > 0 &&
                      (!needsWorkspaces || state.values.workspaces.length > 0),
                    requestLinkFor(state.values),
                    state.values.scopes.length > 0,
                  ] as const
                }
              >
                {([error, isCreating, isReady, requestLinkHref, hasScopes]) => (
                  <>
                    {error ? (
                      <Text type="supporting" weight="medium" aria-live="polite">
                        {error}
                      </Text>
                    ) : null}
                    {requestLinkHref ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        label={isCopied ? 'Link copied' : 'Copy request link'}
                        isDisabled={!hasScopes}
                        onClick={() => void copy(requestLinkHref)}
                      />
                    ) : null}
                    <Button
                      variant="primary"
                      size="sm"
                      label="Create key"
                      isDisabled={!isReady}
                      isLoading={isCreating}
                      onClick={() => void form.handleSubmit()}
                    />
                  </>
                )}
              </form.Subscribe>
            </>
          )}
        </HStack>
      }
    >
      {revealMode ? (
        <VStack gap={4} hAlign="stretch" width="100%">
          <Text color="secondary" type="supporting">
            Copy the key and store it somewhere secure. You cannot view it
            again after you close this panel.
          </Text>
          <ApiKeySecretField value={createdSecret ?? ''} />
        </VStack>
      ) : (
        <form noValidate onSubmit={submitWith(form)}>
          <VStack gap={6} hAlign="stretch" width="100%">
            <form.Field name="name">
              {(field) => (
                <TextInput
                  label="Name"
                  placeholder="e.g. Production"
                  value={field.state.value}
                  onChange={field.handleChange}
                  description="A label to recognize this key later."
                  status={fieldStatus(field.state.meta.errors)}
                  isRequired
                  hasAutoFocus
                  width="100%"
                />
              )}
            </form.Field>
            <form.Field name="scopes">
              {(field) => (
                <ApiKeyScopePicker
                  value={field.state.value}
                  onChange={field.handleChange}
                  isRequired
                  description="What the key may do. Grouped by the part of the workspace each scope covers."
                  status={fieldStatus(field.state.meta.errors)}
                />
              )}
            </form.Field>
            {workspaces ? (
              <form.Field name="workspaces">
                {(field) => (
                  <MultiSelector
                    label="Workspaces"
                    options={workspaces.choices}
                    value={field.state.value}
                    onChange={field.handleChange}
                    placeholder="Choose workspaces"
                    emptyText="You do not belong to any workspace yet."
                    description="Which workspaces the key may reach. This is fixed when the key is created."
                    isLoading={workspaces.isLoading}
                    status={fieldStatus(field.state.meta.errors)}
                    size="sm"
                    width="100%"
                  />
                )}
              </form.Field>
            ) : null}
          </VStack>
        </form>
      )}
    </ResponsiveDetailSheet>
  )
}
