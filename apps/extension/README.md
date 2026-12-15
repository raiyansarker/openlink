# OpenLink extension

Shorten the page you are on without leaving it. The extension is a **key-only client**: it talks to
your OpenLink app with a personal API key and never reads the browser's cookies or sign-in session.
That is what makes it work when you are not signed in, and what stops it from acting outside the
scopes the key was issued with.

Chrome, Edge and Brave (Manifest V3) and Firefox (Manifest V2) are built from the same source.

## Install

Two ways in: download a release, or build it yourself.

### From a release

Open [Releases](https://github.com/raiyansarker/openlink/releases?q=extension) and download the zip
for your browser — `openlink-<version>-chromium.zip` or `openlink-<version>-firefox.zip`. Unzip it
somewhere permanent; the browser loads the extension from that folder, so deleting it uninstalls the
extension. Then follow the load steps below, pointing the browser at the unzipped folder instead of
`dist/…`.

### From source

Prerequisites are the repository's own: **Bun 1.4.4** and **Node ≥ 24**. Then, from the repository
root:

```sh
bun install
bun run --cwd apps/extension build          # → apps/extension/dist/chromium
```

### Chrome, Edge, Brave

1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn on **Developer mode**.
3. Choose **Load unpacked** and pick `apps/extension/dist/chromium`, or the folder you unzipped.

### Firefox

```sh
bun run --cwd apps/extension build:firefox  # → apps/extension/dist/firefox
```

1. Open `about:debugging#/runtime/this-firefox`.
2. Choose **Load Temporary Add-on…** and pick `manifest.json` inside `apps/extension/dist/firefox`,
   or inside the folder you unzipped.

A temporary add-on is dropped when Firefox closes. For a permanent install the build needs signing,
which is outside this repository.

## Releases

A release ships two zips built from the same source, named after the version in `src/manifest.json`:

```sh
bun run --cwd apps/extension package           # dist/openlink-<version>-chromium.zip
bun run --cwd apps/extension package:firefox   # dist/openlink-<version>-firefox.zip
```

Both contain the build with `manifest.json` at the archive root, which is the layout Chrome and
Firefox expect; nothing else from the repository is inside. The zips are attached to the GitHub
release and never committed — `dist/` is ignored.

To cut one: bump the version in `src/manifest.json` (and `package.json`, so the two agree), tag
`extension-v<version>`, and attach the two zips. Store submissions use the same artifacts.

## Connect it to your app

1. Open the extension's settings: right-click the toolbar icon → **Options**, or
   `chrome://extensions` → **Details** → **Extension options**.
2. The app defaults to `https://olnk.tech`. For a self-hosted install, change **App** first.
3. Press **Create a personal key in olnk.tech** — it opens the app's `/grant` page, already asking for
   exactly the five scopes this extension uses. Pick the workspaces the key may reach and accept.
4. Copy the secret (it starts with `sk_` and is shown **once**) and paste it into
   **Personal API key**, then **Connect**.

The secret is kept in `chrome.storage.local` and sent as a bearer token. It is never synced, and no
cookie is ever read or forwarded. Removing the key from the settings page deletes it from storage.

Signing in to the app is **not** required to use the extension — the key is the credential. Signing
in is only needed to create that key.

## Use it

| Where | What happens |
|---|---|
| Toolbar popup | Prefilled from the active tab; closes itself once the link is copied. |
| `Alt+Shift+L` | The same panel as an overlay on the page. |
| Right-click a page | **Shorten this page with OpenLink** |
| Right-click a link | **Shorten this link with OpenLink** — that link becomes the destination |

The short URL is copied to the clipboard on success. The overlay stays open after creating a link,
because it is also the confirmation and the recent-links list; dismiss it with `Escape` or by
clicking outside it.

Change the shortcut at `chrome://extensions/shortcuts` (the settings page links there).

## What it asks for

**Scopes on the key** — the request link asks for these and nothing more:

| Scope | Why |
|---|---|
| `links:read` | the recent-links list, and the short URL of a fresh link |
| `links:write` | creating the link |
| `folders:read` | the folder tree |
| `folders:write` | creating a folder from the panel |
| `domains:read` | the domain picker |

A key is always the intersection of these scopes, your live role in each workspace, and the
workspaces it was granted. A key you granted on a short domain creates links there by default; a
workspace where your role is `viewer` shows as read only and the create button is disabled rather
than failing on submit.

**Browser permissions** — `activeTab`, `storage`, `tabs`, `scripting` and `contextMenus`. Host access
is *optional* and requested for one origin at a time when you press Connect, so nothing is granted
before you point the extension at an app.

## Develop

| Script | What it does |
|---|---|
| `bun run dev` | Builds and watches, without opening a browser |
| `bun run dev:browser` | The same, and opens the browser with the build loaded |
| `bun run build` / `build:firefox` | Production builds in `dist/` |
| `bun run check-types` | `tsc --noEmit` |

The panels live in `src/components/LinkApp.tsx` and are shared by the popup and the overlay. The
background worker (`src/background.ts`) is the only place that calls the network — every panel sends
its requests through it — and the only place that knows how to inject the overlay.

The UI is [Astryx](https://astryx.design) and uses the same compiled theme as the web app
(`apps/web/src/themes/openlink-neutral.css`), so the extension looks like the product it belongs to.

## Troubleshooting

| What you see | What it means |
|---|---|
| *That app has no key endpoint yet* | The app is older than this extension: it needs `GET /api/v1/api-keys/current`. Update it, or point the extension at a newer install. |
| *That key was not accepted* | It was revoked or rotated. The secret is shown once — create a new key. |
| *This key cannot create links here* | The key lacks `links:write`, or your role in that workspace is below `member`. |
| The overlay does not appear | Some pages cannot host it (`chrome://`, the Web Store, PDFs). The popup opens instead. |
