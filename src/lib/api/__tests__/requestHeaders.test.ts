import { resetApiConfig } from '../config';
import { api, authHeaders, configureApi, getAccessToken } from '../index';
import { createFakeFetch, type FakeFetch } from '../testing/fakeFetch';
import type { FetchLike } from '../types';
import type { TokenSource } from '@/lib/files';

const BASE = 'https://portal.example.test/api/v1';
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const USER_AGENT = 'CoraFlow/3.0.0 (ios; build 212) CoraFlowSignin/3';

const globals = globalThis as unknown as { __DEV__: boolean };
const originalDev = globals.__DEV__;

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

/** A fetch that keeps the header object exactly as the client passed it (the fake lower-cases and merges names). */
function setupRaw(): Record<string, string>[] {
  const raw: Record<string, string>[] = [];
  const fetch: FetchLike = async (_url, init) => {
    raw.push({ ...(init.headers as Record<string, string>) });
    return { status: 200, headers: { get: () => null }, text: async () => '{"data":null}' };
  };
  configureApi({
    baseUrl: BASE,
    getToken: () => 'token-A',
    getDeviceId: () => 'device-label-1',
    appVersion: '3.0.0',
    buildNumber: '212',
    platform: 'ios',
    fetch,
    random: () => 0,
  });
  return raw;
}

const ok = { json: { data: null } };

beforeEach(() => {
  jest.useFakeTimers();
  resetApiConfig();
  globals.__DEV__ = true;
  // The development warning is expected in many tests below; keep it out of the test output.
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.useRealTimers();
  globals.__DEV__ = originalDev;
  jest.restoreAllMocks();
});

describe('a custom header', () => {
  const calls: [string, (headers: Record<string, string>) => Promise<unknown>][] = [
    ['get', (headers) => api.get('/guests', { headers })],
    ['post', (headers) => api.post('/guests', { a: 1 }, { headers })],
    ['put', (headers) => api.put('/guests/1', { a: 1 }, { headers })],
    ['patch', (headers) => api.patch('/guests/1', { a: 1 }, { headers })],
    ['delete', (headers) => api.delete('/guests/1', { headers })],
    ['delete with a body', (headers) => api.delete('/guests/1', { body: { a: 1 }, headers })],
    ['upload', (headers) => api.upload('/guests/1/photo', new FormData(), { headers })],
    ['upload with PATCH', (headers) => api.upload('/guests/1/photo', new FormData(), { method: 'PATCH', headers })],
    ['upload with PUT', (headers) => api.upload('/guests/1/photo', new FormData(), { method: 'PUT', headers })],
    ['request', (headers) => api.request('POST', '/auth/logout', { headers })],
    ['request GET', (headers) => api.request('GET', '/me', { headers })],
  ];

  it.each(calls)('reaches the request on %s', async (_name, call) => {
    const fake = setup();
    fake.enqueue(ok);
    await call({ 'X-GuestId-Device': 'secret-TEST0001' });
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0].headers['x-guestid-device']).toBe('secret-TEST0001');
  });

  it.each(calls)('leaves the client headers as they were on %s', async (_name, call) => {
    const fake = setup();
    fake.enqueue(ok, ok);
    await call({ 'X-GuestId-Device': 'secret-TEST0001' });
    await call({});
    const strip = (headers: Record<string, string>) =>
      Object.fromEntries(Object.entries(headers).filter(([name]) => name !== 'idempotency-key' && name !== 'x-guestid-device'));
    expect(strip(fake.calls[0].headers)).toEqual(strip(fake.calls[1].headers));
  });

  it('is sent on the one request only', async () => {
    const fake = setup();
    fake.enqueue(ok, ok, ok);
    await api.get('/guests', { headers: { 'X-GuestId-Device': 'secret-TEST0001' } });
    await api.get('/guests');
    await api.post('/guests', {}, { headers: {} });
    expect(fake.calls[0].headers['x-guestid-device']).toBe('secret-TEST0001');
    expect(fake.calls[1].headers['x-guestid-device']).toBeUndefined();
    expect(fake.calls[2].headers['x-guestid-device']).toBeUndefined();
  });

  it('does not change the object the caller passed, and later changes to it do not matter', async () => {
    const fake = setup();
    fake.enqueue(ok, ok);
    const mine: Record<string, string> = { 'X-Trace': 'one', authorization: 'Bearer stolen' };
    await api.get('/guests', { headers: mine });
    expect(mine).toEqual({ 'X-Trace': 'one', authorization: 'Bearer stolen' });
    mine['X-Trace'] = 'two';
    await api.get('/guests');
    expect(fake.calls[1].headers['x-trace']).toBeUndefined();
  });

  it('is kept when a GET is retried, and is not shared with another request', async () => {
    const fake = setup();
    fake.enqueue({ status: 503, json: { error: { code: 'unavailable', message: 'Later.' } } }, ok, ok);
    const pending = api.get('/guests', { headers: { 'X-Trace': 'first' } });
    await jest.advanceTimersByTimeAsync(5_000);
    await pending;
    await api.get('/guests', { headers: { 'X-Trace': 'second' } });
    expect(fake.calls.map((call) => call.headers['x-trace'])).toEqual(['first', 'first', 'second']);
  });

  it('is sent together with the token the call asked for', async () => {
    const fake = setup();
    fake.enqueue(ok);
    await api.request('GET', '/me', { token: 'token-B', headers: { 'X-Trace': 'one' } });
    expect(fake.calls[0].headers.authorization).toBe('Bearer token-B');
    expect(fake.calls[0].headers['x-trace']).toBe('one');
  });

  it('is sent on a call without a body or a token', async () => {
    const fake = setup({ getToken: () => null });
    fake.enqueue(ok);
    await api.get('/public', { headers: { 'X-Trace': 'one' } });
    expect(fake.calls[0].headers.authorization).toBeUndefined();
    expect(fake.calls[0].headers['x-trace']).toBe('one');
  });

  it('skips a value that is not a string and a name that is empty', async () => {
    const fake = setup();
    fake.enqueue(ok);
    const odd = { 'X-Missing': undefined, '': 'x', ' ': 'y', 'X-Count': 5, 'X-Ok': 'yes' } as unknown as Record<string, string>;
    await api.get('/guests', { headers: odd });
    expect(fake.calls[0].headers['x-missing']).toBeUndefined();
    expect(fake.calls[0].headers['x-count']).toBeUndefined();
    expect(fake.calls[0].headers['x-ok']).toBe('yes');
    expect(Object.keys(fake.calls[0].headers)).not.toContain('');
  });

  it('keeps one entry when the same name is given twice in different cases', async () => {
    const raw = setupRaw();
    await api.get('/guests', { headers: { 'X-Trace': 'one', 'x-trace': 'two' } });
    const names = Object.keys(raw[0]).filter((name) => name.toLowerCase() === 'x-trace');
    expect(names).toHaveLength(1);
    expect(raw[0][names[0]]).toBe('two');
  });

  it('may carry a Content-Type on a call that sends no JSON body', async () => {
    const fake = setup();
    fake.enqueue(ok);
    await api.get('/guests', { headers: { 'Content-Type': 'text/plain' } });
    expect(fake.calls[0].headers['content-type']).toBe('text/plain');
  });
});

describe('reserved names', () => {
  const VARIANTS = (name: string) => [name, name.toLowerCase(), name.toUpperCase(), ` ${name.toLowerCase()} `];
  const reserved: [string, string | RegExp][] = [
    ['Authorization', 'Bearer token-A'],
    ['Idempotency-Key', UUID_V4],
    ['Accept', 'application/json'],
    ['User-Agent', USER_AGENT],
    ['X-App-Version', '3.0.0'],
    ['X-Device-Id', 'device-label-1'],
  ];

  describe.each(reserved)('%s', (name, expected) => {
    it.each(VARIANTS(name))('is dropped on a write when given as "%s"', async (given) => {
      const fake = setup();
      fake.enqueue(ok);
      await api.post('/guests', { a: 1 }, { headers: { [given]: 'forged' } });
      const sent = fake.calls[0].headers[name.toLowerCase()];
      if (typeof expected === 'string') expect(sent).toBe(expected);
      else expect(sent).toMatch(expected);
      expect(Object.values(fake.calls[0].headers)).not.toContain('forged');
    });

    it.each(VARIANTS(name))('is dropped on a read when given as "%s"', async (given) => {
      const fake = setup();
      fake.enqueue(ok);
      await api.get('/guests', { headers: { [given]: 'forged' } });
      const sent = fake.calls[0].headers[name.toLowerCase()];
      if (name === 'Idempotency-Key') expect(sent).toBeUndefined();
      else if (typeof expected === 'string') expect(sent).toBe(expected);
      expect(Object.values(fake.calls[0].headers)).not.toContain('forged');
    });

    it(`is never sent twice under two spellings (${name})`, async () => {
      const raw = setupRaw();
      await api.post('/guests', {}, { headers: { [name.toUpperCase()]: 'forged', [name.toLowerCase()]: 'forged' } });
      const same = Object.keys(raw[0]).filter((key) => key.toLowerCase() === name.toLowerCase());
      expect(same).toHaveLength(1);
      expect(raw[0][same[0]]).not.toBe('forged');
    });
  });

  it('keeps the bearer of a signed-out client absent when a caller tries to add one', async () => {
    const fake = setup({ getToken: () => null });
    fake.enqueue(ok);
    await api.get('/me', { headers: { authorization: 'Bearer forged' } });
    expect(fake.calls[0].headers.authorization).toBeUndefined();
  });

  it('keeps X-Device-Id absent when there is none and a caller tries to add one', async () => {
    const fake = setup({ getDeviceId: () => null });
    fake.enqueue(ok);
    await api.get('/me', { headers: { 'X-Device-Id': 'forged' } });
    expect(fake.calls[0].headers['x-device-id']).toBeUndefined();
  });

  it.each(['Content-Type', 'content-type', 'CONTENT-TYPE'])('drops %s on an upload, so that fetch adds the boundary', async (given) => {
    const fake = setup();
    fake.enqueue(ok, ok);
    await api.upload('/guests/1/photo', new FormData(), { headers: { [given]: 'application/json', 'X-Trace': 'one' } });
    await api.upload('/guests/1/photo', new FormData(), { method: 'PATCH', headers: { [given]: 'application/json' } });
    expect(fake.calls[0].headers['content-type']).toBeUndefined();
    expect(fake.calls[0].headers['x-trace']).toBe('one');
    expect(fake.calls[1].headers['content-type']).toBeUndefined();
    expect(fake.calls[1].headers['x-http-method-override']).toBe('PATCH');
  });

  it('drops a Content-Type on a request whose body is a FormData sent through api.request', async () => {
    const fake = setup();
    fake.enqueue(ok);
    await api.request('POST', '/guests/1/photo', { body: new FormData(), headers: { 'Content-Type': 'application/json' } });
    expect(fake.calls[0].headers['content-type']).toBeUndefined();
  });

  it('lets the client keep its own Content-Type on a JSON write', async () => {
    const raw = setupRaw();
    await api.post('/guests', { a: 1 }, { headers: { 'content-type': 'text/plain' } });
    const same = Object.keys(raw[0]).filter((key) => key.toLowerCase() === 'content-type');
    expect(same).toEqual(['Content-Type']);
    expect(raw[0]['Content-Type']).toBe('application/json');
  });

  it('keeps the method override of an upload', async () => {
    const fake = setup();
    fake.enqueue(ok);
    await api.upload('/guests/1/photo', new FormData(), { method: 'PUT', headers: { 'x-http-method-override': 'DELETE' } });
    expect(fake.calls[0].method).toBe('POST');
    expect(fake.calls[0].headers['x-http-method-override']).toBe('PUT');
  });

  it('lets an Idempotency-Key given through the existing option win on every write', async () => {
    const fake = setup();
    fake.enqueue(ok, ok, ok, ok, ok);
    const headers = { 'idempotency-key': 'forged', 'Idempotency-Key': 'forged-too' };
    await api.post('/a', {}, { idempotencyKey: 'key-1', headers });
    await api.put('/a', {}, { idempotencyKey: 'key-2', headers });
    await api.patch('/a', {}, { idempotencyKey: 'key-3', headers });
    await api.delete('/a', { idempotencyKey: 'key-4', headers });
    await api.upload('/a', new FormData(), { idempotencyKey: 'key-5', headers });
    expect(fake.calls.map((call) => call.headers['idempotency-key'])).toEqual(['key-1', 'key-2', 'key-3', 'key-4', 'key-5']);
  });

  it('never lets a given Idempotency-Key replace the generated one', async () => {
    const fake = setup();
    fake.enqueue(ok);
    await api.post('/a', {}, { headers: { 'Idempotency-Key': 'forged' } });
    expect(fake.calls[0].headers['idempotency-key']).toMatch(UUID_V4);
  });

  it('still sends the other headers of the call when one is dropped', async () => {
    const fake = setup();
    fake.enqueue(ok);
    await api.get('/guests', { headers: { Authorization: 'Bearer forged', 'X-Trace': 'one' } });
    expect(fake.calls[0].headers.authorization).toBe('Bearer token-A');
    expect(fake.calls[0].headers['x-trace']).toBe('one');
  });
});

describe('the warning in development', () => {
  it('names the dropped header once, and never its value', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fake = setup();
    fake.enqueue(ok);
    await api.get('/guests', { headers: { authorization: 'Bearer secret-value-TEST0001', 'X-Trace': 'one' } });
    expect(warn).toHaveBeenCalledTimes(1);
    const text = String(warn.mock.calls[0][0]);
    expect(text).toContain('authorization');
    expect(text).not.toContain('secret-value-TEST0001');
    expect(text).not.toContain('X-Trace');
  });

  it('is one warning per call, naming every dropped header', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fake = setup();
    fake.enqueue(ok);
    await api.post('/guests', {}, { headers: { Accept: 'x', 'IDEMPOTENCY-KEY': 'y', 'X-Trace': 'one' } });
    expect(warn).toHaveBeenCalledTimes(1);
    const text = String(warn.mock.calls[0][0]);
    expect(text).toContain('Accept');
    expect(text).toContain('IDEMPOTENCY-KEY');
  });

  it('is not repeated when a GET is retried', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fake = setup();
    fake.enqueue({ status: 503, json: { error: { code: 'unavailable', message: 'Later.' } } }, ok);
    const pending = api.get('/guests', { headers: { Accept: 'x' } });
    await jest.advanceTimersByTimeAsync(5_000);
    await pending;
    expect(fake.calls).toHaveLength(2);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('is silent when nothing is dropped', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fake = setup();
    fake.enqueue(ok, ok);
    await api.get('/guests', { headers: { 'X-Trace': 'one' } });
    await api.get('/guests');
    expect(warn).not.toHaveBeenCalled();
  });

  it('is silent outside development, and the header is still dropped', async () => {
    globals.__DEV__ = false;
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fake = setup();
    fake.enqueue(ok);
    await api.get('/guests', { headers: { Authorization: 'Bearer forged' } });
    expect(warn).not.toHaveBeenCalled();
    expect(fake.calls[0].headers.authorization).toBe('Bearer token-A');
  });
});

describe('authHeaders', () => {
  it('gives the identity headers of the client when signed in', async () => {
    setup();
    expect(await authHeaders()).toEqual({
      Authorization: 'Bearer token-A',
      'User-Agent': USER_AGENT,
      'X-App-Version': '3.0.0',
      'X-Device-Id': 'device-label-1',
    });
  });

  it('matches what the client itself sends', async () => {
    const fake = setup();
    fake.enqueue(ok);
    await api.get('/me');
    const sent = fake.calls[0].headers;
    const mine = Object.fromEntries(Object.entries(await authHeaders()).map(([name, value]) => [name.toLowerCase(), value]));
    expect(mine).toEqual({
      authorization: sent.authorization,
      'user-agent': sent['user-agent'],
      'x-app-version': sent['x-app-version'],
      'x-device-id': sent['x-device-id'],
    });
  });

  it('does not send Accept', async () => {
    setup();
    const names = Object.keys(await authHeaders()).map((name) => name.toLowerCase());
    expect(names).not.toContain('accept');
    expect(names).not.toContain('content-type');
    expect(names).not.toContain('idempotency-key');
  });

  it('leaves out Authorization when signed out, and does not throw', async () => {
    setup({ getToken: () => null });
    expect(await authHeaders()).toEqual({
      'User-Agent': USER_AGENT,
      'X-App-Version': '3.0.0',
      'X-Device-Id': 'device-label-1',
    });
  });

  it.each([
    ['an empty token', () => ''],
    ['a token getter that throws', () => { throw new Error('storage is locked'); }],
    ['an async token getter that rejects', () => Promise.reject(new Error('storage is locked'))],
  ] as [string, () => string | Promise<string>][])('leaves out Authorization for %s', async (_name, getToken) => {
    setup({ getToken });
    const headers = await authHeaders();
    expect(headers.Authorization).toBeUndefined();
    expect(headers['User-Agent']).toBe(USER_AGENT);
  });

  it('leaves out X-Device-Id when there is none', async () => {
    setup({ getDeviceId: () => null });
    expect(Object.keys(await authHeaders())).toEqual(['User-Agent', 'X-App-Version', 'Authorization']);
  });

  it('reads an async getter and reads it again for every call', async () => {
    let token: string | null = 'token-A';
    setup({ getToken: async () => token });
    expect((await authHeaders()).Authorization).toBe('Bearer token-A');
    token = 'token-B';
    expect((await authHeaders()).Authorization).toBe('Bearer token-B');
    token = null;
    expect((await authHeaders()).Authorization).toBeUndefined();
  });

  it('adds the extra headers', async () => {
    setup();
    const headers = await authHeaders({ 'X-GuestId-Device': 'secret-TEST0001' });
    expect(headers).toEqual({
      Authorization: 'Bearer token-A',
      'User-Agent': USER_AGENT,
      'X-App-Version': '3.0.0',
      'X-Device-Id': 'device-label-1',
      'X-GuestId-Device': 'secret-TEST0001',
    });
  });

  it('adds the extra headers when signed out too', async () => {
    setup({ getToken: () => null });
    const headers = await authHeaders({ 'X-GuestId-Device': 'secret-TEST0001' });
    expect(headers['X-GuestId-Device']).toBe('secret-TEST0001');
    expect(headers.Authorization).toBeUndefined();
  });

  // With no token and no device id, only the names the client always sets can show up, and only under its own spelling.
  it.each([
    ['Authorization', []],
    ['authorization', []],
    ['AUTHORIZATION', []],
    ['Accept', []],
    ['idempotency-key', []],
    ['X-DEVICE-ID', []],
    ['User-Agent', ['User-Agent']],
    ['user-agent', ['User-Agent']],
    ['x-app-version', ['X-App-Version']],
  ])('drops %s from the extra headers', async (given, kept) => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    setup({ getToken: () => null, getDeviceId: () => null });
    const headers = await authHeaders({ [given as string]: 'forged' });
    expect(Object.values(headers)).not.toContain('forged');
    expect(Object.keys(headers).filter((name) => name.toLowerCase() === (given as string).toLowerCase())).toEqual(kept);
  });

  it('keeps the bearer when the extra headers try to replace it', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    setup();
    const headers = await authHeaders({ authorization: 'Bearer forged', 'X-Trace': 'one' });
    expect(headers.Authorization).toBe('Bearer token-A');
    expect(headers['X-Trace']).toBe('one');
    expect(Object.keys(headers).filter((name) => name.toLowerCase() === 'authorization')).toEqual(['Authorization']);
  });

  it('warns once in development, naming the header and not its value', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    setup();
    await authHeaders({ authorization: 'Bearer secret-value-TEST0001' });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('authorization');
    expect(String(warn.mock.calls[0][0])).not.toContain('secret-value-TEST0001');
  });

  it('does not warn outside development or when nothing is dropped', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    setup();
    await authHeaders({ 'X-Trace': 'one' });
    globals.__DEV__ = false;
    await authHeaders({ authorization: 'Bearer forged' });
    expect(warn).not.toHaveBeenCalled();
  });

  it('returns a new object every time and does not change the extra headers it was given', async () => {
    setup();
    const extra = { 'X-Trace': 'one' };
    const first = await authHeaders(extra);
    first['X-Trace'] = 'changed';
    first.Authorization = 'changed';
    expect(extra).toEqual({ 'X-Trace': 'one' });
    const second = await authHeaders(extra);
    expect(second['X-Trace']).toBe('one');
    expect(second.Authorization).toBe('Bearer token-A');
  });

  it('never throws, even before the client is configured', async () => {
    resetApiConfig();
    await expect(authHeaders()).resolves.toEqual({});
    configureApi({ getToken: () => 'token-A' });
    await expect(authHeaders({ 'X-Trace': 'one' })).resolves.toEqual({ Authorization: 'Bearer token-A', 'X-Trace': 'one' });
  });
});

describe('getAccessToken', () => {
  it('gives the token of the configured getter when signed in', async () => {
    setup();
    await expect(getAccessToken()).resolves.toBe('token-A');
  });

  it('gives null when signed out', async () => {
    setup({ getToken: () => null });
    await expect(getAccessToken()).resolves.toBeNull();
  });

  it('follows the getter as the session changes, and waits for an async getter', async () => {
    let token: string | null = null;
    setup({ getToken: async () => token });
    await expect(getAccessToken()).resolves.toBeNull();
    token = 'token-B';
    await expect(getAccessToken()).resolves.toBe('token-B');
  });

  it('gives null when there is no getter or when it fails', async () => {
    resetApiConfig();
    await expect(getAccessToken()).resolves.toBeNull();
    setup({
      getToken: () => {
        throw new Error('storage is locked');
      },
    });
    await expect(getAccessToken()).resolves.toBeNull();
  });

  it('calls the getter itself and nothing else', async () => {
    const getToken = jest.fn(() => 'token-A');
    setup({ getToken });
    await getAccessToken();
    expect(getToken).toHaveBeenCalledTimes(1);
    expect(getToken).toHaveBeenCalledWith();
  });

  it('can be passed as the getToken argument of downloadAndShare', async () => {
    setup();
    const source: TokenSource = getAccessToken;
    await expect(Promise.resolve(source())).resolves.toBe('token-A');
  });
});
