/**
 * Where the foundation libraries are joined (master plan sections 5 to 9). Everything here is a plain function that takes
 * what it needs, so a test can drive it without a screen: the React side is in `ShellEffects.tsx` and `providers.tsx`.
 *
 *   configureShell()            the API client, the downloads, the sign-in buttons: once, before the first render
 *   createOutboxSend()          outbox entry -> API client, with the entry id as Idempotency-Key
 *   createShellOutbox()         the outbox with the registry's handlers and the signed-in person
 *   buildRealtimeConfig()       settings.realtime -> the realtime manager's config
 *   createRealtimeController()  one manager per signed-in person, kept in step with the settings
 *   createPulseFetcher()        the pulse read that also asks the Inbox counts again with every answer
 *   handleNotices()             change notices -> query invalidation, /me and settings reads
 *   openLinkInput()             a push tap or link -> a screen now, or a pending link until sign-in and unlock
 *   registerShellWipeHooks()    query cache, outbox and pending link go with every sign-out, 401 and End shift
 */
import NetInfo from '@react-native-community/netinfo';
import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { AppState } from 'react-native';

import { env } from '@/env';
import { SigninMethods } from '@/features/signin/methods';
import { setSigninMethodsComponent } from '@/features/signin/slots';
import { api, apiEvents, configureApi, isApiError } from '@/lib/api';
import { buildUserAgent } from '@/lib/api/config';
import { getSession, getSessionToken, refreshMe, type AppSettings } from '@/lib/auth';
import { getDeviceId } from '@/lib/device';
import { appendFile, configureFiles, registerDownloadsWipe, toFormFile, type FormFileSource } from '@/lib/files';
import { nativeFs } from '@/lib/files/fs';
import { INBOX_ROUTE, TAB_NAMES, clearPendingLink, resolveLink, setPendingLink, type LinkInput } from '@/lib/links';
import { createCaps, type ChangeNotice as ModuleNotice } from '@/lib/modules';
import { getRegistry } from '@/lib/modules/installed';
import { createExpoDb, createOutbox, type Db, type Outbox, type OutboxEntry, type SendFn, type SendResult } from '@/lib/outbox';
import { clearAll, invalidateForNotice, keys } from '@/lib/query';
import {
  createRealtime,
  type ChangeNotice as RealtimeNotice,
  type ChannelAuthorization,
  type PulseAnswer,
  type Realtime,
  type RealtimeConfig,
  type RealtimeDeps,
} from '@/lib/realtime';
import { registerWipeHook } from '@/lib/storage';

import { canOpenAppScreens } from './linkGate';
import { getNetMonitor } from './network';
import { refreshSettings } from './useSettings';

// ---------------------------------------------------------------------------------------------------------
// The API client, downloads and the sign-in buttons
// ---------------------------------------------------------------------------------------------------------

let cachedDeviceId: string | null = null;

/** The headers every download sends, so that the portal's version gate and device list see downloads too. */
function filesHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'User-Agent': buildUserAgent(), 'X-App-Version': env.appVersion };
  if (cachedDeviceId) headers['X-Device-Id'] = cachedDeviceId;
  return headers;
}

/**
 * Wires the foundation libraries that need the shell: the API client (token, device id, build facts), the file
 * downloads (their headers, their 401 and their wipe), and the sign-in methods slot. Safe to call twice. Run it before
 * the first render, so that the first API call of the boot finds everything in place.
 *
 * A 401 on a download is handed to the same sign-out as any API call: a fresh authenticated read of /me. If the
 * current token is really dead, the API client announces it and the auth core signs the person out; if the 401 was for
 * a token that has already been replaced (another person signed in since the download began), nothing happens, so
 * the new person is never signed out by the old one's download.
 */
export function configureShell(): void {
  configureApi({
    baseUrl: env.apiBase,
    appVersion: env.appVersion,
    buildNumber: env.buildNumber,
    platform: env.platform,
    getToken: getSessionToken,
    getDeviceId,
  });
  void getDeviceId().then(
    (id) => {
      cachedDeviceId = id;
    },
    () => undefined,
  );
  configureFiles({
    onUnauthorized: () => {
      void refreshMe();
    },
    headers: filesHeaders,
  });
  registerDownloadsWipe(registerWipeHook);
  setSigninMethodsComponent(SigninMethods);
}

// ---------------------------------------------------------------------------------------------------------
// The outbox
// ---------------------------------------------------------------------------------------------------------

/** What the API client offers the outbox. Narrower than `api`, so tests pass a fake. */
export interface OutboxApi {
  request: typeof api.request;
  upload: typeof api.upload;
}

function refusal(code: string, message: string): SendResult {
  return { status: 400, error: { status: 400, code, message } };
}

/** Text fields of a multipart body: arrays as `key[]`, objects as `key[sub]` (what PHP reads back). */
function appendFields(form: FormData, key: string, value: unknown): void {
  if (value === undefined || value === null) return;
  if (Array.isArray(value)) {
    value.forEach((item) => appendFields(form, `${key}[]`, item));
    return;
  }
  if (typeof value === 'object') {
    for (const [name, inner] of Object.entries(value)) appendFields(form, `${key}[${name}]`, inner);
    return;
  }
  form.append(key, typeof value === 'boolean' ? (value ? '1' : '0') : String(value));
}

/** The multipart form of an entry, or a refusal when a file it needs is gone. */
function formFor(entry: OutboxEntry): FormData | SendResult {
  const form = new FormData();
  if (entry.body !== null && typeof entry.body === 'object' && !Array.isArray(entry.body)) {
    for (const [name, value] of Object.entries(entry.body)) appendFields(form, name, value);
  }
  for (const file of entry.files) {
    const source: FormFileSource = { uri: file.uri, name: file.name, type: file.type };
    try {
      const prepared = toFormFile(source);
      // A copy in the app's own cache can be cleaned away (a wipe, or the system): that entry can never be sent.
      if (prepared.uri.startsWith('file://') && nativeFs.isCacheUri(prepared.uri) && !nativeFs.exists(prepared.uri)) {
        return refusal('unsendable', 'The file for this change is no longer on the phone.');
      }
      appendFile(form, file.field, source);
    } catch {
      return refusal('unsendable', 'The file for this change could not be read.');
    }
  }
  return form;
}

/**
 * The outbox's send function: one entry becomes one API call, with the entry id as `Idempotency-Key`, so a retry after
 * a lost answer is replayed by the server and never applied twice (review focus 3). An entry with files goes out as a
 * multipart upload. An HTTP error is answered as a status (the outbox decides what it means); a failure that never
 * reached the server comes back as status 0; a local failure that will never pass (a file that is gone) is a refusal
 * with status 400 and code `unsendable`, so that it ends the entry instead of holding the whole queue.
 */
export function createOutboxSend(client: OutboxApi = api): SendFn {
  return async (entry, { signal }) => {
    try {
      if (entry.files.length > 0) {
        if (entry.method === 'DELETE') return refusal('unsendable', 'A delete cannot carry files.');
        const form = formFor(entry);
        if (!(form instanceof FormData)) return form;
        const { data } = await client.upload(entry.path, form, { method: entry.method, idempotencyKey: entry.id, signal });
        return { status: data === null ? 204 : 200, data };
      }
      const { data } = await client.request(entry.method, entry.path, {
        body: entry.body ?? undefined,
        idempotencyKey: entry.id,
        signal,
      });
      return { status: data === null ? 204 : 200, data };
    } catch (error) {
      if (!isApiError(error)) throw error;
      return {
        status: error.status,
        error: { status: error.status, code: error.code, message: error.message, fields: error.fields, reason: error.reason ?? undefined },
        ...(error.retryAfter !== null ? { retryAfter: error.retryAfter } : {}),
      };
    }
  };
}

/** The signed-in person's id as the outbox wants it (a string), or null. */
export function sessionUserId(): string | null {
  const id = getSession().userId;
  return id === null || id === undefined ? null : String(id);
}

export interface ShellOutboxOptions {
  /** Defaults to the SQLite database. Tests pass `createMemoryDb()`. */
  db?: Db;
  send?: SendFn;
  now?: () => number;
}

/** The app's one outbox: the registry's handlers, the signed-in person, the shared NetInfo monitor. */
export function createShellOutbox(options: ShellOutboxOptions = {}): Outbox {
  const monitor = getNetMonitor();
  return createOutbox({
    db: options.db ?? createExpoDb(),
    send: options.send ?? createOutboxSend(),
    now: options.now ?? Date.now,
    isOnline: monitor.isOnline,
    subscribeOnline: monitor.subscribe,
    getHandler: (module, kind) => getRegistry().outboxHandler(module, kind),
    getUserId: sessionUserId,
  });
}

// ---------------------------------------------------------------------------------------------------------
// Realtime
// ---------------------------------------------------------------------------------------------------------

/**
 * The realtime manager's config from the settings. The pulse runs when `versions` is on; the socket opens only when
 * `socket` is on as well and the relay's host and key are known. Settings that are not known yet switch everything off.
 */
export function buildRealtimeConfig(settings: AppSettings | null): RealtimeConfig {
  const realtime = settings?.realtime;
  const versions = realtime?.versions === true;
  const host = realtime?.host?.trim() ?? '';
  const key = realtime?.key?.trim() ?? '';
  const pollSeconds = realtime?.poll_seconds;
  return {
    versions,
    socket: versions && realtime?.socket === true && host !== '' && key !== '',
    scheme: realtime?.scheme ?? 'https',
    host,
    port: realtime?.port ?? 443,
    key,
    pollSeconds: typeof pollSeconds === 'number' && Number.isFinite(pollSeconds) && pollSeconds > 0 ? pollSeconds : 30,
  };
}

/** POST /broadcasting/auth: the signature for the person's own channel. The answer is the bare `{auth}` shape. */
export async function authorizeChannel(socketId: string, channelName: string): Promise<ChannelAuthorization> {
  const { data } = await api.post<ChannelAuthorization>('/broadcasting/auth', { socket_id: socketId, channel_name: channelName });
  return data;
}

/** GET /sync/pulse: one version per module, and which of them came from a shared scope. */
export async function fetchPulse(signal: AbortSignal): Promise<PulseAnswer> {
  const { data } = await api.get<PulseAnswer>('/sync/pulse', { signal });
  return data;
}

/** A counts read younger than this is as good as the pulse answer: the pulse does not ask them again. */
export const PULSE_COUNTS_FRESH_MS = 2_000;

/**
 * The pulse read the shell hands to the realtime manager: the same `GET /sync/pulse`, and with every answer the Inbox counts
 * (`['notification', 'counts']`) are made stale, so the Inbox badge, the app icon and Home's "Needs you" rows catch up even when
 * no module's version moved. A pulse notice only exists for a module whose version rose, and some changes (an approval made on
 * the website before Wave B's hooks) move none. The pulse runs only while the socket is not live, so this costs one counts read
 * per poll, and only for a screen that has the counts mounted.
 *
 * Two cases change nothing, so one change is never read twice: a failed pulse, and counts that are being read right now or were
 * read less than `PULSE_COUNTS_FRESH_MS` ago (the start-up read and the first pulse answer arrive together).
 */
export function createPulseFetcher(
  client: QueryClient,
  fetcher: RealtimeDeps['fetchPulse'] = fetchPulse,
  now: () => number = Date.now,
): RealtimeDeps['fetchPulse'] {
  return async (signal) => {
    const answer = await fetcher(signal);
    const counts = keys('notification').counts();
    const state = client.getQueryState(counts);
    const recent = state !== undefined && (state.fetchStatus === 'fetching' || (state.status === 'success' && now() - state.dataUpdatedAt < PULSE_COUNTS_FRESH_MS));
    if (!recent) void invalidateForNotice(client, [counts]);
    return answer;
  };
}

export interface NoticeDeps {
  client: QueryClient;
  noticeKeys: (notice: ModuleNotice) => QueryKey[];
  refreshMe: () => unknown;
  refreshSettings: (options: { force: boolean }) => unknown;
}

/**
 * What a delivered list of change notices does. Each module's keys (from its manifest, or the default ones) are made
 * stale together, so that only the mounted queries refetch, once. A `me` or `settings` notice reads /me again (the
 * capabilities, the forced step and the shared flag come from there); a `settings` notice also reads the app settings.
 */
export function handleNotices(notices: readonly RealtimeNotice[], deps: NoticeDeps): void {
  const keys: QueryKey[] = [];
  let me = false;
  let settings = false;
  for (const notice of notices) {
    if (notice.module === 'me' || notice.module === 'settings') me = true;
    if (notice.module === 'settings') settings = true;
    keys.push(...deps.noticeKeys(notice));
  }
  if (me) void deps.refreshMe();
  if (settings) void deps.refreshSettings({ force: true });
  if (keys.length > 0) void invalidateForNotice(deps.client, keys);
}

export interface RealtimeSyncState {
  /** The session is open (signed in or locked): the pulse and the socket may run. */
  active: boolean;
  /** users.id */
  userId: number | string | null;
  settings: AppSettings | null;
}

export interface RealtimeControllerDeps {
  create?: (deps: RealtimeDeps) => Realtime;
  fetchPulse?: RealtimeDeps['fetchPulse'];
  authorize?: RealtimeDeps['authorize'];
  onNotices: RealtimeDeps['onNotices'];
  appState?: RealtimeDeps['appState'];
  netInfo?: RealtimeDeps['netInfo'];
  random?: RealtimeDeps['random'];
  timers?: RealtimeDeps['timers'];
  onError?: RealtimeDeps['onError'];
}

export interface RealtimeController {
  /** Brings the manager in line with the state: made and started for a signed-in person, updated when the settings change, stopped otherwise. */
  sync(state: RealtimeSyncState): void;
  stop(): void;
  /** The manager now, for tests. */
  current(): Realtime | null;
}

/**
 * Keeps one realtime manager per signed-in person. It is made when a person is signed in and the settings are known,
 * started at once (the manager itself decides between the pulse and the socket from its config), given every change of
 * the settings (a change from socket on to off closes the socket and leaves the pulse running), and stopped at sign-out
 * and when the person changes.
 */
export function createRealtimeController(deps: RealtimeControllerDeps): RealtimeController {
  const create = deps.create ?? createRealtime;
  let manager: Realtime | null = null;
  let managerUser: string | null = null;
  let lastConfig = '';

  const stop = (): void => {
    if (manager) manager.stop();
    manager = null;
    managerUser = null;
    lastConfig = '';
  };

  return {
    sync(state) {
      const wanted = state.active && state.userId !== null && state.userId !== undefined ? String(state.userId) : null;
      if (wanted === null || state.settings === null) {
        stop();
        return;
      }
      const config = buildRealtimeConfig(state.settings);
      const signature = JSON.stringify(config);
      if (manager && managerUser === wanted) {
        if (signature !== lastConfig) {
          lastConfig = signature;
          manager.updateConfig(config);
        }
        return;
      }
      stop();
      managerUser = wanted;
      lastConfig = signature;
      manager = create({
        config,
        userId: wanted,
        authorize: deps.authorize ?? authorizeChannel,
        fetchPulse: deps.fetchPulse ?? fetchPulse,
        onNotices: deps.onNotices,
        appState: deps.appState ?? AppState,
        netInfo: deps.netInfo ?? (NetInfo as unknown as RealtimeDeps['netInfo']),
        random: deps.random,
        timers: deps.timers,
        onError: deps.onError,
      });
      manager.start();
    },
    stop,
    current: () => manager,
  };
}

// ---------------------------------------------------------------------------------------------------------
// Links and push taps
// ---------------------------------------------------------------------------------------------------------

/** The part of expo-router's router the shell uses to open a link. */
export interface LinkRouter {
  push(href: string): void;
  navigate(href: string): void;
}

function isTabRoute(route: string): boolean {
  return TAB_NAMES.some((tab) => route === `/(tabs)/${tab}` || route.startsWith(`/(tabs)/${tab}?`));
}

export type OpenOutcome = 'opened' | 'pending' | 'ignored';

export interface LinkDeps {
  router: LinkRouter;
  /** Defaults to the session store. */
  getState?: () => { status: string; me: { capabilities: readonly string[] } | null };
  /** Defaults to the shared registry. */
  resolveWebUrl?: (url: string) => string | null;
  /** False in web mode and while an update is required. Defaults to `canOpenAppScreens`. */
  canOpen?: () => boolean;
}

/** True when a link can be resolved now: somebody is signed in, unlocked, with their capabilities known. */
function canResolveNow(state: { status: string; me: unknown }): boolean {
  return state.status === 'signedIn' && state.me !== null && state.me !== undefined;
}

/**
 * Resolves a link (a push tap, a universal link, a coraflow:// link, a web path) with the person's capabilities.
 * `{route}` is opened (a tab is switched to, anything else is pushed), `{fallback:'inbox'}` shows the Inbox (with the row of the
 * push highlighted when it had a notification id), and
 * `{ignored}` does nothing. A link that arrives before the person is signed in and unlocked is kept in the pending slot
 * instead (the shell opens it after unlock). In web mode and while an update is required no native screen may open, so the
 * link is dropped: neither opened nor kept (see `linkGate.ts`).
 */
export function openLinkInput(input: LinkInput, deps: LinkDeps): OpenOutcome {
  if (!(deps.canOpen ?? canOpenAppScreens)()) return 'ignored';
  const state = (deps.getState ?? getSession)();
  if (!canResolveNow(state)) return setPendingLink(input) ? 'pending' : 'ignored';

  const registry = getRegistry();
  const caps = createCaps(state.me?.capabilities ?? []);
  const result = resolveLink(input, { resolveWebUrl: deps.resolveWebUrl ?? registry.resolveWebUrl, can: caps.can });
  if ('ignored' in result) return 'ignored';
  if ('fallback' in result) {
    // A push that names a notification and no screen shows the Inbox with that row in view (the Inbox tab reads `highlight`).
    deps.router.navigate(result.notificationId === undefined ? INBOX_ROUTE : `${INBOX_ROUTE}?highlight=${encodeURIComponent(result.notificationId)}`);
    return 'opened';
  }
  if (isTabRoute(result.route)) deps.router.navigate(result.route);
  else deps.router.push(result.route);
  return 'opened';
}

// ---------------------------------------------------------------------------------------------------------
// Wipe hooks
// ---------------------------------------------------------------------------------------------------------

export interface WipeDeps {
  client: QueryClient;
  /** The app's outbox, or null before it exists. */
  getOutbox: () => Outbox | null;
  /** Test seams: the signed-in person (defaults to the session) and the clock. */
  getUserId?: () => string | null;
  now?: () => number;
}

/** How long after a 401 the wipe that follows it still counts as "the token expired". The auth core starts it at once. */
export const EXPIRY_WIPE_WINDOW_MS = 30_000;

/**
 * What goes with every sign-out, 401 and "End shift", through the storage wipe: the query cache (memory and disk), the
 * outbox, and a link that was waiting for a sign-in. The downloads have their own hook (`registerDownloadsWipe` in
 * configureShell). Returns the function that removes them.
 *
 * The outbox is emptied for every person on the phone, not only the one signed in, so that the next person finds
 * nothing of anyone before them. One exception (plan section 9.5: "401 -> pause until the same user signs in again";
 * only a sign-out the person confirmed loses entries): when the wipe comes from a 401 (`auth:expired`, such as an idle
 * token or a changed password) on a personal phone (the wipe keeps the device secrets), the expiring person's own
 * entries stay. Their queue is paused (no token) and resumes when the same person signs in again; nobody else's entries
 * are ever sent for them. On a shared phone, and for every other wipe, everything goes.
 */
export function registerShellWipeHooks(deps: WipeDeps): () => void {
  const getUserId = deps.getUserId ?? sessionUserId;
  const now = deps.now ?? Date.now;
  /** The person whose token the server just refused, and when. Consumed by the next wipe. */
  let expired: { userId: string; at: number } | null = null;

  const stopExpired = apiEvents.on('auth:expired', () => {
    const userId = getUserId();
    expired = userId === null ? null : { userId, at: now() };
  });

  const stops = [
    registerWipeHook('shell.query', () => clearAll(deps.client)),
    registerWipeHook('shell.outbox', async (options) => {
      const seen = expired;
      expired = null;
      const outbox = deps.getOutbox();
      if (!outbox) return;
      const current = getUserId();
      const keep =
        options.keepDeviceSecrets && seen !== null && now() - seen.at <= EXPIRY_WIPE_WINDOW_MS && current === seen.userId
          ? seen.userId
          : null;
      const entries = await outbox.list({ allUsers: true, states: ['pending', 'sending', 'done', 'dead'] });
      for (const userId of new Set(entries.map((entry) => entry.userId))) {
        if (userId !== keep) await outbox.clear(userId);
      }
    }),
    registerWipeHook('shell.links', () => {
      clearPendingLink();
    }),
  ];
  return () => {
    stopExpired();
    for (const stop of stops) stop();
  };
}

/** Re-reads the settings (a copy younger than 5 minutes is reused). Used at launch, on foreground and when the connection returns. */
export function refreshSettingsQuietly(): void {
  void refreshSettings();
}
