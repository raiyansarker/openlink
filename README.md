<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/logo-light.svg">
    <img src="apps/web/public/logo-dark.svg" alt="OpenLink logo" width="96" height="96">
  </picture>
</p>

<h1 align="center">OpenLink</h1>

OpenLink is a **link shortener and redirect platform** built for [Cloudflare Workers](https://developers.cloudflare.com/workers/). Organizations manage custom domains, create rich short links (scheduling, passwords, UTM, fallbacks), and expose a versioned HTTP API from a single Worker that handles both SSR and API traffic.

This repository is a [Turborepo](https://turborepo.dev) monorepo managed with [Bun](https://bun.sh).

## Features

- **Organizations & invites** — create orgs behind invite tokens; members join via accept-invite flow
- **Custom domains** — attach hostnames per org ([`@opencoredev/domain-sdk`](https://domain-sdk.dev)); memory provider locally, Cloudflare SaaS in production
- **Links** — slugs, aliases, schedules, click limits, optional password protection, expired/fallback destinations, tags, and UTM parameters
- **Auth** — email + password via [Better Auth](https://www.better-auth.com) (social / magic link planned)
- **Contract-first API** — [oRPC](https://orpc.dev) OpenAPI contracts in TypeScript with [ArkType](https://arktype.io); live spec at `GET /api/v1/openapi.json` and interactive docs at `/api/docs`
- **Edge data** — [Drizzle ORM](https://orm.drizzle.team) on Cloudflare **D1** with checked-in migrations

## Requirements

| Tool   | Version                          |
|--------|----------------------------------|
| Bun    | 1.4.4 (see `package.json`)       |
| Node   | ≥ 24 (for tooling compatibility) |

## Quick start

```sh
bun install
cp apps/web/.dev.vars.example apps/web/.dev.vars   # set BETTER_AUTH_SECRET
cd apps/web
bun run check-types                                  # wrangler types + tsc
bun run db:migrate:local
cd ../..
bun run dev --filter=web
```

The web app listens on **port 3000**. Sign up, then create your first workspace.

| Resource            | URL                          |
|---------------------|------------------------------|
| OpenAPI JSON        | http://localhost:3000/api/v1/openapi.json |
| API docs (Stoplight)| http://localhost:3000/api/docs |

## Browser extension

`apps/extension` shortens the page you are on from the toolbar, a keyboard shortcut, or the
right-click menu. It is a **key-only client**: it talks to the app with a personal API key and never
reads your cookies, so it works without being signed in and only ever reaches what that key reaches.

Two ways in: **download a release**, or build it yourself. Nothing needs to be compiled to use it.

**Download** — from [Releases](https://github.com/raiyansarker/openlink/releases?q=extension), take
`openlink-<version>-chromium.zip` for Chrome, Edge and Brave, or `openlink-<version>-firefox.zip` for
Firefox, and unzip it somewhere permanent.

**Build** —

```sh
bun install
bun run --cwd apps/extension package          # → dist/openlink-<version>-chromium.zip
bun run --cwd apps/extension package:firefox  # → dist/openlink-<version>-firefox.zip
```

Either way you end up with a folder holding `manifest.json`, and the browser loads the extension from
that folder — delete it and the extension is gone. Point the browser at it:

| Browser | Load it |
|---|---|
| Chrome, Edge, Brave | `chrome://extensions` → turn on **Developer mode** → **Load unpacked** → pick that folder |
| Firefox | `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** → pick `manifest.json` inside it |

Neither browser ships this in its store yet, so both routes are "load unpacked": Chrome will not
auto-update, and Firefox drops the extension when it closes unless the build is signed.

Then open the extension's **Options** and connect a personal key: the page links to the app's
`/grant` route, which asks for exactly the five scopes the extension uses. It defaults to
`https://olnk.tech`; set **App** first for a self-hosted install.

Scopes, permissions, the shortcut and troubleshooting are in
[`apps/extension/README.md`](apps/extension/README.md).

## Monorepo layout

```
openlink/
├── apps/
│   ├── extension/           # Browser extension for Chrome and Firefox (a key-only client)
│   └── web/                 # TanStack Start app on Cloudflare Workers (API + app shell)
└── packages/
    ├── contracts/           # oRPC OpenAPI contract + ArkType schemas (shared with clients)
    ├── db/                  # Drizzle schema and D1 migrations
    ├── domain/              # Domain SDK client (memory | cloudflare)
    └── typescript-config/   # Shared TS configs
```

### API surface (contract packages)

Contracts live under `packages/contracts/src/` and are composed in `contract.ts`:

| Area            | Tags / scope                                      |
|-----------------|---------------------------------------------------|
| `system`        | Health, metadata                                  |
| `auth`          | Sign-up, sign-in, session                         |
| `organizations` | Orgs, members, invites, ownership transfer        |
| `domains`       | Custom domains per org                            |
| `folders`       | Nested link folders (rename, move, delete modes)  |
| `links`         | CRUD per domain, workspace search, bulk move/tag/delete, history |
| `comments`      | Link comment threads and reactions                |
| `activity`      | Workspace audit feed (also powers link history)   |
| `apiKeys`       | API keys, personal and workspace (`Authorization: Bearer sk_…`) |

Short links resolve at `/{slug}` on any active custom domain (redirect, password gate, expiry/fallback, click limits).

The Worker implements the contract with `implement(contract)` and an [OpenAPI handler](https://orpc.dev/docs/openapi/openapi-handler). Business logic uses [**Effect**](https://effect.website) in `apps/web/src/server/effect/`; contracts stay Effect-free so frontends can import types only.

## Commands

From the repository root:

```sh
bun run dev            # all apps (web → :3000)
bun run build
bun run test
bun run check-types
bun run lint
bun run format         # Prettier on ts, tsx, md
```

Web-only, extension or database:

```sh
bun run dev --filter=web
bun run --cwd apps/extension dev          # watch build, no browser
bun run --cwd apps/extension dev:browser  # watch build, opens the browser
bun run --cwd apps/extension build:firefox
cd apps/web && bun run db:migrate:local
cd apps/web && bun run deploy    # build + wrangler deploy (Cloudflare auth required)
```

## Local development notes

### Environment

- Copy `apps/web/.dev.vars.example` → `apps/web/.dev.vars` and set a strong `BETTER_AUTH_SECRET` (e.g. `openssl rand -base64 32`).
- `.dev.vars` sets `DOMAIN_PROVIDER=memory` for local dev so domain verification stays in-process.
- `worker-configuration.d.ts` is generated by `wrangler types` and is gitignored; `bun run check-types` in `apps/web` runs types generation before `tsc`.

### Custom domains in dev vs production

With `DOMAIN_PROVIDER=memory`, hostname verification uses the in-memory Domain SDK adapter—no Cloudflare API calls. To exercise real SaaS hostnames, set `DOMAIN_PROVIDER=cloudflare` and add `CF_API_TOKEN`, `CF_ZONE_ID`, `CF_SAAS_CNAME_TARGET`, and `CF_SAAS_CUSTOM_ORIGIN` in `.dev.vars`.

Certificates validate over HTTP: Cloudflare fetches the challenge from the custom hostname's origin, so a customer adds no `_acme-challenge` TXT record. The method is applied when a custom hostname is created — an existing domain keeps the one it was created with, since the SDK has no update call, so changing it means removing and re-adding the domain (which restarts validation).

### Workspace roles

| Role   | Read workspace data | Manage links | Manage domains and invitations |
| ------ | ------------------- | ------------ | ------------------------------ |
| Owner  | Yes                 | Yes          | Yes                            |
| Admin  | Yes                 | Yes          | Yes                            |
| Member | Yes                 | Yes          | No                             |
| Viewer | Yes                 | No           | No                             |

New workspace creators receive the `owner` role. Invitations can grant `admin`,
`member`, or `viewer`, never ownership. Ownership transfer and member-role
management are not exposed yet.

Apply database migrations before deploying the expanded role contract. Migration
`0001_workspace_owners.sql` promotes the earliest-joined admin in each existing
workspace to owner (membership ID breaks ties), unless an owner already exists.
This is a deterministic backfill, not proof of who originally created a workspace;
review legacy ownership assignments before applying it in production. Workspaces
without an admin are left unchanged and require manual ownership recovery.
The role enum expansion itself needs no SQLite column change: roles are stored as
text. Members can no longer add domains or refresh domain verification; those
operations now require an owner or admin.

### API keys

Two kinds of key, both built on the Better Auth [API key plugin](https://www.better-auth.com/docs/plugins/api-key)
(`@better-auth/api-key`), configured in `apps/web/src/server/auth/api-keys.ts`. They differ in
**who they act for**, which is the only difference that matters:

|  | Personal key | Workspace key |
|---|---|---|
| Belongs to | a user | a workspace |
| Acts for | its owner | the workspace itself |
| Reaches | the workspaces it was granted, up to what its owner can do **right now** | exactly its own workspace |
| Managed by | its owner, and nobody else | the workspace's owners and admins |
| Survives its creator leaving | no | yes |
| API | `/api-keys` | `/organizations/{organizationId}/api-keys` |

Clients send `Authorization: Bearer sk_…`. `requirePrincipal` verifies the key with
`auth.api.verifyApiKey` and returns a principal shaped like a session, so every handler treats
both credentials the same way.

**A key is a set of scopes, never a role.** `API_KEY_SCOPES` lives in
`packages/contracts/src/api-keys/schema.ts` so the server and the dashboard enforce the same list.
A key's effective permission is always the intersection of three things:

1. the scopes it was issued with,
2. what its owner can do at the moment of the request, and
3. the workspaces it was granted.

The third does not apply to a workspace key, which reaches one workspace by construction.

**Why personal keys re-read membership.** A personal key deliberately does *not* carry power of its
own: `effect/access.ts` looks up its owner's live membership on every request. Demote the person and
their keys shrink on the next call; remove them and their keys stop working. Workspace keys skip that
lookup entirely — that is what makes them safe for CI, and why they must be managed by an admin.

**What no key can do.** Deleting a workspace and transferring ownership have no scope at all, so they
stay with a signed-in human owner. Keys also cannot mint or manage keys: `requireUserPrincipal` and
`requireWorkspaceKeyManager` reject any key principal outright, so a leaked key cannot issue itself a
wider one. Everything personal — `/me/*`, device sessions, invites addressed to you — is cookie-only.

**Request links.** An app can ask for a key instead of telling people to make one. A link such as
`/grant?kind=personal&name=Chrome%20extension&scopes=links%3Aread%2Clinks%3Awrite`
opens a page that shows what is being asked for and creates the key once the person accepts. The
query string *is* the request, and only `scopes` really matters:

| Parameter | Meaning |
|---|---|
| `scopes` | The permissions, comma separated or repeated. Unknown names are ignored and listed on the page. |
| `name` | What the key should be called; clipped to the 80-character limit. |
| `app` | Who is asking. Shown to the person, never stored on the key. |
| `kind` | `personal` or `workspace`, `personal` when absent. |

A link says nothing about workspaces, on purpose: an app has no business choosing where a key may go.
Both selectors start empty, and the person accepting picks the workspaces a personal key reaches (or
the one workspace a workspace key belongs to). Nothing in a link grants anything by itself either —
the page applies the same scope and role ceiling the server enforces, so a link can never create a
key wider than the person accepting it. The create dialog offers the same link for whatever is in
the form ("Copy request link"). `parseApiKeyGrant` and `buildApiKeyGrantLink` in
`packages/contracts/src/api-keys/grant-link.ts` are the one implementation both sides use. Without a
`scopes` parameter a link opens an explanation instead of a form. The browser extension hands out one
of these: its connect page and its empty panels build the link with `buildApiKeyGrantLink` for the
five scopes the panels exercise, so a person creates exactly the key the extension needs and still
picks the workspaces it may reach.

The link is read **on the server**, in the route's loader (`lib/apikeys/grant-page-fn.ts`): it parses
the query string and loads the caller's workspaces in one server function, so the first paint is the
finished page — permissions, both pickers already holding the person's workspaces, and the button.
No loading state, no second round trip for the options.

**What a key may ask about itself.** `GET /api-keys/current` answers what the presented key is
(`kind`), what it may do (`scopes`) and where (`workspaces`). Each workspace comes with the role the
caller holds there *now* and a `canCreateLinks` verdict, which is the intersection rule applied once
on the server so a client never re-derives the role ladder. It is the only route a key may call about
itself — everything personal (`/me/*`) stays cookie-only — and it mints nothing, so a leaked key gains
no reach from it. A personal key follows its owner's live membership: leave a workspace and it drops
out of the list; a workspace key reports exactly its own workspace, admin-equivalent and never the
owner. It exists because a key-only client has no cookie to read and no other way to learn any of
this: `/organizations` is cookie-only, and `/api-keys` refuses keys outright. The browser extension
(`apps/extension`) lives on it: connect a **personal** key, and the panel offers exactly the workspaces
that key reaches, greying out link creation where `canCreateLinks` is false. It talks to
`https://olnk.tech` unless a self-hosted URL is saved, so a fresh install only needs the key. Install
and connect it as described in [`apps/extension/README.md`](apps/extension/README.md).

**Other settings.** Secrets start with `sk_`; only a hash is stored, and the list shows the first
nine characters (`start`). Names are required, up to 80 characters. The plugin's per-key rate limit
is off (its default is 10 requests a day). `lastRequest` is shown as "last used" and updated on every
authenticated request.

**Plugin endpoints.** The plugin also serves `/api/auth/api-key/*`. Those endpoints skip OpenLink's
activity log, so they are switched off with `disabledPaths`; server code still reaches the same
operations through `auth.api.*`.

**Storage.** `apikey.referenceId` is polymorphic — a user id or a workspace id, told apart by
`configId` (`default` for personal keys, `workspace` for workspace keys) — so it carries no foreign
key. Deleting a workspace removes its keys through `deleteWorkspaceApiKeys`, and a personal key whose
workspaces no longer exist simply stops matching. Each key's grant is stored in the plugin's own
`permissions` slot as `{"scopes": [...], "workspaces": [...]}`.

**Migration.** `0017_user_and_workspace_api_keys.sql` drops the foreign key and deletes the keys
issued under the old workspace-role model: a key now means a set of scopes owned by a user or a
workspace, and those rows carry a role that no longer has a meaning.

### Changing the API

Edit `schema.ts` and `contract.ts` in the relevant folder under `packages/contracts/src/`. Restart the dev server; `/api/v1/openapi.json` updates from the contract—there is no hand-edited OpenAPI YAML.

Package-level notes: [`packages/contracts/README.md`](packages/contracts/README.md).

## CI

GitHub Actions (`.github/workflows/ci.yml`) on `main`, `backend`, and pull requests:

1. `bun run test`
2. `bun run check-types`
3. `bun run lint`

## Docs

- [Workspace roles & permissions](docs/roles.md) — what each role (owner, admin, member, viewer) can do, what the UI shows them, and how to change a permission
- [Browser extension](apps/extension/README.md) — installing it, connecting a key, the scopes and browser permissions it asks for

## Stack reference

| Layer        | Choice |
|--------------|--------|
| Runtime      | Cloudflare Workers |
| App framework| [TanStack Start](https://tanstack.com/start) + React 19 |
| API          | oRPC 2 (OpenAPI) + ArkType |
| Database     | D1 + Drizzle |
| Auth         | Better Auth |
| Domains      | domain-sdk (memory / cloudflare) |
| Monorepo     | Turborepo |
| Tooling      | Vite 8, Wrangler 4, oxlint, TypeScript |

