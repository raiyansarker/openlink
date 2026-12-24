<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/logo-light.svg">
    <img src="apps/web/public/logo-dark.svg" alt="OpenLink" width="88" height="88">
  </picture>
</p>

<h1 align="center">OpenLink</h1>

<p align="center">A link shortener and redirect platform built for <a href="https://developers.cloudflare.com/workers/">Cloudflare Workers</a>.</p>

<p align="center">
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-2ea44f"></a>
  <a href="https://developers.cloudflare.com/workers/"><img alt="Cloudflare Workers" src="https://img.shields.io/badge/runtime-Cloudflare%20Workers-F38020"></a>
  <a href="https://bun.sh"><img alt="Bun 1.4.4" src="https://img.shields.io/badge/bun-1.4.4-black"></a>
</p>

## Supporters

<p align="center">
  <a href="https://loops.so/?utm_source=github&utm_medium=readme&utm_campaign=openlink-supporter&utm_content=logo">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/loops-dark.svg">
      <img src="docs/assets/loops-light.svg" alt="Loops" height="34">
    </picture>
  </a>
  <br>
  <b>Supported by Loops</b>
</p>

OpenLink is grateful to Loops for supporting the project. Every message it sends — invites,
verification, password resets and weekly click digests — is delivered through
[Loops](https://loops.so/?utm_source=github&utm_medium=readme&utm_campaign=openlink-supporter&utm_content=link).
Thank you.

## Why OpenLink

Short links are impatient infrastructure. A redirect is expected to resolve before the
click finishes registering, and the traffic that matters arrives in spikes — a launch, a
campaign, a billboard — separated by long stretches of near-idle. A server is the wrong
shape for that: you pay for the idle, and the spike is the moment it falls over.

Cloudflare Workers is the right shape. Every redirect runs at the edge nearest the person
clicking, on compute that scales out on its own and costs nothing while it sleeps. Short
links live on domains customers bring, so the platform has to sit next to DNS — which is
where Workers already is, through Cloudflare for SaaS.

The whole product is one Worker. The dashboard, the versioned HTTP API and the
`/{slug}` redirects ship in a single deployment with one set of bindings and one database,
so the app and the links it serves can never drift apart. Data sits in D1 beside the
compute that reads it, and nothing needs to be running for a link to keep resolving.

The ambition is modest and deliberate: do the boring part properly. Links that resolve
fast, on a domain you control, with the scheduling, rotation, password and fallback rules
real campaigns ask for — and an API that a script or an extension can drive without
learning a bespoke client.

## What it does

- **Workspaces** — organizations, invites, and four roles (`owner`, `admin`, `member`, `viewer`)
- **Custom domains** — attach hostnames per workspace, verified over HTTP through Cloudflare for SaaS
- **Links** — slugs and aliases, schedules, click limits, password gates, expiry and fallback destinations, tags, folders and UTM parameters
- **Activity** — an audit feed per workspace, plus per-link change history and notes
- **API** — contract-first oRPC with OpenAPI; live spec at `/api/v1/openapi.json`, docs at `/api/docs`
- **API keys** — scoped personal and workspace keys for scripts, CI and extensions
- **Email** — invites, verification, resets, security alerts and weekly digests through Loops

## Quick start

```sh
bun install
cp apps/web/.dev.vars.example apps/web/.dev.vars   # set BETTER_AUTH_SECRET
cd apps/web && bun run db:migrate:local && cd ../..
bun run dev --filter=web
```

The app runs at **http://localhost:3000**. Sign up, create a workspace, then register a
link or point a domain at it. The OpenAPI spec is at `/api/v1/openapi.json` and the
interactive reference at `/api/docs`.

Environment variables, migrations, custom domains, deployment and CI are covered in
[local development](docs/development.md).

## Documentation

| Guide                                             | What's inside                                                                     |
| ------------------------------------------------- | --------------------------------------------------------------------------------- |
| [Architecture](docs/architecture.md)              | The single Worker, monorepo layout, contract-first API, D1 and Drizzle            |
| [Local development](docs/development.md)          | Requirements, environment variables, commands, migrations, domains, CI and deploy |
| [API keys](docs/api-keys.md)                      | Personal vs workspace keys, scopes, grant links and the rules no key can break    |
| [Workspace roles](docs/roles.md)                  | The permission matrix: what the API enforces and what the UI shows                |
| [Contracts package](packages/contracts/README.md) | Conventions for schema and contract changes                                       |
| [Email package](packages/email/README.md)         | Templates, preview server and the Loops transactional setup                       |

## Stack

| Layer         | Choice                                                                    |
| ------------- | ------------------------------------------------------------------------- |
| Runtime       | Cloudflare Workers                                                        |
| App framework | [TanStack Start](https://tanstack.com/start) + React 19                   |
| API           | [oRPC](https://orpc.dev) OpenAPI + [ArkType](https://arktype.io)          |
| Server logic  | [Effect](https://effect.website)                                          |
| Database      | Cloudflare D1 + [Drizzle ORM](https://orm.drizzle.team)                   |
| Auth          | [Better Auth](https://www.better-auth.com)                                |
| Domains       | [`@opencoredev/domain-sdk`](https://domain-sdk.dev) (memory / Cloudflare) |
| Monorepo      | [Turborepo](https://turborepo.dev) on [Bun](https://bun.sh)               |

## Contributing

Issues and pull requests are welcome. Run `bun run test`, `bun run check-types` and
`bun run lint` before opening a PR — CI runs the same three on every push, then builds the
workspace. Contracts are the one place where changes are deliberately conservative: a
route that is not in the contract cannot be called.

## License

OpenLink is free software, released under the **MIT License**. You may use, modify and
redistribute it, including commercially, provided the copyright notice and permission
notice are kept — the full text is in [LICENSE](LICENSE).

Copyright © 2026 Raiyan Sarker.
