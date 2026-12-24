# API keys

OpenLink issues two kinds of API key so scripts, CI jobs, browser extensions and other
apps can act on a workspace without a session cookie. The rules below are the contract:
what a key _is_, what it may do, and the handful of things no key can ever do.

For the role ladder these scopes sit on top of, see [workspace roles](roles.md).

## Two kinds of key

Both are built on the Better Auth [API key plugin](https://www.better-auth.com/docs/plugins/api-key)
(`@better-auth/api-key`), configured in `apps/web/src/server/auth/api-keys.ts`. They differ in
**who they act for**, which is the only difference that matters:

|                              | Personal key                                                             | Workspace key                              |
| ---------------------------- | ------------------------------------------------------------------------ | ------------------------------------------ |
| Belongs to                   | a user                                                                   | a workspace                                |
| Acts for                     | its owner                                                                | the workspace itself                       |
| Reaches                      | the workspaces it was granted, up to what its owner can do **right now** | exactly its own workspace                  |
| Managed by                   | its owner, and nobody else                                               | the workspace's owners and admins          |
| Survives its creator leaving | no                                                                       | yes                                        |
| API                          | `/api-keys`                                                              | `/organizations/{organizationId}/api-keys` |

Clients send `Authorization: Bearer sk_…`. `requirePrincipal` verifies the key with
`auth.api.verifyApiKey` and returns a principal shaped like a session, so every handler treats
both credentials the same way.

## A key is a set of scopes, never a role

`API_KEY_SCOPES` lives in
`packages/contracts/src/api-keys/schema.ts` so the server and the dashboard enforce the same list.
A key's effective permission is always the intersection of three things:

1. the scopes it was issued with,
2. what its owner can do at the moment of the request, and
3. the workspaces it was granted.

The third does not apply to a workspace key, which reaches one workspace by construction.

## Why personal keys re-read membership

A personal key deliberately does _not_ carry power of its
own: `effect/access.ts` looks up its owner's live membership on every request. Demote the person and
their keys shrink on the next call; remove them and their keys stop working. Workspace keys skip that
lookup entirely — that is what makes them safe for CI, and why they must be managed by an admin.

## What no key can do

Deleting a workspace and transferring ownership have no scope at all, so they
stay with a signed-in human owner. Keys also cannot mint or manage keys: `requireUserPrincipal` and
`requireWorkspaceKeyManager` reject any key principal outright, so a leaked key cannot issue itself a
wider one. Everything personal — `/me/*`, device sessions, invites addressed to you — is cookie-only.

## Request links

An app can ask for a key instead of telling people to make one. A link such as
`/grant?kind=personal&name=Chrome%20extension&scopes=links%3Aread%2Clinks%3Awrite`
opens a page that shows what is being asked for and creates the key once the person accepts. The
query string _is_ the request, and only `scopes` really matters:

| Parameter | Meaning                                                                                         |
| --------- | ----------------------------------------------------------------------------------------------- |
| `scopes`  | The permissions, comma separated or repeated. Unknown names are ignored and listed on the page. |
| `name`    | What the key should be called; clipped to the 80-character limit.                               |
| `app`     | Who is asking. Shown to the person, never stored on the key.                                    |
| `kind`    | `personal` or `workspace`, `personal` when absent.                                              |

A link says nothing about workspaces, on purpose: an app has no business choosing where a key may go.
Both selectors start empty, and the person accepting picks the workspaces a personal key reaches (or
the one workspace a workspace key belongs to). Nothing in a link grants anything by itself either —
the page applies the same scope and role ceiling the server enforces, so a link can never create a
key wider than the person accepting it. The create dialog offers the same link for whatever is in
the form ("Copy request link"). `parseApiKeyGrant` and `buildApiKeyGrantLink` in
`packages/contracts/src/api-keys/grant-link.ts` are the one implementation both sides use. Without a
`scopes` parameter a link opens an explanation instead of a form.

The link is read **on the server**, in the route's loader (`lib/apikeys/grant-page-fn.ts`): it parses
the query string and loads the caller's workspaces in one server function, so the first paint is the
finished page — permissions, both pickers already holding the person's workspaces, and the button.
No loading state, no second round trip for the options.

## What a key may ask about itself

`GET /api-keys/current` answers what the presented key is
(`kind`), what it may do (`scopes`) and where (`workspaces`). Each workspace comes with the role the
caller holds there _now_ and a `canCreateLinks` verdict, which is the intersection rule applied once
on the server so a client never re-derives the role ladder. It is the only route a key may call about
itself — everything personal (`/me/*`) stays cookie-only — and it mints nothing, so a leaked key gains
no reach from it. A personal key follows its owner's live membership: leave a workspace and it drops
out of the list; a workspace key reports exactly its own workspace, admin-equivalent and never the
owner. It exists because a key-only client has no cookie to read and no other way to learn any of
this: `/organizations` is cookie-only, and `/api-keys` refuses keys outright.

## Other settings

Secrets start with `sk_`; only a hash is stored, and the list shows the first
nine characters (`start`). Names are required, up to 80 characters. The plugin's per-key rate limit
is off (its default is 10 requests a day). `lastRequest` is shown as "last used" and updated on every
authenticated request.

## Plugin endpoints

The plugin also serves `/api/auth/api-key/*`. Those endpoints skip OpenLink's
activity log, so they are switched off with `disabledPaths`; server code still reaches the same
operations through `auth.api.*`.

## Storage

`apikey.referenceId` is polymorphic — a user id or a workspace id, told apart by
`configId` (`default` for personal keys, `workspace` for workspace keys) — so it carries no foreign
key. Deleting a workspace removes its keys through `deleteWorkspaceApiKeys`, and a personal key whose
workspaces no longer exist simply stops matching. Each key's grant is stored in the plugin's own
`permissions` slot as `{"scopes": [...], "workspaces": [...]}`.

## Migration

`0017_user_and_workspace_api_keys.sql` drops the foreign key and deletes the keys
issued under the old workspace-role model: a key now means a set of scopes owned by a user or a
workspace, and those rows carry a role that no longer has a meaning.
