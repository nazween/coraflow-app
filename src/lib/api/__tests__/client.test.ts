import * as SecureStore from 'expo-secure-store';
import { resetApiConfig } from '../config';
import { api, ApiError, apiEvents, configureApi, newIdempotencyKey } from '../index';
import { createFakeFetch, errorBody, type FakeFetch } from '../testing/fakeFetch';
import type { ApiEventName, ApiEventPayload } from '../events';

const BASE = 'https://portal.example.test/api/v1';
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function setup(extra: Parameters<typeof configureApi>[0] = {}): FakeFetch {
  const fake = createFakeFetch();
  configureApi({
    baseUrl: BASE,
    getToken: () => 'token-A',
    getDeviceId: () => 'device-label-1',
    appVersion: '3.0.0',
    buildNumber: '212',
    platform: 'ios',
    fetch: fake.fetch,
    random: () => 0,
    ...extra,
  });
  return fake;
}

/** Records every event the client emits. */
function recordEvents() {
  const seen: { event: ApiEventName; payload: ApiEventPayload }[] = [];
  const names: ApiEventName[] = ['auth:expired', 'auth:forced', 'auth:forbidden', 'app:upgrade'];
  for (const event of names) apiEvents.on(event, (payload) => seen.push({ event, payload }));
  return seen;
}

/** Starts a promise, lets fake time run, and reports how it ended without leaving a rejection unhandled. */
async function settle<T>(promise: Promise<T>, ms = 10_000) {
  const outcome = promise.then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  await jest.advanceTimersByTimeAsync(ms);
  return outcome;
}

async function failure(promise: Promise<unknown>, ms?: number): Promise<ApiError> {
  const outcome = await settle(promise, ms);
  if (outcome.ok) throw new Error('expected the request to fail');
  expect(outcome.error).toBeInstanceOf(ApiError);
  return outcome.error as ApiError;
}

beforeEach(() => {
  jest.useFakeTimers();
  resetApiConfig();
  apiEvents.clear();
});

afterEach(() => {
  jest.useRealTimers();
  apiEvents.clear();
});

describe('envelope', () => {
  it('get returns {data, meta}', async () => {
    const fake = setup();
    fake.enqueue({ json: { data: [{ id: 1 }], meta: { next_cursor: 'abc', has_more: true } } });
    const result = await api.get<{ id: number }[]>('/feed');
    expect(result).toEqual({ data: [{ id: 1 }], meta: { next_cursor: 'abc', has_more: true } });
  });

  it('gives meta as {} when the server leaves it out', async () => {
    const fake = setup();
    fake.enqueue({ json: { data: { ok: true } } });
    expect(await api.get('/me')).toEqual({ data: { ok: true }, meta: {} });
  });

  it('keeps a null data', async () => {
    const fake = setup();
    fake.enqueue({ json: { data: null, meta: { replayed: true, refetch: true } } });
    expect(await api.post('/auth/pin/new', {})).toEqual({ data: null, meta: { replayed: true, refetch: true } });
  });

  it('accepts 201 Created', async () => {
    const fake = setup();
    fake.enqueue({ status: 201, json: { data: { id: 9 } } });
    expect((await api.post<{ id: number }>('/exit-passes', { reason: 'x' })).data).toEqual({ id: 9 });
  });

  it('treats 204 and an empty body as {data: null, meta: {}}', async () => {
    const fake = setup();
    fake.enqueue({ status: 204 }, { status: 200, text: '' });
    expect(await api.post('/auth/logout')).toEqual({ data: null, meta: {} });
    expect(await api.delete('/devices/5')).toEqual({ data: null, meta: {} });
  });

  it('passes a JSON answer without a data key (the socket channel auth) through as data', async () => {
    const fake = setup();
    fake.enqueue({ json: { auth: 'key:signature' } });
    expect(await api.post('/broadcasting/auth', { socket_id: '1.2' })).toEqual({
      data: { auth: 'key:signature' },
      meta: {},
    });
  });

  it('every verb sends its own HTTP method', async () => {
    const fake = setup();
    for (let i = 0; i < 6; i += 1) fake.enqueue({ json: { data: i } });
    await api.get('/a');
    await api.post('/a', {});
    await api.put('/a', {});
    await api.patch('/a', {});
    await api.delete('/a');
    await api.upload('/a', new FormData());
    expect(fake.calls.map((call) => call.method)).toEqual(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'POST']);
  });
});

describe('errors built from the envelope', () => {
  it('fills status, code, message, fields, reason and extra', async () => {
    const fake = setup();
    fake.enqueue({
      status: 422,
      json: errorBody('validation_failed', 'Please check what you entered and try again.', {
        fields: { pin: ['The PIN is wrong.'] },
        reason: 'pin_wrong',
        tries_left: 2,
        details: { locked: false },
      }),
    });
    const error = await failure(api.post('/auth/pin', {}));
    expect(error.status).toBe(422);
    expect(error.code).toBe('validation_failed');
    expect(error.message).toBe('Please check what you entered and try again.');
    expect(error.fields).toEqual({ pin: ['The PIN is wrong.'] });
    expect(error.fieldError('pin')).toBe('The PIN is wrong.');
    expect(error.reason).toBe('pin_wrong');
    expect(error.extra).toEqual({ tries_left: 2, details: { locked: false } });
    expect(error.retryAfter).toBeNull();
    expect(error.isValidation()).toBe(true);
  });

  it('reads Retry-After as seconds', async () => {
    const fake = setup();
    fake.enqueue({
      status: 429,
      json: errorBody('rate_limited', 'Too many requests.'),
      headers: { 'Retry-After': '37' },
    });
    const error = await failure(api.post('/x', {}));
    expect(error.retryAfter).toBe(37);
  });

  it('reads Retry-After as an HTTP date', async () => {
    jest.setSystemTime(new Date('2026-11-23T10:00:00Z'));
    const fake = setup();
    fake.enqueue({
      status: 503,
      json: errorBody('maintenance', 'Back soon.'),
      headers: { 'Retry-After': 'Mon, 23 Nov 2026 10:01:00 GMT' },
    });
    expect((await failure(api.post('/x', {}))).retryAfter).toBe(60);
  });

  it('turns a message that is not a string and a field that is a bare string into safe values', async () => {
    const fake = setup();
    fake.enqueue({ status: 422, json: { error: { code: 'validation_failed', message: 7, fields: { a: 'Bad.', b: 5 } } } });
    const error = await failure(api.post('/x', {}));
    expect(typeof error.message).toBe('string');
    expect(error.message.length).toBeGreaterThan(0);
    expect(error.fields).toEqual({ a: ['Bad.'] });
  });

  it('a network failure becomes code "network" with status 0', async () => {
    const fake = setup();
    fake.enqueue({ networkError: true });
    const error = await failure(api.post('/x', {}));
    expect(error.status).toBe(0);
    expect(error.code).toBe('network');
    expect(error.isNetwork()).toBe(true);
    expect(error.message).toMatch(/connection/i);
  });

  it('a non-JSON answer becomes code "server_error" and keeps the HTTP status', async () => {
    const fake = setup();
    fake.enqueue({ status: 502, text: '<html>Bad gateway</html>' });
    const error = await failure(api.post('/x', {}));
    expect(error.status).toBe(502);
    expect(error.code).toBe('server_error');
  });

  it('a 200 answer that is not JSON (a captive portal page) is a server_error, not a success', async () => {
    const fake = setup();
    fake.enqueue({ status: 200, text: '<html>Sign in to the Wi-Fi</html>' });
    const error = await failure(api.get('/me'));
    expect(error.status).toBe(200);
    expect(error.code).toBe('server_error');
  });

  it('an error body that is JSON but not the envelope gets the code of its status and its message', async () => {
    const fake = setup();
    fake.enqueue({ status: 401, json: { message: 'Unauthenticated.' } });
    const error = await failure(api.post('/x', {}));
    expect(error.status).toBe(401);
    expect(error.code).toBe('unauthenticated');
    expect(error.message).toBe('Unauthenticated.');
  });
});

describe('every status of plan section 5.2', () => {
  // [status, code, reason, event, retryable]
  const table: [number, string, string | undefined, ApiEventName | null, boolean][] = [
    [400, 'bad_request', undefined, null, false],
    [401, 'unauthenticated', undefined, 'auth:expired', false],
    [401, 'account_inactive', undefined, 'auth:expired', false],
    [401, 'password_changed', undefined, 'auth:expired', false],
    [401, 'token_idle', undefined, 'auth:expired', false],
    [403, 'forbidden', undefined, 'auth:forbidden', false],
    [404, 'not_found', undefined, null, false],
    [405, 'bad_request', 'method_not_allowed', null, false],
    [409, 'first_login', undefined, 'auth:forced', false],
    [409, 'new_pin', undefined, 'auth:forced', false],
    [409, 'conflict', 'pin_locked', null, false],
    [409, 'stale', undefined, null, false],
    [409, 'idempotency_in_progress', undefined, null, true],
    [413, 'validation_failed', 'too_large', null, false],
    [422, 'validation_failed', undefined, null, false],
    [422, 'idempotency_key_reused', undefined, null, false],
    [426, 'upgrade_required', undefined, 'app:upgrade', false],
    [429, 'rate_limited', undefined, null, true],
    [503, 'busy', undefined, null, true],
    [503, 'maintenance', undefined, null, true],
    [500, 'server_error', undefined, null, false],
  ];

  it.each(table)('%s %s (%s) throws ApiError and emits %s', async (status, code, reason, event, retryable) => {
    const fake = setup();
    const seen = recordEvents();
    fake.enqueue({ status, json: errorBody(code, 'A sentence for the user.', reason ? { reason } : {}) });
    // A write, so that the 429 and 503 rows are not retried and every row is one request.
    const error = await failure(api.post('/something', {}));
    expect(fake.calls).toHaveLength(1);
    expect(error.status).toBe(status);
    expect(error.code).toBe(code);
    expect(error.reason).toBe(reason ?? null);
    expect(error.message).toBe('A sentence for the user.');
    expect(error.isRetryable()).toBe(retryable);
    expect(seen.map((entry) => entry.event)).toEqual(event ? [event] : []);
    if (event) {
      expect(seen[0].payload.code).toBe(code);
      expect(seen[0].payload.status).toBe(status);
      expect(seen[0].payload.error).toBe(error);
    }
  });
});

describe('request headers', () => {
  it('a GET sends Accept, User-Agent, X-App-Version, X-Device-Id and the bearer, and nothing else of ours', async () => {
    const fake = setup();
    fake.enqueue({ json: { data: null } });
    await api.get('/me');
    expect(fake.calls[0].headers).toEqual({
      accept: 'application/json',
      'user-agent': 'CoraFlow/3.0.0 (ios; build 212) CoraFlowSignin/3',
      'x-app-version': '3.0.0',
      'x-device-id': 'device-label-1',
      authorization: 'Bearer token-A',
    });
  });

  it('writes the Android user agent for Android', async () => {
    const fake = setup({ platform: 'android', buildNumber: '7' });
    fake.enqueue({ json: { data: null } });
    await api.get('/me');
    expect(fake.calls[0].headers['user-agent']).toBe('CoraFlow/3.0.0 (android; build 7) CoraFlowSignin/3');
  });

  it('leaves Authorization out when there is no token', async () => {
    const fake = setup({ getToken: () => null });
    fake.enqueue({ json: { data: null } });
    await api.get('/settings/app');
    expect(fake.calls[0].headers).not.toHaveProperty('authorization');
    expect(fake.calls[0].headers['x-device-id']).toBe('device-label-1');
  });

  it('accepts getToken and getDeviceId that answer later', async () => {
    const fake = setup({ getToken: async () => 'late-token', getDeviceId: async () => 'late-device' });
    fake.enqueue({ json: { data: null } });
    await api.get('/me');
    expect(fake.calls[0].headers.authorization).toBe('Bearer late-token');
    expect(fake.calls[0].headers['x-device-id']).toBe('late-device');
  });

  it('survives a getToken that throws by sending no bearer', async () => {
    const fake = setup({
      getToken: () => {
        throw new Error('storage unavailable');
      },
    });
    fake.enqueue({ json: { data: null } });
    await api.get('/settings/app');
    expect(fake.calls[0].headers).not.toHaveProperty('authorization');
  });

  it('leaves X-Device-Id out when there is no device id yet', async () => {
    const fake = setup({ getDeviceId: () => null });
    fake.enqueue({ json: { data: null } });
    await api.get('/settings/app');
    expect(fake.calls[0].headers).not.toHaveProperty('x-device-id');
  });

  it('reads the token for every request, so a new sign-in is used at once', async () => {
    let token: string | null = 'first';
    const fake = setup({ getToken: () => token });
    fake.enqueue({ json: { data: null } }, { json: { data: null } });
    await api.get('/a');
    token = 'second';
    await api.get('/b');
    expect(fake.calls.map((call) => call.headers.authorization)).toEqual(['Bearer first', 'Bearer second']);
  });

  it('sends credentials: omit so that web cookies never ride along', async () => {
    let seen: RequestInit | undefined;
    configureApi({
      baseUrl: BASE,
      appVersion: '3.0.0',
      buildNumber: '1',
      platform: 'ios',
      fetch: async (_url, init) => {
        seen = init;
        return { status: 204, headers: { get: () => null }, text: async () => '' };
      },
    });
    await api.get('/me');
    expect(seen?.credentials).toBe('omit');
  });
});

describe('idempotency keys', () => {
  it('a GET sends none', async () => {
    const fake = setup();
    fake.enqueue({ json: { data: null } });
    await api.get('/me');
    expect(fake.calls[0].headers).not.toHaveProperty('idempotency-key');
  });

  it('every write sends a generated uuid v4, a new one each time', async () => {
    const fake = setup();
    for (let i = 0; i < 5; i += 1) fake.enqueue({ json: { data: null } });
    await api.post('/a', {});
    await api.post('/a', {});
    await api.put('/a', {});
    await api.patch('/a', {});
    await api.delete('/a');
    const keys = fake.calls.map((call) => call.headers['idempotency-key']);
    keys.forEach((key) => expect(key).toMatch(UUID_V4));
    expect(new Set(keys).size).toBe(5);
  });

  it('uses the key the caller gives, on every write verb and on upload', async () => {
    const fake = setup();
    for (let i = 0; i < 5; i += 1) fake.enqueue({ json: { data: null } });
    const key = newIdempotencyKey();
    await api.post('/a', {}, { idempotencyKey: key });
    await api.put('/a', {}, { idempotencyKey: key });
    await api.patch('/a', {}, { idempotencyKey: key });
    await api.delete('/a', { idempotencyKey: key });
    await api.upload('/a', new FormData(), { idempotencyKey: key });
    fake.calls.forEach((call) => expect(call.headers['idempotency-key']).toBe(key));
  });

  it('an empty key counts as none and a fresh one is made', async () => {
    const fake = setup();
    fake.enqueue({ json: { data: null } });
    await api.post('/a', {}, { idempotencyKey: '' });
    expect(fake.calls[0].headers['idempotency-key']).toMatch(UUID_V4);
  });

  it('newIdempotencyKey makes uuid v4 values', () => {
    expect(newIdempotencyKey()).toMatch(UUID_V4);
    expect(newIdempotencyKey()).not.toBe(newIdempotencyKey());
  });

  it('is the same key on a replayed request, because writes are sent once', async () => {
    const fake = setup();
    fake.enqueue({ status: 503, json: errorBody('busy', 'Busy.'), headers: { 'Retry-After': '5' } });
    const error = await failure(api.post('/a', {}));
    expect(fake.calls).toHaveLength(1);
    expect(error.isRetryable()).toBe(true);
  });
});

describe('URL, query and body', () => {
  it('joins the base URL and the path whatever the slashes', async () => {
    const fake = setup({ baseUrl: `${BASE}//` });
    fake.enqueue({ json: { data: null } }, { json: { data: null } });
    await api.get('/me');
    await api.get('me');
    expect(fake.calls.map((call) => call.url)).toEqual([`${BASE}/me`, `${BASE}/me`]);
  });

  it('adds the query object, arrays as key[]=v', async () => {
    const fake = setup();
    fake.enqueue({ json: { data: null } });
    await api.get('/feed', { query: { limit: 25, cursor: 'abc def', dept: ['a', 'b'], unread: true, skip: undefined } });
    expect(fake.calls[0].url).toBe(`${BASE}/feed?limit=25&cursor=abc%20def&dept[]=a&dept[]=b&unread=1`);
  });

  it('adds to a query string that is already in the path, and adds nothing for an empty object', async () => {
    const fake = setup();
    fake.enqueue({ json: { data: null } }, { json: { data: null } });
    await api.get('/feed?kind=news', { query: { limit: 5 } });
    await api.get('/feed', { query: {} });
    expect(fake.calls.map((call) => call.url)).toEqual([`${BASE}/feed?kind=news&limit=5`, `${BASE}/feed`]);
  });

  it('refuses an absolute URL, so the bearer can never be sent to another host', async () => {
    const fake = setup();
    await expect(api.get('https://evil.example.test/steal')).rejects.toThrow(/relative/i);
    await expect(api.get('//evil.example.test/steal')).rejects.toThrow(/relative/i);
    expect(fake.calls).toHaveLength(0);
  });

  it('sends a JSON body with a JSON content type', async () => {
    const fake = setup();
    fake.enqueue({ json: { data: null } });
    await api.post('/exit-passes', { reason_text: 'Dentist', hours: 2 });
    expect(fake.calls[0].headers['content-type']).toBe('application/json');
    expect(JSON.parse(fake.calls[0].body as string)).toEqual({ reason_text: 'Dentist', hours: 2 });
  });

  it('sends no body and no content type when there is no body', async () => {
    const fake = setup();
    fake.enqueue({ status: 204 }, { json: { data: null } });
    await api.post('/auth/logout');
    await api.get('/me');
    expect(fake.calls[0].body).toBeUndefined();
    expect(fake.calls[0].headers).not.toHaveProperty('content-type');
    expect(fake.calls[1].body).toBeUndefined();
  });

  it('delete may carry a body and a query', async () => {
    const fake = setup();
    fake.enqueue({ status: 204 });
    await api.delete('/devices', { query: { all: true }, body: { token: 'x' } });
    expect(fake.calls[0].url).toBe(`${BASE}/devices?all=1`);
    expect(JSON.parse(fake.calls[0].body as string)).toEqual({ token: 'x' });
  });
});

describe('GET retries', () => {
  it('retries network errors up to 3 times, then succeeds', async () => {
    const fake = setup();
    fake.enqueue({ networkError: true }, { networkError: true }, { networkError: true }, { json: { data: 'ok' } });
    const outcome = await settle(api.get('/me'));
    expect(outcome.ok).toBe(true);
    expect(fake.calls).toHaveLength(4);
  });

  it('gives up after 3 retries (4 requests) and throws the last error', async () => {
    const fake = setup();
    for (let i = 0; i < 6; i += 1) fake.enqueue({ networkError: true });
    const error = await failure(api.get('/me'));
    expect(error.code).toBe('network');
    expect(fake.calls).toHaveLength(4);
  });

  it('retries 503 busy and then returns the later answer', async () => {
    const fake = setup();
    fake.enqueue(
      { status: 503, json: errorBody('busy', 'Busy.'), headers: { 'Retry-After': '1' } },
      { json: { data: 'recovered' } },
    );
    const outcome = await settle(api.get('/me'));
    expect(outcome).toEqual({ ok: true, value: { data: 'recovered', meta: {} } });
    expect(fake.calls).toHaveLength(2);
  });

  it('retries 429 and throws it after the last try', async () => {
    const fake = setup();
    for (let i = 0; i < 4; i += 1) fake.enqueue({ status: 429, json: errorBody('rate_limited', 'Slow down.') });
    const error = await failure(api.get('/me'));
    expect(error.status).toBe(429);
    expect(fake.calls).toHaveLength(4);
  });

  it('does not retry anything else: 500, 502, 404, 401, 422', async () => {
    for (const [status, code] of [
      [500, 'server_error'],
      [502, 'server_error'],
      [404, 'not_found'],
      [401, 'unauthenticated'],
      [422, 'validation_failed'],
    ] as const) {
      const fake = setup();
      fake.enqueue({ status, json: errorBody(code, 'No.') });
      await failure(api.get('/me'));
      expect(fake.calls).toHaveLength(1);
    }
  });

  it('honours Retry-After: it does not retry before the time is up', async () => {
    const fake = setup();
    fake.enqueue(
      { status: 429, json: errorBody('rate_limited', 'Slow down.'), headers: { 'Retry-After': '3' } },
      { json: { data: 'ok' } },
    );
    const pending = api.get('/me');
    pending.catch(() => undefined);
    await jest.advanceTimersByTimeAsync(2999);
    expect(fake.calls).toHaveLength(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(await pending).toEqual({ data: 'ok', meta: {} });
    expect(fake.calls).toHaveLength(2);
  });

  it('adds jitter on top of Retry-After', async () => {
    const fake = setup({ random: () => 0.5 });
    fake.enqueue(
      { status: 503, json: errorBody('busy', 'Busy.'), headers: { 'Retry-After': '2' } },
      { json: { data: 'ok' } },
    );
    const pending = api.get('/me');
    await jest.advanceTimersByTimeAsync(2000);
    expect(fake.calls).toHaveLength(1);
    await jest.advanceTimersByTimeAsync(250);
    await pending;
    expect(fake.calls).toHaveLength(2);
  });

  it('backs off between tries without Retry-After (250 ms, then 500 ms, then 1000 ms at the lowest jitter)', async () => {
    const fake = setup({ random: () => 0 });
    for (let i = 0; i < 4; i += 1) fake.enqueue({ networkError: true });
    const pending = api.get('/me');
    pending.catch(() => undefined);
    await jest.advanceTimersByTimeAsync(0);
    expect(fake.calls).toHaveLength(1);
    await jest.advanceTimersByTimeAsync(250);
    expect(fake.calls).toHaveLength(2);
    await jest.advanceTimersByTimeAsync(499);
    expect(fake.calls).toHaveLength(2);
    await jest.advanceTimersByTimeAsync(1);
    expect(fake.calls).toHaveLength(3);
    await jest.advanceTimersByTimeAsync(1000);
    expect(fake.calls).toHaveLength(4);
    await settle(pending, 0);
  });

  it('does not wait out a long Retry-After: it throws at once so the screen can show it', async () => {
    const fake = setup();
    fake.enqueue({ status: 429, json: errorBody('rate_limited', 'Slow down.'), headers: { 'Retry-After': '60' } });
    const error = await failure(api.get('/me'), 0);
    expect(error.retryAfter).toBe(60);
    expect(fake.calls).toHaveLength(1);
  });

  it('does not retry a timeout', async () => {
    const fake = setup();
    fake.enqueue({ hang: 'until-abort' }, { json: { data: 'late' } });
    const error = await failure(api.get('/me'), 60_000);
    expect(error.code).toBe('timeout');
    expect(fake.calls).toHaveLength(1);
  });

  it('the same retry rules apply to request("GET", ...)', async () => {
    const fake = setup();
    fake.enqueue({ networkError: true }, { json: { data: 'ok' } });
    const outcome = await settle(api.request('GET', '/me'));
    expect(outcome.ok).toBe(true);
    expect(fake.calls).toHaveLength(2);
  });
});

describe('writes are never retried by the client', () => {
  const verbs: [string, () => Promise<unknown>][] = [
    ['post', () => api.post('/a', {})],
    ['put', () => api.put('/a', {})],
    ['patch', () => api.patch('/a', {})],
    ['delete', () => api.delete('/a')],
    ['upload', () => api.upload('/a', new FormData())],
    ['request(POST)', () => api.request('POST', '/a', { body: {} })],
  ];

  it.each(verbs)('%s: network error is thrown after one request', async (_name, call) => {
    const fake = setup();
    fake.enqueue({ networkError: true }, { json: { data: null } });
    const error = await failure(call());
    expect(error.code).toBe('network');
    expect(fake.calls).toHaveLength(1);
  });

  it.each(verbs)('%s: 503 and 429 are thrown after one request', async (_name, call) => {
    for (const status of [503, 429]) {
      const fake = setup();
      fake.enqueue({ status, json: errorBody('busy', 'Busy.'), headers: { 'Retry-After': '1' } }, { json: { data: null } });
      const error = await failure(call());
      expect(error.status).toBe(status);
      expect(fake.calls).toHaveLength(1);
    }
  });
});

describe('events', () => {
  it('emits auth:expired once, with the code', async () => {
    const fake = setup();
    const seen = recordEvents();
    fake.enqueue({ status: 401, json: errorBody('token_idle', 'You were signed out.') });
    await failure(api.get('/me'));
    expect(seen).toHaveLength(1);
    expect(seen[0].event).toBe('auth:expired');
    expect(seen[0].payload).toMatchObject({ code: 'token_idle', status: 401, message: 'You were signed out.' });
  });

  it('emits auth:forced for a 409 first_login and a 409 new_pin, once each', async () => {
    const fake = setup();
    const seen = recordEvents();
    fake.enqueue(
      { status: 409, json: errorBody('first_login', 'Set a new password.') },
      { status: 409, json: errorBody('new_pin', 'Choose a PIN.') },
    );
    await failure(api.get('/me'));
    await failure(api.get('/me'));
    expect(seen.map((entry) => [entry.event, entry.payload.code])).toEqual([
      ['auth:forced', 'first_login'],
      ['auth:forced', 'new_pin'],
    ]);
  });

  it('does not emit for a 409 conflict or stale', async () => {
    const fake = setup();
    const seen = recordEvents();
    fake.enqueue(
      { status: 409, json: errorBody('conflict', 'Already done.') },
      { status: 409, json: errorBody('stale', 'Changed meanwhile.') },
    );
    await failure(api.post('/a', {}));
    await failure(api.post('/a', {}));
    expect(seen).toEqual([]);
  });

  it('emits app:upgrade for 426, and auth:forbidden for 403', async () => {
    const fake = setup();
    const seen = recordEvents();
    fake.enqueue(
      { status: 426, json: errorBody('upgrade_required', 'Update the app.') },
      { status: 403, json: errorBody('forbidden', "You don't have access.") },
    );
    await failure(api.get('/me'));
    await failure(api.get('/me'));
    expect(seen.map((entry) => entry.event)).toEqual(['app:upgrade', 'auth:forbidden']);
  });

  it('emits once for the response even when earlier tries of the same GET were retried', async () => {
    const fake = setup();
    const seen = recordEvents();
    fake.enqueue(
      { status: 503, json: errorBody('busy', 'Busy.') },
      { networkError: true },
      { status: 401, json: errorBody('unauthenticated', 'Please sign in again.') },
    );
    await failure(api.get('/me'));
    expect(fake.calls).toHaveLength(3);
    expect(seen).toHaveLength(1);
  });

  it('emits nothing for success, 404, 422, 429, 503 or 500', async () => {
    const fake = setup();
    const seen = recordEvents();
    fake.enqueue({ json: { data: 1 } });
    await api.get('/a');
    for (const [status, code] of [
      [404, 'not_found'],
      [422, 'validation_failed'],
      [429, 'rate_limited'],
      [503, 'busy'],
      [500, 'server_error'],
    ] as const) {
      fake.enqueue({ status, json: errorBody(code, 'No.') });
      await failure(api.post('/a', {}));
    }
    expect(seen).toEqual([]);
  });

  it('emits from a JSON answer that is not the envelope, using the status', async () => {
    const fake = setup();
    const seen = recordEvents();
    fake.enqueue({ status: 401, json: { message: 'Unauthenticated.' } });
    await failure(api.get('/me'));
    expect(seen.map((entry) => [entry.event, entry.payload.code])).toEqual([['auth:expired', 'unauthenticated']]);
  });

  it('does not sign anyone out because of a proxy page: no event for a non-JSON 401 or 403', async () => {
    const fake = setup();
    const seen = recordEvents();
    fake.enqueue({ status: 401, text: '<html>Login required</html>' }, { status: 403, text: '<html>Blocked</html>' });
    await failure(api.get('/me'));
    await failure(api.get('/me'));
    expect(seen).toEqual([]);
  });

  it('a listener that throws does not change what the caller gets', async () => {
    const fake = setup();
    apiEvents.on('auth:expired', () => {
      throw new Error('listener bug');
    });
    fake.enqueue({ status: 401, json: errorBody('unauthenticated', 'Please sign in again.') });
    const error = await failure(api.get('/me'));
    expect(error.code).toBe('unauthenticated');
  });

  it('a 401 for a session that has already ended does not sign out the next one', async () => {
    let token: string | null = 'user-A-token';
    const fake = createFakeFetch(() => {
      token = 'user-B-token'; // B signs in while A's request is still in flight
      return { status: 401, json: errorBody('token_idle', 'You were signed out.') };
    });
    setup({ getToken: () => token, fetch: fake.fetch });
    const seen = recordEvents();
    const error = await failure(api.get('/me'));
    expect(error.status).toBe(401); // the caller still gets the error
    expect(seen).toEqual([]); // but the new session is left alone
  });

  it('silent: true also keeps app:upgrade quiet', async () => {
    const fake = setup();
    const seen = recordEvents();
    fake.enqueue({ status: 426, json: errorBody('upgrade_required', 'Update the app.') });
    await failure(api.request('GET', '/me', { silent: true }));
    expect(seen).toEqual([]);
  });
});

describe('api.request with token and silent', () => {
  it('sends the given bearer and never the configured one', async () => {
    const fake = setup({ getToken: () => 'current-user-token' });
    fake.enqueue({ status: 204 });
    await api.request('POST', '/auth/logout', { token: 'ended-session-token', silent: true });
    expect(fake.calls[0].headers.authorization).toBe('Bearer ended-session-token');
    expect(JSON.stringify(fake.calls[0])).not.toContain('current-user-token');
  });

  it('token: null sends no Authorization at all', async () => {
    const fake = setup({ getToken: () => 'current-user-token' });
    fake.enqueue({ json: { data: null } });
    await api.request('GET', '/settings/app', { token: null });
    expect(fake.calls[0].headers).not.toHaveProperty('authorization');
  });

  it('never even reads the configured token when one is given', async () => {
    const getToken = jest.fn(() => 'current-user-token');
    const fake = setup({ getToken });
    fake.enqueue({ status: 204 });
    await api.request('POST', '/auth/logout', { token: 'ended', silent: true });
    expect(getToken).not.toHaveBeenCalled();
    expect(fake.calls).toHaveLength(1);
  });

  it.each([
    [401, 'unauthenticated'],
    [401, 'token_idle'],
    [403, 'forbidden'],
    [409, 'first_login'],
    [409, 'new_pin'],
    [426, 'upgrade_required'],
  ])('silent: true emits no event for %s %s, and the error is still thrown', async (status, code) => {
    const fake = setup();
    const seen = recordEvents();
    fake.enqueue({ status, json: errorBody(code, 'No.') });
    const error = await failure(api.request('POST', '/auth/logout', { token: 'ended-session-token', silent: true }));
    expect(error.status).toBe(status);
    expect(error.code).toBe(code);
    expect(seen).toEqual([]);
  });

  it('a 401 on a silent call never signs the current user out, even with the current token', async () => {
    const fake = setup();
    const seen = recordEvents();
    fake.enqueue({ status: 401, json: errorBody('unauthenticated', 'Please sign in again.') });
    await failure(api.request('GET', '/me', { silent: true }));
    expect(seen).toEqual([]);
  });

  it('a given token that is not the current session leaves the auth events alone, but 426 still arrives', async () => {
    const fake = setup({ getToken: () => 'current-user-token' });
    const seen = recordEvents();
    fake.enqueue(
      { status: 401, json: errorBody('unauthenticated', 'x') },
      { status: 426, json: errorBody('upgrade_required', 'Update the app.') },
    );
    await failure(api.request('GET', '/me', { token: 'someone-elses-token' }));
    await failure(api.request('GET', '/me', { token: 'someone-elses-token' }));
    expect(seen.map((entry) => entry.event)).toEqual(['app:upgrade']);
  });

  it('request() sends a JSON body, a query, a given idempotency key and returns {data, meta}', async () => {
    const fake = setup();
    fake.enqueue({ json: { data: { done: true }, meta: { n: 1 } } });
    const result = await api.request('PUT', '/things/4', {
      body: { a: 1 },
      query: { x: 'y' },
      idempotencyKey: 'key-1',
    });
    expect(result).toEqual({ data: { done: true }, meta: { n: 1 } });
    expect(fake.calls[0].url).toBe(`${BASE}/things/4?x=y`);
    expect(fake.calls[0].headers['idempotency-key']).toBe('key-1');
    expect(JSON.parse(fake.calls[0].body as string)).toEqual({ a: 1 });
  });

  it('the normal verbs still use the configured token and emit events', async () => {
    const fake = setup({ getToken: () => 'current-user-token' });
    const seen = recordEvents();
    fake.enqueue({ status: 401, json: errorBody('unauthenticated', 'x') });
    await failure(api.get('/me'));
    expect(fake.calls[0].headers.authorization).toBe('Bearer current-user-token');
    expect(seen.map((entry) => entry.event)).toEqual(['auth:expired']);
  });
});

describe('timeouts and cancelling', () => {
  it('aborts a GET after 20 s with code "timeout"', async () => {
    const fake = setup();
    fake.enqueue({ hang: 'until-abort' });
    const pending = api.get('/me');
    pending.catch(() => undefined);
    await jest.advanceTimersByTimeAsync(19_999);
    expect(fake.calls[0].signal?.aborted).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    const error = await failure(pending, 0);
    expect(error.code).toBe('timeout');
    expect(error.status).toBe(0);
    expect(fake.calls[0].signal?.aborted).toBe(true);
  });

  it('applies the same 20 s to writes', async () => {
    const fake = setup();
    fake.enqueue({ hang: 'until-abort' });
    const error = await failure(api.post('/a', {}), 20_000);
    expect(error.code).toBe('timeout');
  });

  it('gives an upload 60 s', async () => {
    const fake = setup();
    fake.enqueue({ hang: 'until-abort' });
    const pending = api.upload('/a', new FormData());
    pending.catch(() => undefined);
    await jest.advanceTimersByTimeAsync(59_999);
    expect(fake.calls[0].signal?.aborted).toBe(false);
    const error = await failure(pending, 1);
    expect(error.code).toBe('timeout');
  });

  it('a timeoutMs option replaces the default', async () => {
    const fake = setup();
    fake.enqueue({ hang: 'until-abort' });
    const error = await failure(api.get('/me', { timeoutMs: 5000 }), 5000);
    expect(error.code).toBe('timeout');
  });

  it('still times out when fetch ignores the abort signal', async () => {
    const fake = setup();
    fake.enqueue({ hang: 'forever' });
    const error = await failure(api.get('/me'), 20_000);
    expect(error.code).toBe('timeout');
  });

  it('a request that answers in time is not aborted and leaves no timer behind', async () => {
    const fake = setup();
    fake.enqueue({ json: { data: 1 } });
    await api.get('/me');
    expect(jest.getTimerCount()).toBe(0);
    expect(fake.calls[0].signal?.aborted).toBe(false);
  });

  it('honours an AbortSignal from the caller while the request is in flight', async () => {
    const fake = setup();
    fake.enqueue({ hang: 'until-abort' });
    const controller = new AbortController();
    const pending = api.get('/me', { signal: controller.signal });
    pending.catch(() => undefined);
    await jest.advanceTimersByTimeAsync(100);
    controller.abort();
    const error = await failure(pending, 0);
    expect(error.code).toBe('aborted');
    expect(error.isRetryable()).toBe(false);
    expect(fake.calls).toHaveLength(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('an AbortSignal that is already aborted never reaches fetch', async () => {
    const fake = setup();
    const controller = new AbortController();
    controller.abort();
    const error = await failure(api.get('/me', { signal: controller.signal }), 0);
    expect(error.code).toBe('aborted');
    expect(fake.calls).toHaveLength(0);
  });

  it('cancelling while the client waits to retry stops the retry', async () => {
    const fake = setup();
    fake.enqueue({ networkError: true }, { json: { data: 'never' } });
    const controller = new AbortController();
    const pending = api.get('/me', { signal: controller.signal });
    pending.catch(() => undefined);
    await jest.advanceTimersByTimeAsync(10);
    expect(fake.calls).toHaveLength(1);
    controller.abort();
    const error = await failure(pending, 5000);
    expect(error.code).toBe('aborted');
    expect(fake.calls).toHaveLength(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('a caller signal that aborts after the request finished does nothing', async () => {
    const fake = setup();
    fake.enqueue({ json: { data: 1 } });
    const controller = new AbortController();
    await api.get('/me', { signal: controller.signal });
    expect(() => controller.abort()).not.toThrow();
  });
});

describe('upload', () => {
  it('passes the FormData through untouched and never sets Content-Type', async () => {
    const fake = setup();
    fake.enqueue({ status: 201, json: { data: { id: 3 } } });
    const form = new FormData();
    form.append('text', 'hello');
    const result = await api.upload<{ id: number }>('/feed/posts', form);
    expect(result.data).toEqual({ id: 3 });
    expect(fake.calls[0].method).toBe('POST');
    expect(fake.calls[0].body).toBe(form);
    expect(fake.calls[0].headers).not.toHaveProperty('content-type');
    expect(fake.calls[0].headers.authorization).toBe('Bearer token-A');
    expect(fake.calls[0].headers['idempotency-key']).toMatch(UUID_V4);
  });

  it('request() with a FormData body behaves the same way', async () => {
    const fake = setup();
    fake.enqueue({ json: { data: null } });
    const form = new FormData();
    await api.request('POST', '/a', { body: form });
    expect(fake.calls[0].body).toBe(form);
    expect(fake.calls[0].headers).not.toHaveProperty('content-type');
  });

  it('sends PATCH and PUT uploads as POST with X-HTTP-Method-Override, because PHP cannot read a multipart PATCH', async () => {
    const fake = setup();
    fake.enqueue({ json: { data: null } }, { json: { data: null } });
    await api.upload('/me/profile', new FormData(), { method: 'PATCH' });
    await api.upload('/me/profile', new FormData(), { method: 'PUT' });
    expect(fake.calls.map((call) => call.method)).toEqual(['POST', 'POST']);
    expect(fake.calls.map((call) => call.headers['x-http-method-override'])).toEqual(['PATCH', 'PUT']);
  });

  it('a plain POST upload sends no override header', async () => {
    const fake = setup();
    fake.enqueue({ json: { data: null } });
    await api.upload('/a', new FormData());
    expect(fake.calls[0].headers).not.toHaveProperty('x-http-method-override');
  });

  it('honours a caller AbortSignal', async () => {
    const fake = setup();
    fake.enqueue({ hang: 'until-abort' });
    const controller = new AbortController();
    const pending = api.upload('/a', new FormData(), { signal: controller.signal });
    pending.catch(() => undefined);
    await jest.advanceTimersByTimeAsync(10);
    controller.abort();
    expect((await failure(pending, 0)).code).toBe('aborted');
  });

  it('raises a 413 as a validation error with reason too_large', async () => {
    const fake = setup();
    fake.enqueue({ status: 413, json: errorBody('validation_failed', 'That file is too large.', { reason: 'too_large' }) });
    const error = await failure(api.upload('/a', new FormData()));
    expect(error.isValidation()).toBe(true);
    expect(error.reason).toBe('too_large');
  });
});

describe('configureApi', () => {
  it('fails loudly when the client has not been configured', async () => {
    await expect(api.get('/me')).rejects.toThrow(/configureApi/);
  });

  it('uses the injected fetch, not the global one', async () => {
    const globalFetch = jest.fn();
    const original = globalThis.fetch;
    globalThis.fetch = globalFetch as unknown as typeof fetch;
    try {
      const fake = setup();
      fake.enqueue({ json: { data: 1 } });
      await api.get('/me');
      expect(fake.calls).toHaveLength(1);
      expect(globalFetch).not.toHaveBeenCalled();
    } finally {
      globalThis.fetch = original;
    }
  });

  it('falls back to the global fetch, looked up when the request is made', async () => {
    configureApi({ baseUrl: BASE, appVersion: '3.0.0', buildNumber: '1', platform: 'ios' });
    const calls: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (url: string) => {
      calls.push(url);
      return { status: 204, headers: { get: () => null }, text: async () => '' };
    }) as unknown as typeof fetch;
    try {
      await api.get('/me');
      expect(calls).toEqual([`${BASE}/me`]);
    } finally {
      globalThis.fetch = original;
    }
  });

  it('merges partial calls, so the shell can set the token getter after the build facts', async () => {
    const fake = createFakeFetch();
    configureApi({ baseUrl: BASE, appVersion: '3.0.0', buildNumber: '5', platform: 'android', fetch: fake.fetch });
    configureApi({ getToken: () => 'later-token' });
    fake.enqueue({ json: { data: null } });
    await api.get('/me');
    expect(fake.calls[0].headers.authorization).toBe('Bearer later-token');
    expect(fake.calls[0].headers['user-agent']).toBe('CoraFlow/3.0.0 (android; build 5) CoraFlowSignin/3');
  });

  it('reads nothing from secure storage at import or at configure time', () => {
    setup();
    expect(SecureStore.getItemAsync).not.toHaveBeenCalled();
    expect(SecureStore.getItem).not.toHaveBeenCalled();
  });
});
