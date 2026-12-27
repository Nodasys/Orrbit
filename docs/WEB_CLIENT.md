# Web client

The web client is the desktop app's interface, built for browsers and served by
the Orrbit server itself at `https://<domain>/app/`. Same screens, same code: only
the bridge to the computer changes.

## How it works

- `apps/desktop/vite.web.config.ts` builds `src/renderer/web.html` into
  `apps/desktop/out/web` (base `/app/`). `npm run build:web` from the repository root.
- `src/renderer/src/web/bridge.ts` installs `window.orrbit` before the app loads,
  with browser means instead of Electron's preload:
  - **Session**: the refresh token stays in an `HttpOnly`, `SameSite=Strict` cookie
    scoped to `/api/auth`. Page scripts never see it; the access token lives in memory.
  - **Settings**: `localStorage`, validated by the same code as the desktop
    (`main/machine-settings-core.ts`).
  - **Notifications**: the Notification API; the unread count goes into the tab title.
  - **Idle and activity**: page visibility, focus and the last input.
  - **Screen sharing**: Orrbit's window picker is skipped; the browser shows its own.
- Desktop-only settings pages (`desktopOnly` in `settings/navigation.ts`) and the
  "use another instance" buttons are hidden: the web client belongs to the server
  that serves it.

## Browser sessions (API)

`apps/api/src/modules/auth/web-session.ts`. A request is a web one when it carries
`x-orrbit-client: web`. Then:

- sign-in, two-step sign-in, sign-up and refresh answer **without** the refresh token
  and set it as the `orrbit_refresh` cookie instead;
- refresh and sign-out read the cookie when the body does not name a token;
- a failed refresh and a sign-out clear the cookie.

Another site cannot use the cookie: the custom header cannot be sent cross-site
without a CORS preflight, which the API refuses for unknown origins, and the cookie
is `SameSite=Strict`. Other clients are unchanged.

Tests: `npm run test:web-session` (API) and `npm run test:e2e:web` (a plain Chromium
window signs in through a Caddy-like server, sends a message, reloads with the session
kept, and signs out).

## Serving (production)

- `deploy/vps/deploy.ps1` builds the web client locally and uploads it with the
  release (`releases/<id>/web`); Caddy mounts it read-only at `/srv/web`.
- `deploy/vps/Caddyfile`: `/app/*` serves files with an SPA fallback, immutable cache
  for `/app/assets/*`, `no-cache` for the page, a strict CSP with
  `frame-ancestors 'none'`, and a Permissions-Policy that allows the microphone and
  camera for calls (the rest of the site keeps them off).

## Installing it as an app

The build writes `manifest.json`, its icons (`icons/256.png`, `icons/512.png`) and
a service worker (`sw.js`, from `src/renderer/web-sw.js`), so browsers offer to
install Orrbit in a window of its own. The service worker only handles the app's
own files: hashed `/app/assets/*` from its cache once fetched, pages from the
network first (the last one answers when offline). API calls, sockets, uploads and
media never go through it. Each build names its cache, so a deploy clears the
previous one. It is not registered on the dev server.

The web build is always a production build: the repository's `.env` sets
`NODE_ENV=development` for the API, which would otherwise make Vite bundle React's
development build.

## Phones and narrow windows

Below 768 px wide the interface shows one pane at a time: the workspace rail
and lists, or what is open (a channel, a conversation, a direct message) with a
Back button. Threads and group details cover the conversation instead of sitting
beside it, and side panels cannot be resized. The state lives in
`useUiStore().mobilePane`; opening something switches to it. Desktop windows are
never that narrow (their minimum width is 940 px), so the desktop app is
unchanged. `ORRBIT_E2E_VIEWPORT=390x844` runs the web e2e suite at phone size.

## Local development

```sh
npm run build:web
cd apps/desktop
npx vite preview --config vite.web.config.ts --port 5181   # http://localhost:5181/app/
# or, with hot reload:
npx vite --config vite.web.config.ts                       # http://localhost:5180/app/
```

Both forward `/api`, `/socket.io` and `/health` to `ORRBIT_WEB_API`
(default `http://127.0.0.1:4000`).

## Not in the web client (yet)

Updates, tray, start with Windows, global shortcut, media controls ("listening to"),
the local core (search and conversations kept for offline reading), crash reports,
and offline storage across visits (drafts and the outbox last for the visit).
