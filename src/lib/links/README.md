# src/lib/links

Deep links: what to open when a push is tapped, a universal link or a `coraflow://` link arrives, or a screen holds
an old web path. Import from `@/lib/links`. Everything here is a pure function (no React, no navigation, no network);
the shell calls it and then navigates.

## resolveLink(input, { resolveWebUrl, can })

| Input | Example | Read as |
|---|---|---|
| Push data | `{route?, url?, type?, notification_id?}` | `route` first; else `url` through `resolveWebUrl` |
| Universal link | `https://portal.coracoraresorts.com/a/m/exit_pass/123` | the route after `/a`: `/m/exit_pass/123` |
| App scheme | `coraflow://m/exit_pass/123` (also `coraflow:///m/...`) | `/m/exit_pass/123` |
| Web path | `/tasks`, `/exitpass/42?x=1` | through `resolveWebUrl` as `/tasks`, `/exitpass/42?x=1`: query kept, fragment and trailing slash cut off |
| Portal URL | `https://portal.coracoraresorts.com/tasks` | as the web path (only the host `portal.coracoraresorts.com`, only `https`) |
| App route as text | `/m/exit_pass/5`, `/(tabs)/me` | itself, after validation |

Answers (one of three shapes, no other keys):

- `{route}`: navigate there (`router.push(route)`).
- `{fallback: 'inbox', notificationId?}`: show the Inbox (`/(tabs)/inbox`); when `notificationId` is present, scroll
  that row into view. This is the answer for an unknown `url`, a refused route and a route the person may not open.
- `{ignored: true}`: do nothing. Empty input, a bare prefix with no route, and `coraflow://signin?code=...` (the
  Google sign-in callback; it belongs to the sign-in flow and carries a single-use code).

Rules the function keeps:

1. **Push `data.route` wins.** When it is missing, not text, refused or forbidden, `data.url` is tried. With the
   server's push extras off there is no `route`, and the registry's `links` do the work.
2. **Validated routes only.** A route is returned only when it is `/m/<module>[/...]` or `/(tabs)/<tab>`
   (`home`, `feed`, `apps`, `inbox`, `me`), with an optional short query string. Other foundation screens (sign-in,
   PIN, lock, update-required, web mode, hand-off, probe) are chosen by the session state and are never link targets.
   No external URL, protocol-relative URL, backslash, `.`/`..` segment, empty segment, unfilled `:id` or `[id]`,
   double-encoded path segment or URL-carrying query gets through (`normalizeAppRoute` in `routes.ts`). The
   double-encoding rule covers the path only: a query value such as `%252F` is passed on as it is, so a screen must
   decode its parameters once and no more.
3. **Capabilities.** With `can` given, a `/m/<module>/...` route needs `can('<module>.access')`; a `can` that throws
   or answers anything but `true` counts as "no". Tab routes need no key.
4. **`resolveWebUrl(path)`** is the registry's function (`null`/`undefined` for an unknown path). It receives a clean
   path with its query, such as `/exitpass/42` or `/housekeeping/admin/log-status?date=2026-11-23&slot=morning`
   (fragment and trailing slash dropped), so a manifest `app(params)` can read query values as well as path
   captures. A query that is not visible ASCII, is longer than 300 characters or holds a backslash is dropped and the
   path alone is passed. It is never called for text that cannot be a web path. What it answers is validated again,
   so a wrong manifest or a hostile query cannot open a screen the app refuses.
5. **Never throws.** A throwing `resolveWebUrl`, a throwing `can` or hostile push data ends in the inbox.
6. `type` is accepted and not read: the server's `NotificationRouteMap` turns a type into `route`.
7. **Retired modules** (`RETIRED_MODULES` in `routes.ts`; today the Noticeboard, `notice`, removed 2026-11-28). A
   `/m/notice/...` route, from any source, and a website page under `RETIRED_WEB_PATHS` (`/portal/noticeboard...`) answer
   `{route: '/(tabs)/home'}` (`HOME_ROUTE`): Home opens quietly, whatever the person's capabilities, instead of a "not found"
   screen. The portal still sends `notice.access` and may still hold an old notification row or link for it.

## matchPattern(pattern, path) and fill(pattern, params)

```ts
matchPattern('/exitpass/:id', '/exitpass/42');        // { id: '42' }
matchPattern('/exitpass/:id', '/tasks/42');           // null
fill('/m/exit_pass/:id', { id: '42' });               // '/m/exit_pass/42'
```

A parameter is a whole segment written `:name`. `matchPattern` ignores a query string, a fragment and one trailing
slash, decodes the captured values, and gives `{}` for a pattern without parameters. `fill` percent-encodes each value
(a value cannot add a segment or a query), keeps a literal query on the pattern, and throws on a missing or empty
value (a broken pattern, not something a link can cause). A module registry built on these two turns a manifest
`links` entry `{web: '/exitpass/:id', app: '/m/exit_pass/:id'}` into `resolveWebUrl`.

## The pending link (pending.ts)

A link that arrives while the person is signed out or the app is locked waits in one in-memory slot:

```ts
setPendingLink(input);        // true when kept; a newer link replaces the older one
takePendingLink();            // the raw input, once; null when empty or older than 10 minutes
hasPendingLink();             // peek, without emptying
clearPendingLink();           // call from sign-out, "End shift" and every wipe
```

The raw input is stored, not the answer, because the capabilities needed to resolve it are not known before sign-in.
After sign-in and unlock the shell does:

```ts
const link = takePendingLink();
if (link !== null) act(resolveLink(link, deps));
```

The sign-in callback is never kept (`setPendingLink` answers `false` for it as text, and leaves it out of push data's
route or url), and push data is reduced to route, url, type and notification id. Nothing is written to disk.

## How the shell uses it (task F-APP-18)

- Notification tap (expo-notifications response listener): `resolveLink(response.notification.request.content.data, deps)`;
  signed in and unlocked: act on the answer; otherwise `setPendingLink(data)` and act after unlock.
- Linking listener and the initial URL: the same with the URL text. expo-router also tries to open an incoming URL as
  a screen by itself, and the universal form `/a/<route>` and `coraflow://signin?code=...` are not screens, so the shell
  needs a `+native-intent` redirect that sends them through `resolveLink` (route: use it; ignored: keep the current
  screen). That file belongs to the shell task.
- `deps` come from the module registry: `{ resolveWebUrl: registry.resolveWebUrl, can: caps.can }`.
- Universal links need the portal's `/a/*` entry in the apple-app-site-association file (task F-BE-22) and
  `applinks:portal.coracoraresorts.com` in the app's associated domains (already in `app.config.ts`).
