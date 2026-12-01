import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { Paths } from 'expo-file-system';

import { ApiError, api, apiEvents, configureApi } from '@/lib/api';
import { resetApiConfig } from '@/lib/api/config';
import { createFakeFetch, errorBody } from '@/lib/api/testing/fakeFetch';
import { parseAppSettings, type AppSettings } from '@/lib/auth';
import { resetAuthForTests, useSessionStore } from '@/lib/auth/session';
import { clearPendingLink, hasPendingLink, setPendingLink, takePendingLink } from '@/lib/links';
import { createRegistry } from '@/lib/modules';
import { fakeManifest } from '@/lib/modules/testing';
import { createMemoryDb, type OutboxEntry } from '@/lib/outbox';
import { wipeUserData } from '@/lib/storage';
import { getSigninMethodsComponent } from '@/features/signin/slots';
import { SigninMethods } from '@/features/signin/methods';

import { setNetMonitorForTests } from '../network';
import {
  EXPIRY_WIPE_WINDOW_MS,
  buildRealtimeConfig,
  configureShell,
  createOutboxSend,
  PULSE_COUNTS_FRESH_MS,
  createPulseFetcher,
  createShellOutbox,
  handleNotices,
  openLinkInput,
  registerShellWipeHooks,
  sessionUserId,
} from '../wiring';

let mockRegistry = createRegistry([]);
jest.mock('@/lib/modules/installed', () => ({
  getRegistry: () => mockRegistry,
  getInstalledManifests: () => [],
  resetRegistryForTests: () => undefined,
}));

jest.mock('@/lib/device', () => ({
  getDeviceId: jest.fn(async () => 'dev-1'),
  getDeviceInfo: jest.fn(async () => ({ id: 'dev-1', name: 'Test Phone', platform: 'ios', app_version: '3.0.0', os_version: '18.0' })),
}));

const BASE = 'https://portal.test/api/v1';

const entry = (over: Partial<OutboxEntry> = {}): OutboxEntry => ({
  id: 'entry-1',
  userId: '7',
  module: 'exit_pass',
  kind: 'approve',
  method: 'POST',
  path: '/exit-passes/12/approve',
  body: { note: 'ok' },
  files: [],
  dependsOn: null,
  notBefore: null,
  createdAt: 1,
  attempts: 1,
  nextAt: null,
  state: 'sending',
  lastError: null,
  ...over,
});

const signal = () => new AbortController().signal;

function wireClient(fake: ReturnType<typeof createFakeFetch>, token: string | null = 'token-A') {
  configureApi({
    baseUrl: BASE,
    appVersion: '3.0.0',
    buildNumber: '200',
    platform: 'ios',
    getToken: async () => token,
    getDeviceId: async () => 'dev-1',
    fetch: fake.fetch,
    random: () => 0,
  });
}

beforeEach(() => {
  resetApiConfig();
  apiEvents.clear();
  resetAuthForTests();
  clearPendingLink();
  mockRegistry = createRegistry([]);
  setNetMonitorForTests({ isOnline: () => true, subscribe: () => () => undefined });
});

afterEach(() => setNetMonitorForTests(null));

describe('configureShell', () => {
  it('configures the API client with the token getter, the device id and the build facts', async () => {
    configureShell();
    const fake = createFakeFetch();
    configureApi({ fetch: fake.fetch, random: () => 0 });
    fake.enqueue({ json: { data: { ok: true } } });

    await api.get('/ping');

    const request = fake.calls[0];
    expect(request.url).toMatch(/\/api\/v1\/ping$/);
    expect(request.headers['x-device-id']).toBe('dev-1');
    expect(request.headers['user-agent']).toMatch(/^CoraFlow\/\S+ \((ios|android); build \S+\) CoraFlowSignin\/3$/);
    expect(request.headers['x-app-version']).toBeTruthy();
  });

  it('registers the sign-in methods in the slot of the sign-in screens, and is safe to call twice', () => {
    configureShell();
    configureShell();
    expect(getSigninMethodsComponent()).toBe(SigninMethods);
  });
});

describe('the outbox send function', () => {
  it('sends an entry through the API client with the entry id as Idempotency-Key', async () => {
    const fake = createFakeFetch();
    wireClient(fake);
    fake.enqueue({ json: { data: { id: 5 } } });

    const result = await createOutboxSend()(entry(), { signal: signal() });

    expect(result).toEqual({ status: 200, data: { id: 5 } });
    const request = fake.calls[0];
    expect(request.method).toBe('POST');
    expect(request.url).toBe(`${BASE}/exit-passes/12/approve`);
    expect(request.headers['idempotency-key']).toBe('entry-1');
    expect(request.headers.authorization).toBe('Bearer token-A');
    expect(JSON.parse(String(request.body))).toEqual({ note: 'ok' });
  });

  it('answers 204 for an answer with no body', async () => {
    const fake = createFakeFetch();
    wireClient(fake);
    fake.enqueue({ status: 204 });
    expect(await createOutboxSend()(entry({ method: 'DELETE', body: null }), { signal: signal() })).toEqual({ status: 204, data: null });
  });

  it('answers an HTTP error as a status, with the server fields, instead of throwing', async () => {
    const fake = createFakeFetch();
    wireClient(fake);
    fake.enqueue({ status: 422, json: errorBody('validation_failed', 'Check the form.', { fields: { note: ['Required.'] } }) });
    const result = await createOutboxSend()(entry(), { signal: signal() });
    expect(result.status).toBe(422);
    expect(result.error).toMatchObject({ code: 'validation_failed', message: 'Check the form.', fields: { note: ['Required.'] } });
  });

  it('passes Retry-After on, in seconds', async () => {
    const fake = createFakeFetch();
    wireClient(fake);
    fake.enqueue({ status: 429, headers: { 'Retry-After': '7' }, json: errorBody('rate_limited', 'Slow down.') });
    expect(await createOutboxSend()(entry(), { signal: signal() })).toMatchObject({ status: 429, retryAfter: 7 });
  });

  it('answers status 0 when no answer came back, so the outbox retries', async () => {
    const fake = createFakeFetch();
    wireClient(fake);
    fake.enqueue({ networkError: true });
    expect(await createOutboxSend()(entry(), { signal: signal() })).toMatchObject({ status: 0, error: { code: 'network' } });
  });

  it('lets an error that is not an API error through (the outbox counts it as no answer)', async () => {
    const send = createOutboxSend({
      request: jest.fn(async () => {
        throw new TypeError('boom');
      }) as unknown as typeof api.request,
      upload: jest.fn() as unknown as typeof api.upload,
    });
    await expect(send(entry(), { signal: signal() })).rejects.toThrow('boom');
  });

  it('sends files as a multipart upload with the text fields and the method of the entry', async () => {
    const upload = jest.fn(async () => ({ data: { id: 1 }, meta: {} }));
    const send = createOutboxSend({ request: jest.fn() as unknown as typeof api.request, upload: upload as unknown as typeof api.upload });

    const result = await send(
      entry({
        method: 'PATCH',
        path: '/me/profile',
        body: { name: 'Test', tags: ['a', 'b'], nested: { x: 1 }, skip: null, flag: true },
        files: [{ field: 'photo', uri: 'file:///elsewhere/photo.jpg', name: 'photo.jpg', type: 'image/jpeg' }],
      }),
      { signal: signal() },
    );

    expect(result).toEqual({ status: 200, data: { id: 1 } });
    const [path, form, options] = upload.mock.calls[0] as unknown as [string, FormData, { method: string; idempotencyKey: string }];
    expect(path).toBe('/me/profile');
    expect(options).toMatchObject({ method: 'PATCH', idempotencyKey: 'entry-1' });
    const parts = Array.from((form as unknown as { entries(): Iterable<[string, unknown]> }).entries()).map(([name, value]) => [name, typeof value === 'string' ? value : 'file']);
    const names = parts.map(([name]) => name);
    expect(parts).toEqual(
      expect.arrayContaining([
        ['name', 'Test'],
        ['tags[]', 'a'],
        ['tags[]', 'b'],
        ['nested[x]', '1'],
        ['flag', '1'],
      ]),
    );
    expect(names).toContain('photo');
    expect(names).not.toContain('skip');
  });

  it('refuses an entry whose file is gone from the cache, as a local failure that will never pass', async () => {
    const upload = jest.fn();
    const send = createOutboxSend({ request: jest.fn() as unknown as typeof api.request, upload: upload as unknown as typeof api.upload });
    const result = await send(
      entry({ files: [{ field: 'photo', uri: `${Paths.cache.uri}ImagePicker/gone.jpg`, name: 'gone.jpg', type: 'image/jpeg' }] }),
      { signal: signal() },
    );
    expect(result).toMatchObject({ status: 400, error: { code: 'unsendable' } });
    expect(upload).not.toHaveBeenCalled();
  });

  it('refuses a file it cannot read, and a delete that carries files', async () => {
    const upload = jest.fn();
    const send = createOutboxSend({ request: jest.fn() as unknown as typeof api.request, upload: upload as unknown as typeof api.upload });
    const badFile = await send(entry({ files: [{ field: 'photo', uri: 'https://example.test/a.jpg', name: 'a.jpg', type: 'image/jpeg' }] }), { signal: signal() });
    expect(badFile).toMatchObject({ status: 400, error: { code: 'unsendable' } });
    const withDelete = await send(
      entry({ method: 'DELETE', files: [{ field: 'photo', uri: 'file:///elsewhere/a.jpg', name: 'a.jpg', type: 'image/jpeg' }] }),
      { signal: signal() },
    );
    expect(withDelete).toMatchObject({ status: 400, error: { code: 'unsendable' } });
    expect(upload).not.toHaveBeenCalled();
  });
});

describe('the shell outbox', () => {
  const approved = jest.fn();

  beforeEach(() => {
    approved.mockReset();
    mockRegistry = createRegistry([fakeManifest('exit_pass', { outbox: { approve: { onDone: approved } } })]);
    useSessionStore.setState({ status: 'signedIn', userId: 7 });
  });

  it('knows the signed-in person as a string', () => {
    expect(sessionUserId()).toBe('7');
    useSessionStore.setState({ userId: null });
    expect(sessionUserId()).toBeNull();
  });

  it('sends a queued write once, with its entry id as Idempotency-Key, and calls the module handler', async () => {
    const fake = createFakeFetch();
    wireClient(fake);
    fake.enqueue({ json: { data: { id: 5 } } });
    const outbox = createShellOutbox({ db: createMemoryDb() });
    await outbox.start();

    const id = await outbox.enqueue({ module: 'exit_pass', kind: 'approve', method: 'POST', path: '/exit-passes/12/approve', body: { note: 'ok' } });
    await outbox.flush();

    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0].headers['idempotency-key']).toBe(id);
    expect(approved).toHaveBeenCalledWith(expect.objectContaining({ id, module: 'exit_pass', kind: 'approve' }), { id: 5 });
    expect(await outbox.pendingCount()).toBe(0);
    outbox.stop();
  });

  it('a lost answer is retried with the same Idempotency-Key', async () => {
    const fake = createFakeFetch();
    wireClient(fake);
    fake.enqueue({ networkError: true }, { json: { data: { id: 5 } } });
    let now = 1_000_000;
    const outbox = createShellOutbox({ db: createMemoryDb(), now: () => now });
    await outbox.start();

    const id = await outbox.enqueue({ module: 'exit_pass', kind: 'approve', method: 'POST', path: '/exit-passes/12/approve' });
    await outbox.flush();
    expect(fake.calls).toHaveLength(1);
    expect(await outbox.pendingCount()).toBe(1);

    now += 10_000;
    await outbox.flush();
    expect(fake.calls).toHaveLength(2);
    expect(fake.calls[1].headers['idempotency-key']).toBe(id);
    expect(fake.calls[1].headers['idempotency-key']).toBe(fake.calls[0].headers['idempotency-key']);
    expect(await outbox.pendingCount()).toBe(0);
    outbox.stop();
  });
});

describe('buildRealtimeConfig', () => {
  const settings = (realtime: Record<string, unknown>): AppSettings => parseAppSettings({ realtime }) as AppSettings;

  it('is all off while the settings are not known', () => {
    expect(buildRealtimeConfig(null)).toMatchObject({ versions: false, socket: false, host: '', key: '' });
  });

  it('pulse on, socket off: versions true, socket false', () => {
    expect(buildRealtimeConfig(settings({ versions: true, socket: false, host: 'relay.test', key: 'k', poll_seconds: 45 }))).toMatchObject({
      versions: true,
      socket: false,
      pollSeconds: 45,
      host: 'relay.test',
      key: 'k',
    });
  });

  it('opens the socket only when versions and socket are both on and the relay is known', () => {
    expect(buildRealtimeConfig(settings({ versions: true, socket: true, host: 'relay.test', key: 'k' })).socket).toBe(true);
    expect(buildRealtimeConfig(settings({ versions: false, socket: true, host: 'relay.test', key: 'k' })).socket).toBe(false);
    expect(buildRealtimeConfig(settings({ versions: true, socket: true, host: null, key: 'k' })).socket).toBe(false);
    expect(buildRealtimeConfig(settings({ versions: true, socket: true, host: 'relay.test', key: null })).socket).toBe(false);
  });

  it('renames poll_seconds to pollSeconds and falls back to 30', () => {
    expect(buildRealtimeConfig(settings({ versions: true, poll_seconds: 60 })).pollSeconds).toBe(60);
    expect(buildRealtimeConfig(settings({ versions: true, poll_seconds: 0 })).pollSeconds).toBe(30);
  });
});

describe('handleNotices', () => {
  const makeDeps = () => {
    const client = new QueryClient();
    const spy = jest.spyOn(client, 'invalidateQueries').mockResolvedValue(undefined);
    const noticeKeys = jest.fn((notice: { module: string; id: number | string | null }) => [[notice.module, 'list'], [notice.module, 'detail', notice.id]]);
    const refreshMe = jest.fn();
    const refreshSettings = jest.fn();
    return { client, spy, noticeKeys, refreshMe, refreshSettings, deps: { client, noticeKeys, refreshMe, refreshSettings } };
  };

  it('asks the registry for each notice, and invalidates only mounted queries once for the whole list', async () => {
    const t = makeDeps();
    handleNotices(
      [
        { module: 'exit_pass', entity: 'pass', id: 12, action: 'approved', version: 5 },
        { module: 'task', entity: 'task', id: 3, action: 'created', version: 5 },
      ],
      t.deps as never,
    );
    expect(t.noticeKeys).toHaveBeenCalledTimes(2);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(t.spy).toHaveBeenCalledTimes(1);
    expect(t.spy.mock.calls[0][0]).toMatchObject({ refetchType: 'active' });
    expect(t.refreshMe).not.toHaveBeenCalled();
  });

  it('a "me" notice reads /me again', () => {
    const t = makeDeps();
    handleNotices([{ module: 'me', entity: 'capabilities', id: null, action: 'updated', version: 6 }], t.deps as never);
    expect(t.refreshMe).toHaveBeenCalledTimes(1);
    expect(t.refreshSettings).not.toHaveBeenCalled();
  });

  it('a "settings" notice reads /me and the app settings again, once for several notices', () => {
    const t = makeDeps();
    handleNotices(
      [
        { module: 'settings', entity: 'app', id: null, action: 'updated', version: 7 },
        { module: 'settings', entity: 'mobile_menu', id: null, action: 'updated', version: 7 },
      ],
      t.deps as never,
    );
    expect(t.refreshMe).toHaveBeenCalledTimes(1);
    expect(t.refreshSettings).toHaveBeenCalledWith({ force: true });
    expect(t.refreshSettings).toHaveBeenCalledTimes(1);
  });
});

describe('openLinkInput', () => {
  const router = () => ({ push: jest.fn(), navigate: jest.fn() });
  const signedIn = (capabilities: string[] = []) => () => ({ status: 'signedIn', me: { capabilities } });

  it('opens a module screen the person may open', () => {
    const r = router();
    expect(openLinkInput({ route: '/m/exit_pass/12' }, { router: r, getState: signedIn(['exit_pass.access']) })).toBe('opened');
    expect(r.push).toHaveBeenCalledWith('/m/exit_pass/12');
  });

  it('switches to a tab instead of pushing it', () => {
    const r = router();
    openLinkInput({ route: '/(tabs)/apps' }, { router: r, getState: signedIn() });
    expect(r.navigate).toHaveBeenCalledWith('/(tabs)/apps');
    expect(r.push).not.toHaveBeenCalled();
  });

  it('shows the Inbox for a route the person may not open, and for an unknown web path', () => {
    const r = router();
    openLinkInput({ route: '/m/exit_pass/12' }, { router: r, getState: signedIn() });
    openLinkInput('/nothing-here', { router: r, getState: signedIn(), resolveWebUrl: () => null });
    expect(r.navigate).toHaveBeenCalledTimes(2);
    expect(r.navigate).toHaveBeenCalledWith('/(tabs)/inbox');
  });

  it('shows the Inbox with the row highlighted when a push has a notification id and no route that opens', () => {
    const r = router();
    expect(openLinkInput({ url: '/nothing-here', notification_id: '42' }, { router: r, getState: signedIn(), resolveWebUrl: () => null })).toBe('opened');
    expect(r.navigate).toHaveBeenCalledWith('/(tabs)/inbox?highlight=42');
    expect(r.push).not.toHaveBeenCalled();
    // A route the person may not open lands in the same place, still with the row to show.
    openLinkInput({ route: '/m/exit_pass/12', notification_id: '43' }, { router: r, getState: signedIn() });
    expect(r.navigate).toHaveBeenLastCalledWith('/(tabs)/inbox?highlight=43');
  });

  it('never puts anything unsafe into the highlight parameter', () => {
    const r = router();
    openLinkInput({ url: '/nothing-here', notification_id: 'a b&c=d' }, { router: r, getState: signedIn(), resolveWebUrl: () => null });
    // The id is not a plain token, so the router drops it and the Inbox opens without a highlight.
    expect(r.navigate).toHaveBeenLastCalledWith('/(tabs)/inbox');
  });

  it('turns a web path into an app route through the registry', () => {
    const r = router();
    openLinkInput('/exitpass/42', {
      router: r,
      getState: signedIn(['exit_pass.access']),
      resolveWebUrl: (url) => (url === '/exitpass/42' ? '/m/exit_pass/42' : null),
    });
    expect(r.push).toHaveBeenCalledWith('/m/exit_pass/42');
  });

  it('keeps a link that arrives before sign-in, unlock or the capabilities, and navigates nowhere', () => {
    const r = router();
    for (const getState of [
      () => ({ status: 'signedOut', me: null }),
      () => ({ status: 'locked', me: { capabilities: ['exit_pass.access'] } }),
      () => ({ status: 'booting', me: null }),
      () => ({ status: 'signedIn', me: null }),
    ]) {
      clearPendingLink();
      expect(openLinkInput({ route: '/m/exit_pass/12', notification_id: '9' }, { router: r, getState })).toBe('pending');
      expect(hasPendingLink()).toBe(true);
    }
    expect(r.push).not.toHaveBeenCalled();
    expect(r.navigate).not.toHaveBeenCalled();
    expect(takePendingLink()).toMatchObject({ route: '/m/exit_pass/12' });
  });

  it('never keeps the sign-in callback of Google, and does nothing with it', () => {
    const r = router();
    expect(openLinkInput('coraflow://signin?code=abc', { router: r, getState: () => ({ status: 'signedOut', me: null }) })).toBe('ignored');
    expect(hasPendingLink()).toBe(false);
    expect(openLinkInput('coraflow://signin?code=abc', { router: r, getState: signedIn() })).toBe('ignored');
    expect(r.push).not.toHaveBeenCalled();
    expect(r.navigate).not.toHaveBeenCalled();
  });
});

describe('the wipe hooks', () => {
  it('a wipe clears the query cache, every outbox entry (also of another person) and a pending link', async () => {
    const client = new QueryClient();
    client.setQueryData(['exit_pass', 'list'], { data: [1, 2, 3] });
    useSessionStore.setState({ status: 'signedIn', userId: 7 });
    setNetMonitorForTests({ isOnline: () => false, subscribe: () => () => undefined });
    const outbox = createShellOutbox({ db: createMemoryDb() });
    await outbox.start();
    await outbox.enqueue({ module: 'exit_pass', kind: 'approve', method: 'POST', path: '/x' });
    useSessionStore.setState({ userId: 8 });
    await outbox.enqueue({ module: 'exit_pass', kind: 'approve', method: 'POST', path: '/y' });
    expect(await outbox.list({ allUsers: true })).toHaveLength(2);
    setPendingLink('/m/exit_pass/12');

    const stop = registerShellWipeHooks({ client, getOutbox: () => outbox });
    await wipeUserData({ keepDeviceSecrets: false });

    expect(client.getQueryData(['exit_pass', 'list'])).toBeUndefined();
    expect(await outbox.list({ allUsers: true })).toHaveLength(0);
    expect(hasPendingLink()).toBe(false);
    stop();
    outbox.stop();
  });

  describe('after a 401 (plan 9.5: the queue pauses until the same person signs in again)', () => {
    const expire = () => {
      const error = new ApiError({ status: 401, code: 'token_idle', message: 'Your session has ended.' });
      apiEvents.emit('auth:expired', { code: 'token_idle', status: 401, message: error.message, reason: null, error });
    };

    async function twoPeople() {
      setNetMonitorForTests({ isOnline: () => false, subscribe: () => () => undefined });
      useSessionStore.setState({ status: 'signedIn', userId: 8 });
      const outbox = createShellOutbox({ db: createMemoryDb() });
      await outbox.start();
      await outbox.enqueue({ module: 'exit_pass', kind: 'approve', method: 'POST', path: '/y' });
      useSessionStore.setState({ userId: 7 });
      await outbox.enqueue({ module: 'exit_pass', kind: 'approve', method: 'POST', path: '/x' });
      const users = async () => (await outbox.list({ allUsers: true })).map((e) => e.userId).sort();
      expect(await users()).toEqual(['7', '8']);
      return { outbox, users };
    }

    it('on a personal phone the expiring person keeps their own waiting writes; nobody else does', async () => {
      const { outbox, users } = await twoPeople();
      const stop = registerShellWipeHooks({ client: new QueryClient(), getOutbox: () => outbox });
      expire();
      await wipeUserData({ keepDeviceSecrets: true });
      expect(await users()).toEqual(['7']);

      // The mark is used once: the next wipe (a confirmed sign-out, say) empties the outbox.
      await wipeUserData({ keepDeviceSecrets: true });
      expect(await users()).toEqual([]);
      stop();
      outbox.stop();
    });

    it('on a shared phone a 401 still empties the whole outbox', async () => {
      const { outbox, users } = await twoPeople();
      const stop = registerShellWipeHooks({ client: new QueryClient(), getOutbox: () => outbox });
      expire();
      await wipeUserData({ keepDeviceSecrets: false });
      expect(await users()).toEqual([]);
      stop();
      outbox.stop();
    });

    it('a sign-out with no 401 before it, or long after one, empties the whole outbox', async () => {
      const { outbox, users } = await twoPeople();
      let now = 1_000;
      const stop = registerShellWipeHooks({ client: new QueryClient(), getOutbox: () => outbox, now: () => now });
      await wipeUserData({ keepDeviceSecrets: true });
      expect(await users()).toEqual([]);

      await outbox.enqueue({ module: 'exit_pass', kind: 'approve', method: 'POST', path: '/x' });
      expire();
      now += EXPIRY_WIPE_WINDOW_MS + 1;
      await wipeUserData({ keepDeviceSecrets: true });
      expect(await users()).toEqual([]);
      stop();
      outbox.stop();
    });

    it('keeps nothing when the person signed in at the wipe is not the one whose token expired', async () => {
      const { outbox, users } = await twoPeople();
      const stop = registerShellWipeHooks({ client: new QueryClient(), getOutbox: () => outbox });
      expire();
      useSessionStore.setState({ userId: 8 });
      await wipeUserData({ keepDeviceSecrets: true });
      expect(await users()).toEqual([]);
      stop();
      outbox.stop();
    });
  });

  it('survives an outbox that does not exist yet', async () => {
    const client = new QueryClient();
    const stop = registerShellWipeHooks({ client, getOutbox: () => null });
    await expect(wipeUserData()).resolves.toBeUndefined();
    stop();
  });
});

describe('createPulseFetcher', () => {
  const answer = { versions: { feed: 3 }, wide: [], poll_seconds: 30 };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

  /** A client with one mounted counts query that stays fresh for a minute: only an invalidation can make it ask again. */
  function mountedCounts() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    const counts = jest.fn(async () => ({ counts: {}, badge: 0, rows: [] }));
    const observer = new QueryObserver(client, { queryKey: ['notification', 'counts'], queryFn: counts, staleTime: 60_000 });
    const stop = observer.subscribe(() => undefined);
    return { client, counts, stop };
  }

  /** A clock that says the counts were read long ago. */
  const later = () => Date.now() + PULSE_COUNTS_FRESH_MS + 1;

  it('hands the pulse answer back untouched and asks the Inbox counts again, once per answer', async () => {
    const { client, counts, stop } = mountedCounts();
    await settle();
    expect(counts).toHaveBeenCalledTimes(1);

    const wrapped = createPulseFetcher(client, jest.fn(async () => answer), later);
    await expect(wrapped(new AbortController().signal)).resolves.toBe(answer);
    await settle();
    expect(counts).toHaveBeenCalledTimes(2);

    await wrapped(new AbortController().signal);
    await settle();
    expect(counts).toHaveBeenCalledTimes(3);
    stop();
  });

  it('does not ask again for counts that were read a moment ago (the start-up read and the first pulse arrive together)', async () => {
    const { client, counts, stop } = mountedCounts();
    await settle();
    expect(counts).toHaveBeenCalledTimes(1);

    const wrapped = createPulseFetcher(client, jest.fn(async () => answer));
    await wrapped(new AbortController().signal);
    await settle();
    expect(counts).toHaveBeenCalledTimes(1);
    stop();
  });

  it('does not restart counts that are being read right now', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    let release: () => void = () => undefined;
    const counts = jest.fn(() => new Promise<{ counts: object }>((resolve) => (release = () => resolve({ counts: {} }))));
    const observer = new QueryObserver(client, { queryKey: ['notification', 'counts'], queryFn: counts, staleTime: 60_000 });
    const stop = observer.subscribe(() => undefined);
    await settle();
    expect(counts).toHaveBeenCalledTimes(1);

    await createPulseFetcher(client, jest.fn(async () => answer), later)(new AbortController().signal);
    await settle();
    expect(counts).toHaveBeenCalledTimes(1);
    release();
    stop();
  });

  it('leaves the counts alone when the pulse itself fails, and passes the failure on', async () => {
    const { client, counts, stop } = mountedCounts();
    await settle();

    const failure = new Error('offline');
    const wrapped = createPulseFetcher(client, jest.fn(async () => Promise.reject(failure)), later);
    await expect(wrapped(new AbortController().signal)).rejects.toBe(failure);
    await settle();
    expect(counts).toHaveBeenCalledTimes(1);
    stop();
  });

  it('makes nothing stale when no screen has the counts at all', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    await expect(createPulseFetcher(client, jest.fn(async () => answer), later)(new AbortController().signal)).resolves.toBe(answer);
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });
});
