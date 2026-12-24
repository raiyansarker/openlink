# Architecture

OpenLink is one Cloudflare Worker that serves three things from a single deployment: the
server-rendered dashboard, the versioned HTTP API, and short-link redirects. This document
covers how the pieces fit together; [local development](development.md) covers running it.

## Why a single Worker

A redirect has to be fast and always available, while the dashboard behind it is requested
rarely. Splitting them across services buys nothing and costs a deployment boundary: two
things to keep in sync, two sets of secrets, and a network hop between the app and the data
it writes. Keeping both in one Worker means routes, bindings and the database are shared by
construction, and a redirect never queues behind application work.

Compute sits next to the data. D1 holds the database, so a click resolves without crossing
to another provider, and Cloudflare for SaaS handles the custom hostnames links are served
from.

## Monorepo layout

```
openlink/
├── apps/
│   └── web/                 # TanStack Start app on Cloudflare Workers (dashboard + API + redirects)
└── packages/
    ├── contracts/           # oRPC OpenAPI contract + ArkType schemas (shared with clients)
    ├── db/                  # Drizzle schema and checked-in D1 migrations
    ├── domain/              # Domain SDK client (memory | cloudflare)
    ├── email/               # React Email templates and the Loops transactional setup
    ├── eslint-config/
    └── typescript-config/
```

`apps/web/src/server/` holds the server-side domains — `orpc/` (handlers), `effect/`
(business logic and services), `redirect/` (short-link resolution), `auth/`, `email/`,
`analytics/` and friends. Route files under `apps/web/src/routes/` are thin: they call into
a server function or the API, never into the database directly.

## Contract-first API

The API is described before it is implemented. Contracts live in `packages/contracts/src/`,
one folder per area, and are composed in `contract.ts`:

| Area            | Tags / scope                                                     |
| --------------- | ---------------------------------------------------------------- |
| `system`        | Health, metadata                                                 |
| `auth`          | Sign-up, sign-in, session                                        |
| `account`       | The signed-in user's own settings                                |
| `organizations` | Orgs, members, invites, ownership transfer                       |
| `domains`       | Custom domains per org                                           |
| `folders`       | Nested link folders (rename, move, delete modes)                 |
| `links`         | CRUD per domain, workspace search, bulk move/tag/delete, history |
| `activity`      | Workspace audit feed (also powers link history)                  |
| `analytics`     | Click and referrer reporting                                     |
| `apiKeys`       | API keys, personal and workspace                                 |

Because the contract is the boundary, a route that is not in the contract does not exist:
the Worker implements it with `implement(contract)` and serves an
[OpenAPI handler](https://orpc.dev/docs/openapi/openapi-handler). `GET /api/v1/openapi.json`
is generated from the contract — there is no hand-edited YAML — and `/api/docs` renders it.

Contracts stay **Effect-free** so frontends and external clients can import types without
pulling a server runtime into the bundle. Validation is [ArkType](https://arktype.io), and
schemas are defined at module scope, never compiled inside a request.

## Server logic

Business logic is written with [Effect](https://effect.website) in
`apps/web/src/server/effect/`. Services are acquired through layers (bindings, database,
rate limiting, email), which keeps side effects at the edge of the code and makes failure
paths explicit rather than thrown.

## Data

[Drizzle ORM](https://orm.drizzle.team) defines the schema in `packages/db/src/schema/` and
migrations are checked in under `packages/db/drizzle/` (19 and counting). Wrangler applies
them to D1 — `bun run db:migrate:local` from `apps/web` for local work, the same migrations
in production. Changing the schema means generating a migration, not editing the database.

## Auth

Sign-in is [Better Auth](https://www.better-auth.com): email + password today, OAuth
providers switching on when their credentials are set. Sessions are cookies; API keys are
`Authorization: Bearer sk_…`. Both credentials resolve to the same principal shape, so a
handler does not branch on how the caller authenticated.

Who may do what is one module — see [workspace roles](roles.md) for the matrix and the
guards behind it, and [API keys](api-keys.md) for the scope rules.

## Domains

`packages/domain` wraps [`@opencoredev/domain-sdk`](https://domain-sdk.dev) behind two
providers: an in-memory adapter for local development and Cloudflare for SaaS in
production. Certificates validate over HTTP, so a customer adds no `_acme-challenge` TXT
record. See [custom domains in development](development.md#custom-domains) for the
differences between the two.

## Email

Message content lives in `packages/email` as React Email templates, rendered by a Cloudflare
Workflow (`openlink-email`) that retries transient failures and delivers through Loops (or
SES) in production, Mailtrap Local under `vite dev`. Every send is rate limited per
recipient, per IP and application-wide before it is queued. Templates are published in
Loops with their own subjects and content; the React Email versions are the SES fallback and
the local preview. See [the email package](../packages/email/README.md).

## Redirects

A request for `/{slug}` on any active custom domain is resolved by
`apps/web/src/server/redirect/`. `resolve.ts` finds the active domain and link; `decide.ts`
is pure and applies the rules in a fixed order, so every one of them is testable without a
database:

1. Expired — past `expiresAt`, or having reached its click limit → the after-expiry
   destination, the fallback, or `410`.
2. Not live (scheduled, paused, disabled, draft) → the fallback or `404`.
3. On hold → the hold page, for everyone.
4. A link-preview crawler with a custom social card → the card, never the destination.
5. Password protected → the password form until the visitor proves they know it.
6. Otherwise → the destination with UTM parameters, honouring device and country targets,
   as a `302` (or in a frame, for cloaked links).

Clicks are written through `ClickStore` and emitted as events, so analytics and link
history read the same record.
