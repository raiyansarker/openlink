# Workspace roles & permissions

OpenLink organizations have four member roles. This document is the canonical
reference for **what each role can do**: both what the API enforces on every
request and what the UI shows (or hides) for each role.

- **Owner** — full control, including destructive, workspace-level actions
- **Admin** — manages the workspace (settings, members, domains, workspace API keys); cannot touch owners or other admins
- **Member** — creates and edits links and folders; read-only on workspace settings
- **Viewer** — read-only everywhere

Three kinds of callers share these rules:

- **Human sessions** (cookie via Better Auth) — the dashboard's signed-in users
- **Personal keys** (`Authorization: Bearer sk_…`) — belong to a user and act
  as them, in the workspaces they were granted, but capped by the scopes they
  were issued and by what their owner can do *at that moment*
- **Workspace keys** — belong to a workspace, act as the workspace itself
  (admin-equivalent, never owner), and outlive whoever created them

Neither kind of key carries a role of its own. A key is a **set of scopes**, and
its effective permission is the intersection of those scopes, its owner's live
permission, and the workspaces it was granted. See "API keys" in the README.

The role enum lives in one place in the database
(`packages/db/src/schema/orgs.ts`) and is mirrored by the API contract. All
permission **logic** lives in one pure module:

| Consumer | File |
|---|---|
| Shared predicates (single source of truth) | `apps/web/src/lib/perms/permissions.ts` |
| Server re-export | `apps/web/src/server/org/permissions.ts` |
| UI hook | `apps/web/src/hooks/use-permissions.ts` |
| Client types (`Role`, `AssignableRole`) | `apps/web/src/lib/api/types.ts` |
| Scope vocabulary + rank map | `packages/contracts/src/api-keys/schema.ts`, `apps/web/src/server/auth/api-keys.ts` |

## The matrix

Reads are allowed for every member — including viewers — unless noted. Roles
to the right of a ✅ inherit everything to its left in the same row.

The last column names the **scope** a key needs. A key also needs its owner to
hold that rank, so a `viewer`'s key with `links:write` still gets a 403.

### API truth (enforced per request)

| Capability | Viewer | Member | Admin | Owner | Scope | Room for `owner` |
|---|---|---|---|---|---|---|
| Read workspace, member list | ✅ | ✅ | ✅ | ✅ | `workspace:read`, `members:read` | admin |
| Read links, folders, domains, analytics, activity | ✅ | ✅ | ✅ | ✅ | `links:read`, `folders:read`, `domains:read`, `analytics:read`, `activity:read` | viewer |
| See IP addresses in activity / link history | — | — | ✅ | ✅ | (tied to the role, not the key) | — |
| Create / edit / delete links and folders | — | ✅ | ✅ | ✅ | `links:write`, `folders:write` | member |
| Bulk move / delete / tag links; check framing | — | ✅ | ✅ | ✅ | `links:write` | member |
| Add / verify / remove custom domains | — | — | ✅ | ✅ | `domains:write` | admin |
| Rename workspace, change slug / logo | — | — | ✅ | ✅ | `workspace:write` | admin |
| Invite people, resend / revoke invites | — | — | ✅ | ✅ | `invites:write` | admin |
| List pending invites | — | — | ✅ | ✅ | `invites:read` | admin |
| Remove a member | self only | self only | ✅ member/viewer targets | ✅ any non-owner | `members:write` (self-leave needs none) | admin |
| Change a member's role | — | — | ✅ member↔viewer only | ✅ any non-owner role | `members:write` | admin |
| Manage **workspace** keys | — | — | ✅ **human only** | ✅ **human only** | — (no scope; keys rejected) | — |
| Manage **personal** keys | ✅ **own only** | ✅ **own only** | ✅ **own only** | ✅ **own only** | — (no scope; keys rejected) | — |
| Delete workspace, transfer ownership | — | — | — | ✅ | — (no scope exists) | — |
| Personal endpoints (`/me`, devices, my invites) | ✅ | ✅ | ✅ | ✅ | — (cookie only) | — |

A workspace key has no `owner` room in any row: it acts with `admin` rank at
most, so `workspace:write` and `members:write` are reachable but deleting a
workspace and transferring it never are.

Three deep rules the role names don't tell you:

- **Admins don't manage peers.** An admin can only change or remove members
  whose rank is `member` or `viewer`, and can only hand out `member`/`viewer`.
  Only owners may mint admins. (`canManageMember`, `assignableRoles`)
- **Owners are untouchable.** No one can edit or remove an owner through the
  member endpoints; ownership only moves through an explicit transfer, and
  deleting a workspace is owner-only.
- **A key never exceeds its owner.** Personal keys re-read membership on every
  request, so demoting or removing someone weakens or kills their keys
  immediately. That is the whole point of the personal kind.

### What the UI shows

The UI mirrors the matrix above so members never see controls that would only
bounce with an error at runtime. The general convention:

- **Hide** things a role can never do (viewers get no "Create link" button, no
  row menus, no domain write actions — and `C` / `F` shortcuts stay off).
- **Disable with an explanation** where capability discovery matters.
  Example: admins see "Transfer ownership" greyed out with text, because that
  is an owner-only action they should know exists.
- **Direct URLs never dead-end.** `/create/link`, `/edit/link` and
  `/domains/new` redirect unauthorized roles back to their list page;
  `/settings/general` and `/settings/api-keys` show an
  "owners and admins only" notice.

| UI surface | Viewer | Member | Admin | Owner |
|---|---|---|---|---|
| Dashboard, Activity, Links list, Link detail (read), Domains, Analytics, Members | visible | visible | visible | visible |
| Create link, import CSV, new folder, drag-drop, bulk writes | hidden | visible | visible | visible |
| Link detail: Edit, duplicate, hold, move, delete, notes editing | hidden | visible | visible | visible |
| Add / verify / remove domain | hidden | hidden | visible | visible |
| Members: invite, change-role, remove buttons | hidden | hidden | targets member/viewer only | all |
| Invite role picker | — | — | member / viewer | member / viewer / admin |
| Settings: General (name, slug, logo editing) | read-only | read-only | visible | visible |
| Settings: Workspace keys page | hidden from nav (notice on direct URL) | hidden | visible | visible |
| Settings: Personal keys page | visible | visible | visible | visible |
| `/grant` — accept a key request link | personal key yes; workspace key refused with the reason | same | both | both |
| Transfer ownership / delete workspace | hidden | hidden | disabled + text | visible |

Note the UI never *grants* anything: it only mirrors the API. A hidden button
is a UX guarantee, not a security boundary — the request guards below are.

The scope picker is bounded the same way: it only offers scopes the caller's own
role in the chosen workspace already allows, and the server re-checks that on
write (`apikeys/grant.ts`), so the dialog cannot be made to over-grant.

A **key request link** (`/grant?scopes=…&app=…`) is the same rule seen from the
other side. The link carries only what an app can know — the permissions it
needs, the kind of key, what to call it — and never a workspace, so the person
accepting it is the one who decides where the key may work. The page then runs
the same checks this document describes: `lib/apikeys/grant-problem.ts` refuses
a workspace key from a member or viewer with a sentence instead of a dead end,
and the create call is the ordinary `apiKeys.create*` route, so the ceiling is
enforced once, on the server.

## Where each rule comes from

Every API request passes the guard chain in
`apps/web/src/server/effect/access.ts`:

| Guard | Effect | Used for |
|---|---|---|
| `requirePrincipal` | auth (session or key) | everything; 401 when signed out / bad key |
| `requireOrgMemberEffect(id, scope)` | membership + scope | all workspace routes; the scope both names the capability and implies the rank |
| `requireUserPrincipal` | a person, never a key | managing personal and workspace keys |
| `requireWorkspaceKeyManager(id)` | admin human | managing a workspace's keys |
| `requireOrgOwnerEffect(id)` | owner human only | delete workspace, transfer ownership |

Failures return oRPC errors: `401 UNAUTHORIZED` for missing/invalid
credentials, `403 FORBIDDEN` for rank or scope failures (with a human-readable
message), `404 NOT_FOUND` for resources in other orgs. The full role × endpoint
matrix is pinned by `apps/web/src/server/orpc/authorization.integration.ts`.

A key that lacks a scope is refused **before** its owner's role is even read, so
the two failure modes stay distinguishable: `This key was not issued the …`
scope versus `Your role does not allow this action`.

## Changing permissions

1. Add the scope to `API_KEY_SCOPES` in
   `packages/contracts/src/api-keys/schema.ts`, and its minimum role to
   `SCOPE_MIN_ROLE` in `apps/web/src/server/auth/api-keys.ts`.
2. Pass it at the route's guard call site — `requireOrgMemberEffect(id, 'x:y')`
   — so the requirement is visible where it is enforced and greppable across
   the API.
3. For role logic that is not about a key scope, change
   `apps/web/src/lib/perms/permissions.ts` and update the guard that uses it.
4. Update both test suites so they keep mirroring each other:
   - `apps/web/src/lib/perms/permissions.test.ts` (pure predicates)
   - `apps/web/src/server/org/permissions.test.ts` (server re-exports)
   - `apps/web/src/server/orpc/authorization.integration.ts` (HTTP matrix)
5. Gate new UI with `usePermissions()` (`apps/web/src/hooks/use-permissions.ts`)
   rather than inline role comparisons; pick hide or disable per the
   conventions above.
6. Update this document's matrix to match.

Adding a fifth role starts the same way — add it to `WORKSPACE_ROLES` in
`lib/perms/permissions.ts`. `usePermissions` deliberately assigns
`activeOrg.role` to `WorkspaceRole` without a cast, so a role added to the
database but not to the predicates **fails the type check** instead of
silently mis-ranking. `ROLE_RANK` in `auth/api-keys.ts` is derived from the same
list, so the scope ceilings follow automatically.
