# API client (`@/lib/api`)

The only way the app talks to `/api/v1`. It knows nothing about navigation, storage or React. The token and the
device id come from getters that the shell passes to `configureApi()`; what the shell must react to leaves as
events. Plan sections 5 (conventions) and 9.2 (this client) are the source of truth. The one React part is the
picture helpers (see "Pictures on the portal").

## Set up (once, in the shell)

```ts
import { configureApi } from '@/lib/api';

configureApi({
  baseUrl: env.apiBase,            // https://portal.coracoraresorts.com/api/v1
  appVersion: env.appVersion,
  buildNumber: env.buildNumber,
  platform: env.platform,
  getToken: () => currentToken,    // string | null, sync or async; called for every request
  getDeviceId: () => deviceLabel,  // string | null, sync or async
});
```

Calls merge, so the token getter may be set later than the build facts. A request before `baseUrl`,
`appVersion`, `buildNumber` and `platform` are set throws a plain `Error` (a programming mistake, not a network
fault). Tests pass `fetch` (a fake, see below) and may pass `random` (jitter) for fixed timings.

## Calls

```ts
const { data, meta } = await api.get<Item[], CursorMeta>('/feed', { query: { limit: 25, cursor } });
await api.post<Created>('/exit-passes', body, { idempotencyKey });   // key is optional
await api.put(path, body);  await api.patch(path, body);  await api.delete(path, { body? });
await api.upload<Post>('/feed/posts', formData, { idempotencyKey });  // 60 s; method?: 'PATCH' | 'PUT'
await api.request('POST', '/auth/logout', { token, silent: true });   // for the auth core only
```

Every verb resolves to `{ data, meta }`. `meta` is `{}` when the server sent none and `data` is `null` for a 204
or a replayed answer. A 2xx JSON body without a `data` key (the socket channel auth answers `{"auth": ...}`) is
returned as `data` unchanged. Every verb also takes `signal` (an `AbortSignal`) and `timeoutMs`.

* **Query:** a plain object. `undefined` and `null` are left out, arrays are written `ids[]=1&ids[]=2`, nested
  objects `filter[status]=open`, booleans `1` and `0` (Laravel's `boolean` rule refuses the words).
* **Paths** are relative to `baseUrl`. A full URL is refused so that the bearer can never leave the portal.
* **Headers sent on every request:** `Accept`, `User-Agent` (`CoraFlow/<version> (<ios|android>; build <n>)
  CoraFlowSignin/3`), `X-App-Version`, `X-Device-Id` (when there is one) and `Authorization: Bearer` (when there
  is a token). Every write also sends `Idempotency-Key`: the one given, or a new uuid v4.
* **Bodies:** JSON, or a `FormData` that is passed on untouched with no `Content-Type` of ours (fetch adds the
  multipart boundary). `credentials: 'omit'` keeps web cookies out of API calls.
* **Upload with PATCH or PUT:** PHP does not read a multipart PATCH or PUT, so the client sends POST with
  `X-HTTP-Method-Override: PATCH` (Symfony and Laravel read that header on a POST and route it as the real
  method). The server route stays `PATCH`.

## Errors

Every failure is an `ApiError { status, code, message, fields, reason, retryAfter, extra }`:

| Case | status | code |
|---|---|---|
| Server error envelope | as sent | `error.code` (plan 5.2); `fields`, `reason` and `extra` (other keys, like `tries_left`) filled |
| JSON that is not the envelope | as sent | the code plan 5.2 gives that status, the body's `message` if it has one |
| Not JSON (a proxy page, a captive portal) or a 2xx that is not JSON | as sent | `server_error` |
| No connection | 0 | `network` |
| Time limit (20 s, 60 s for uploads) | 0 | `timeout` |
| Cancelled through the caller's `signal` | 0 | `aborted` |

`retryAfter` is in seconds, read from the `Retry-After` header (seconds or an HTTP date). Helpers: `isAuth()`,
`isForced()`, `isValidation()`, `isRetryable()`, `fieldError(name)`, plus `isForbidden()`, `isNotFound()`,
`isConflict()`, `isUpgradeRequired()`, `isNetwork()`, `isAborted()`. Build one in a test with
`new ApiError({ status, code, message, fields?, reason?, retryAfter?, extra? })`; `isApiError(x)` also recognises an
error made by another copy of the module.

## Retries

* **GET** is retried up to 3 times (so up to 4 requests) on a network error, `429` and `503`, with jittered
  backoff (250 to 500 ms, 500 to 1000 ms, 1 to 2 s) that never undercuts `Retry-After`. A `Retry-After` longer than
  10 s is not waited out: the error is thrown with `retryAfter` set. A timeout is not retried (three more
  20-second waits would hold a screen for over a minute); cancelling stops the wait.
* **Writes are never retried here.** The outbox retries them with the same `Idempotency-Key`.
* `ApiError.isRetryable()` is wider than the GET rule on purpose: network, timeout, 429, 502, 503, 504 and
  `409 idempotency_in_progress`. The outbox and the query client use it.

## Pictures on the portal

Since 2026-11-26 every file on the portal (audit photos, `/uploads/...`, avatars) needs a sign-in: a request
with no browser session and no bearer is redirected to the login page, so an image loaded from a bare `{uri}` shows nothing. The
portal accepts the app's v1 bearer on file URLs, so a picture on the portal is loaded with `{uri, headers}`. These helpers are the
one way to do it (`portalSource.ts`, `usePortalImage.ts`, `PortalImage.tsx`):

| | |
|---|---|
| `<PortalImage uri={...} contentFit="cover" style={...} />` | An expo-image that takes the picture's address instead of `source`. Every other prop is the image's own. `pending` is drawn for the moment the headers are read. |
| `usePortalImageSource(uri)` | The `source` for your own `<Image>`: `{uri, headers}` for the portal, `{uri}` for any other host or a local file, `null` for no picture and, for a moment, for a portal picture whose headers are being read. |
| `usePortalImageSources(uris)` | The same for a list, with one read of the headers. |
| `usePortalPhotos(photos)` | A list of the kit's `StripPhoto` (`{id, uri, label...}`) made ready for `PhotoStrip`: absolute address and `headers` for a portal photo. |
| `portalImageSource(uri)` | Async, for code that is not a component (a `fetch` of the picture). Reads the token through `authHeaders()` at the moment of the call. |
| `portalImageTarget(uri)` | `{uri, portal}`: the absolute address and whether it is on the portal. No token involved. |
| `portalImageSourceWith(uri, headers)` | Sync, with headers already in hand (a screen that read `authHeaders()` once for many pictures, as the league's `FlagHeadersProvider` does). |

Which address is "on the portal": a relative path (`audit/photos/inspections/x.jpg`, `/uploads/x.jpg`, `/storage/x.jpg`) gets the
website's base (`env.webBase`) in front; an absolute `http(s)` address whose scheme and host are exactly the website's or the API's;
`//host/path` is read as https. Everything else (an Instagram CDN, ibb.co, a Google picture, `file://`, `content://`, `data:`) is
loaded as it is with **no header**: the bearer never goes to another host. A host that only starts with or ends with the portal's
name, one behind a user name (`https://portal@evil/`), one with a backslash, another port, or plain `http` is not the portal.

A picture under a privacy rule (Guest ID photos, attendance signatures) keeps its own `cachePolicy="none"` and its own source
builder (`photoSource`, `signatureSource`); every other portal picture may use expo-image's cache.

Tests: `testing/portalToken.ts` (`configureTestToken()`, `configureHeldToken()`, `portalAddress(path)`, `portalSource(path)`).

## Events

```ts
const off = apiEvents.on('auth:expired', ({ code, error }) => { /* sign out locally */ });
```

| Event | Response | Payload `code` |
|---|---|---|
| `auth:expired` | 401 | `unauthenticated`, `account_inactive`, `password_changed`, `token_idle` |
| `auth:forced` | 409 | `first_login`, `new_pin` (a 409 `conflict` or `stale` is not an event) |
| `auth:forbidden` | 403 | `forbidden` (check `payload.reason`, some 403s only ask for a recent full sign-in) |
| `app:upgrade` | 426 | `upgrade_required` |

Each is emitted once per response, after the request's retries are over. Payload:
`{ code, status, message, reason, error }`. Rules that keep the events safe:

* `silent: true` emits nothing for any status.
* An event is only for a JSON answer from the portal. A 401 or 403 that is an HTML page (a proxy, a captive
  portal) is thrown as `server_error` and signs nobody out.
* The three `auth:*` events describe the current session. If the token that sent the request is no longer the
  configured one when the answer arrives (the next person has signed in meanwhile, or the call used its own
  `token`), they are dropped; `app:upgrade` is always emitted. The caller still gets the `ApiError`.
* A listener that throws is ignored.

## The auth core's calls (`api.request`)

`token` sends that bearer instead of the configured one (and does not even read the configured getter); `token:
null` sends no `Authorization`. With `silent: true` the answer never emits an event, so a 401 for an ended
session's own token can never sign the current user out.

## Tests

`testing/fakeFetch.ts` is a fake `fetch` with a queue of answers (`json`, `text`, `networkError`, `hang`) that
records every request:

```ts
const fake = createFakeFetch();
configureApi({ baseUrl, appVersion: '3.0.0', buildNumber: '1', platform: 'ios', fetch: fake.fetch });
fake.enqueue({ status: 422, json: errorBody('validation_failed', 'Check the form.', { fields: { pin: ['Wrong.'] } }) });
```

Use fake timers for retries (`await jest.advanceTimersByTimeAsync(...)`). `resetApiConfig()` (from `./config`)
clears the configuration between tests.
