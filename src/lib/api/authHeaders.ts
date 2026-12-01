/**
 * Headers for the callers of the API client: the per-request `headers` option, `authHeaders()` for requests that do
 * not go through `api` (an image that lives behind a v1 URL), and `getAccessToken()` for the code that takes a token
 * function (`downloadAndShare`). Everything is built on the getters that configureApi() already stores: nothing
 * here reads secure storage, and nothing knows about React or navigation.
 */
import { buildUserAgent, getApiConfig, resolveDeviceId, resolveToken } from './config';

/**
 * Names (lower-case) that only the client may set. A caller's header with one of these names, in any letter case, is
 * dropped: the bearer and the idempotency key are the client's job, the rest describe the app and the device. The
 * method override is the client's own switch for a multipart PATCH or PUT.
 */
const RESERVED = new Set([
  'authorization',
  'idempotency-key',
  'accept',
  'user-agent',
  'x-app-version',
  'x-device-id',
  'x-http-method-override',
]);

/**
 * Adds the caller's headers to `target`, the headers the client has built for one request.
 *
 * A name is dropped when it is reserved, when the client has already set it itself (so the JSON Content-Type of a
 * write stays), and, on a multipart request, when it is Content-Type (fetch adds that one, with the boundary). Names
 * are compared without regard to case, so one name never goes out under two spellings. A value that is not a string
 * and an empty name are skipped. In development one console.warn names what was dropped (never a value).
 *
 * `target` must be a fresh object for this one request; the caller's object is only read.
 */
export function mergeCallerHeaders(
  target: Record<string, string>,
  extra: Record<string, string> | null | undefined,
  multipart = false,
): void {
  if (!extra) return;

  const clientOwned = new Set(Object.keys(target).map((name) => name.toLowerCase()));
  const addedAs = new Map<string, string>();
  const dropped: string[] = [];

  for (const [name, value] of Object.entries(extra)) {
    const key = name.trim().toLowerCase();
    if (key === '' || typeof value !== 'string') continue;
    if (RESERVED.has(key) || clientOwned.has(key) || (multipart && key === 'content-type')) {
      dropped.push(name);
      continue;
    }
    // The same name twice, in two spellings, from the caller: the later one wins and only one is sent.
    const earlier = addedAs.get(key);
    if (earlier !== undefined) delete target[earlier];
    const sentName = name.trim();
    target[sentName] = value;
    addedAs.set(key, sentName);
  }

  if (__DEV__ && dropped.length > 0) {
    console.warn(
      `[api] Dropped header${dropped.length === 1 ? '' : 's'} ${dropped.join(', ')}: the client sets ` +
        'Authorization, Idempotency-Key, Accept, User-Agent, X-App-Version, X-Device-Id and Content-Type itself.',
    );
  }
}

/**
 * The identity headers the client itself sends, plus `extra`: `Authorization: Bearer <token>` when the configured
 * getter gives one, `User-Agent`, `X-App-Version` and `X-Device-Id` (when there is one). Not `Accept`: the result is
 * for image and file requests, which ask for their own type. `extra` follows the reserved-name rule of the `headers`
 * option, so it can never replace the bearer or the identity headers.
 *
 * Never throws: with no token there is no Authorization, a getter that fails counts as signed out, and a client that
 * is not configured yet leaves out the two headers that come from the build facts. Returns a new object each time.
 */
export async function authHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const [token, deviceId] = await Promise.all([resolveToken(), resolveDeviceId()]);

  const headers: Record<string, string> = {};
  try {
    const { appVersion } = getApiConfig();
    headers['User-Agent'] = buildUserAgent();
    headers['X-App-Version'] = appVersion;
  } catch {
    // Not configured yet: the build facts are unknown, so these two are left out.
  }
  if (deviceId) headers['X-Device-Id'] = deviceId;
  if (token) headers.Authorization = `Bearer ${token}`;

  mergeCallerHeaders(headers, extra);
  return headers;
}

/**
 * The current bearer exactly as the configured getter gives it, or null when signed out (also when the getter
 * fails). It reads no storage itself, so it can be passed as `getToken` to `downloadAndShare`.
 */
export function getAccessToken(): Promise<string | null> {
  return resolveToken();
}
