/**
 * The fake server keeps to master plan section 5 where a test can notice: the envelope, the status and error codes, the
 * bearer rules, the forced flows, the version gate and idempotency. These tests talk to its `fetch` directly (no React,
 * no app code), so a failure here is a fault of the harness and not of the app.
 */
import { apiError, busy, conflict, created, forbidden, noContent, notFound, ok, page, paged, rateLimited, reply, unauthenticated, upgradeRequired, validationFailed } from '../envelope';
import { FAKE_BASE_URL, createFakeServer, type FakeServer } from '../fakeServer';
import { FIXTURE_PASSWORD, staffIdOf } from '../fixtures';

interface Call {
  status: number;
  json: any;
  headers: (name: string) => string | null;
}

interface CallOptions {
  body?: unknown;
  token?: string | null;
  headers?: Record<string, string>;
}

async function call(server: FakeServer, method: string, path: string, options: CallOptions = {}): Promise<Call> {
  const headers: Record<string, string> = { Accept: 'application/json', ...options.headers };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await server.fetch(`${FAKE_BASE_URL}${path}`, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  return { status: response.status, json: text === '' ? undefined : JSON.parse(text), headers: (name) => response.headers.get(name) };
}

const get = (server: FakeServer, path: string, token?: string | null) => call(server, 'GET', path, { token });
const post = (server: FakeServer, path: string, options?: CallOptions) => call(server, 'POST', path, options);

/** A token for the employee, issued the way a sign-in would. */
function employeeToken(server: FakeServer, deviceId?: string): string {
  return server.issueToken('employee', { deviceId });
}

describe('the envelope helpers (plan 5.1, 5.2, 5.4)', () => {
  it('ok, created and noContent', () => {
    expect(ok({ id: 1 })).toMatchObject({ status: 200, body: { data: { id: 1 } } });
    expect(ok({ id: 1 }).body).not.toHaveProperty('meta');
    expect(ok([], { total: 0 }).body).toEqual({ data: [], meta: { total: 0 } });
    expect(created({ id: 2 })).toMatchObject({ status: 201, body: { data: { id: 2 } } });
    expect(noContent()).toMatchObject({ status: 204, body: undefined });
  });

  it('page answers cursor meta and paged answers page-number meta', () => {
    expect(page([1, 2], 'abc').body).toEqual({ data: [1, 2], meta: { next_cursor: 'abc', has_more: true } });
    expect(page([1]).body).toEqual({ data: [1], meta: { next_cursor: null, has_more: false } });
    expect(paged([1, 2], { page: 2, per_page: 2, total: 9 }).body).toEqual({ data: [1, 2], meta: { page: 2, per_page: 2, total: 9 } });
  });

  it('every failure has the error envelope with the plan status and code', () => {
    const cases: [ReturnType<typeof apiError>, number, string][] = [
      [unauthenticated(), 401, 'unauthenticated'],
      [unauthenticated('password_changed'), 401, 'password_changed'],
      [forbidden(), 403, 'forbidden'],
      [notFound(), 404, 'not_found'],
      [validationFailed({ name: ['Required.'] }), 422, 'validation_failed'],
      [conflict('already_done'), 409, 'conflict'],
      [conflict('older_copy', undefined, 'stale'), 409, 'stale'],
      [upgradeRequired(), 426, 'upgrade_required'],
      [rateLimited(12), 429, 'rate_limited'],
      [busy(), 503, 'busy'],
    ];
    for (const [answer, status, code] of cases) {
      expect(answer.status).toBe(status);
      expect(answer.body).toMatchObject({ error: { code, message: expect.any(String) } });
    }
    expect(validationFailed({ name: ['Required.'] }).body).toEqual({
      error: { code: 'validation_failed', message: expect.any(String), fields: { name: ['Required.'] } },
    });
    expect(conflict('already_done').body).toMatchObject({ error: { reason: 'already_done' } });
    expect(rateLimited(12).headers).toEqual({ 'Retry-After': '12' });
    expect(busy().headers).toEqual({ 'Retry-After': '5' });
  });

  it('reply builds an answer from parts', () => {
    expect(reply(202, { data: 1 }, { 'X-Test': 'yes' })).toMatchObject({ status: 202, headers: { 'X-Test': 'yes' } });
  });
});

describe('routes', () => {
  it('answers plain data as ok(data), a reply as it is, and nothing as 204', async () => {
    const server = createFakeServer();
    const token = employeeToken(server);
    server.get('/plain', [1, 2, 3]);
    server.get('/ready', created({ id: 5 }));
    server.get('/empty', () => undefined);
    expect(await get(server, '/plain', token)).toMatchObject({ status: 200, json: { data: [1, 2, 3] } });
    expect(await get(server, '/ready', token)).toMatchObject({ status: 201, json: { data: { id: 5 } } });
    expect(await get(server, '/empty', token)).toMatchObject({ status: 204, json: undefined });
  });

  it('hands the handler the params, the query and the parsed body', async () => {
    const server = createFakeServer();
    const token = employeeToken(server);
    let seen: any;
    server.post('/exit-passes/:id/notes/:note', (request) => {
      seen = request;
      return ok({ saved: true });
    });
    await post(server, '/exit-passes/12/notes/a%20b?ids[]=1&ids[]=2&name=x+y&flag', { token, body: { text: 'hello' } });
    expect(seen.params).toEqual({ id: '12', note: 'a b' });
    expect(seen.query).toEqual({ ids: ['1', '2'], name: 'x y', flag: '' });
    expect(seen.body).toEqual({ text: 'hello' });
    expect(seen.path).toBe('/exit-passes/12/notes/a%20b');
    expect(seen.bearer).toBe(token);
    expect(seen.user.me.user.staff_id).toBe(staffIdOf('employee'));
  });

  it('answers an unknown URL with 404 not_found and a wrong method with 405 bad_request', async () => {
    const server = createFakeServer();
    const token = employeeToken(server);
    server.get('/things', []);
    expect(await get(server, '/nothing-here', token)).toMatchObject({ status: 404, json: { error: { code: 'not_found' } } });
    expect(await post(server, '/things', { token })).toMatchObject({
      status: 405,
      json: { error: { code: 'bad_request', reason: 'method_not_allowed' } },
    });
  });

  it('a later registration of the same route replaces the earlier one', async () => {
    const server = createFakeServer();
    const token = employeeToken(server);
    server.get('/things', ['old']);
    server.get('/things', ['new']);
    expect((await get(server, '/things', token)).json.data).toEqual(['new']);
  });

  it('a handler that throws answers 500 server_error and is kept in `errors`, not applied', async () => {
    const server = createFakeServer();
    const token = employeeToken(server);
    server.get('/boom', () => {
      throw new Error('broken handler');
    });
    const answer = await get(server, '/boom', token);
    expect(answer).toMatchObject({ status: 500, json: { error: { code: 'server_error' } } });
    expect(server.errors).toHaveLength(1);
    expect(server.applied('GET /boom')).toHaveLength(0);
  });

  it('works under any base URL that has /api/v1 in it', async () => {
    const server = createFakeServer();
    const token = employeeToken(server);
    server.get('/things', ['x']);
    const response = await server.fetch('https://other.example/api/v1/things', { method: 'GET', headers: { Authorization: `Bearer ${token}` } });
    expect(response.status).toBe(200);
  });
});

describe('tokens and sign-in (plan 5.8)', () => {
  it('needs a bearer for a v1 route, but not for the routes marked auth: false', async () => {
    const server = createFakeServer();
    server.get('/open', ['public'], { auth: false });
    server.get('/closed', ['private']);
    expect((await get(server, '/open')).status).toBe(200);
    expect(await get(server, '/closed')).toMatchObject({ status: 401, json: { error: { code: 'unauthenticated' } } });
    expect((await get(server, '/closed', 'not-a-token')).status).toBe(401);
  });

  it('signs a fixture person in with the shared password, in upper or lower case, and answers the login payload', async () => {
    const server = createFakeServer();
    const answer = await post(server, '/auth/login', {
      body: { user_id: ` ${staffIdOf('hod').toLowerCase()} `, password: FIXTURE_PASSWORD, device: { id: 'phone-1', name: 'Test phone', platform: 'ios' } },
    });
    expect(answer.status).toBe(200);
    expect(answer.json.data).toMatchObject({
      token_type: 'Bearer',
      forced: null,
      shared_device: false,
      user: { staff_id: staffIdOf('hod'), role: 'HOD' },
    });
    expect(answer.json.data.token).toMatch(/^fake-token-/);
    // A phone that is not shared gets a PIN trust value; the token works on /me.
    expect(answer.json.data.device_secret).toMatch(/^fake-secret-/);
    expect((await get(server, '/me', answer.json.data.token)).json.data.user.staff_id).toBe(staffIdOf('hod'));
  });

  it('refuses a wrong password with 422 and fields, and a person who is switched off', async () => {
    const server = createFakeServer();
    const wrong = await post(server, '/auth/login', { body: { user_id: staffIdOf('employee'), password: 'nope' } });
    expect(wrong).toMatchObject({ status: 422, json: { error: { code: 'validation_failed', fields: { user_id: [expect.any(String)] } } } });
    server.deactivate('employee');
    const off = await post(server, '/auth/login', { body: { user_id: staffIdOf('employee'), password: FIXTURE_PASSWORD } });
    expect(off.status).toBe(422);
    expect(server.tokens.size).toBe(0);
  });

  it('shared accounts (security, sysadmin) get no device secret and a shared token', async () => {
    const server = createFakeServer();
    const answer = await post(server, '/auth/login', { body: { user_id: staffIdOf('security'), password: FIXTURE_PASSWORD, device: { id: 'gate-1' } } });
    expect(answer.json.data).toMatchObject({ shared_device: true, device_secret: null });
  });

  it('issuing a token deletes the same person\'s earlier token of the same device id, and no other', async () => {
    const server = createFakeServer();
    const first = employeeToken(server, 'phone-1');
    const other = employeeToken(server, 'phone-2');
    const second = employeeToken(server, 'phone-1');
    expect(server.tokens.has(first)).toBe(false);
    expect(server.tokens.has(other)).toBe(true);
    expect(server.tokens.has(second)).toBe(true);
  });

  it('logout deletes the token and this phone\'s device row, and answers 204', async () => {
    const server = createFakeServer();
    const token = employeeToken(server);
    await call(server, 'PUT', '/devices/phone-1', { token, body: { push_token: 'fcm-1', platform: 'ios' } });
    expect(server.devices.size).toBe(1);
    expect((await post(server, '/auth/logout', { token })).status).toBe(204);
    expect(server.tokens.has(token)).toBe(false);
    expect(server.devices.size).toBe(0);
    expect((await get(server, '/me', token)).status).toBe(401);
  });

  it('PIN: only with the secret this phone was given, for a personal account', async () => {
    const server = createFakeServer();
    server.user('employee').pin = '1234';
    const login = await post(server, '/auth/login', { body: { user_id: staffIdOf('employee'), password: FIXTURE_PASSWORD } });
    const secret = login.json.data.device_secret;
    const wrongPin = await post(server, '/auth/pin', { body: { user_id: staffIdOf('employee'), pin: '0000', device_secret: secret } });
    expect(wrongPin).toMatchObject({ status: 422, json: { error: { fields: { pin: [expect.any(String)] } } } });
    const noSecret = await post(server, '/auth/pin', { body: { user_id: staffIdOf('employee'), pin: '1234', device_secret: 'guess' } });
    expect(noSecret.json.error.reason).toBe('pin_unavailable');
    const good = await post(server, '/auth/pin', { body: { user_id: staffIdOf('employee'), pin: '1234', device_secret: secret } });
    expect(good.status).toBe(200);
  });
});

describe('the 401 switches', () => {
  it('revoke(code): the next request of each token answers 401 with that code, once; the token is then gone', async () => {
    const server = createFakeServer();
    const token = employeeToken(server);
    server.revoke('password_changed');
    expect(await get(server, '/me', token)).toMatchObject({ status: 401, json: { error: { code: 'password_changed' } } });
    expect(server.tokens.has(token)).toBe(false);
    expect((await get(server, '/me', token)).json.error.code).toBe('unauthenticated');
  });

  it('revoke(code, who) leaves the other people alone', async () => {
    const server = createFakeServer();
    const employee = employeeToken(server);
    const hod = server.issueToken('hod');
    server.revoke('token_idle', 'employee');
    expect((await get(server, '/me', employee)).json.error.code).toBe('token_idle');
    expect((await get(server, '/me', hod)).status).toBe(200);
  });

  it('changePassword makes the older tokens answer password_changed and the new password works', async () => {
    const server = createFakeServer();
    const token = employeeToken(server);
    server.changePassword('employee', 'brand-new-pw');
    expect((await get(server, '/me', token)).json.error.code).toBe('password_changed');
    const login = await post(server, '/auth/login', { body: { user_id: staffIdOf('employee'), password: 'brand-new-pw' } });
    expect(login.status).toBe(200);
  });

  it('deactivate makes the tokens answer account_inactive', async () => {
    const server = createFakeServer();
    const token = employeeToken(server);
    server.deactivate('employee');
    expect((await get(server, '/me', token)).json.error.code).toBe('account_inactive');
  });
});

describe('forced flows (plan 5.7)', () => {
  it('every route outside the allow-list answers 409 first_login; /me, devices and logout still work', async () => {
    const server = createFakeServer();
    server.get('/feed', []);
    server.setForced('first_login', 'employee');
    const token = employeeToken(server);

    expect(await get(server, '/feed', token)).toMatchObject({ status: 409, json: { error: { code: 'first_login' } } });
    expect((await get(server, '/me', token)).json.data.forced).toBe('first_login');
    expect((await call(server, 'PUT', '/devices/phone-1', { token, body: { push_token: 'x' } })).status).toBe(200);
    expect((await post(server, '/auth/logout', { token })).status).toBe(204);
  });

  it('the forced password change clears the step (or moves to the PIN step) and the person gets in', async () => {
    const server = createFakeServer();
    server.get('/feed', []);
    server.setForced('first_login', 'employee', { then: 'new_pin' });
    const token = employeeToken(server);
    const change = await post(server, '/auth/first-login/password', {
      token,
      body: { current_password: FIXTURE_PASSWORD, password: 'a-better-pass-1', password_confirmation: 'a-better-pass-1' },
    });
    expect(change).toMatchObject({ status: 200, json: { data: { forced: 'new_pin' } } });
    expect((await get(server, '/feed', token)).json.error.code).toBe('new_pin');

    const pin = await post(server, '/auth/pin/new', { token, body: { pin: '4321', pin_confirmation: '4321' } });
    expect(pin.status).toBe(200);
    expect(pin.json.data.device_secret).toMatch(/^fake-secret-/);
    expect((await get(server, '/feed', token)).status).toBe(200);
  });

  it('refuses a weak or unconfirmed new password with field errors', async () => {
    const server = createFakeServer();
    server.setForced('first_login', 'employee');
    const token = employeeToken(server);
    const weak = await post(server, '/auth/first-login/password', {
      token,
      body: { current_password: FIXTURE_PASSWORD, password: 'short', password_confirmation: 'short' },
    });
    expect(weak).toMatchObject({ status: 422, json: { error: { fields: { password: [expect.any(String)] } } } });
  });

  it('setForced(null) clears the step', async () => {
    const server = createFakeServer();
    server.get('/feed', []);
    server.setForced('new_pin');
    const token = employeeToken(server);
    expect((await get(server, '/feed', token)).status).toBe(409);
    server.setForced(null);
    expect((await get(server, '/feed', token)).status).toBe(200);
  });
});

describe('the version gate (plan 5.2: 426 upgrade_required)', () => {
  const headers = (version: string) => ({ 'X-App-Version': version, 'User-Agent': 'CoraFlow/x (ios; build 1) CoraFlowSignin/3' });

  it('answers 426 for an X-App-Version below the settings minimum, except on /settings/app', async () => {
    const server = createFakeServer();
    server.get('/feed', []);
    const token = employeeToken(server);
    server.setSettings({ min_supported: { ios: '3.1.0' } });
    expect(await call(server, 'GET', '/feed', { token, headers: headers('3.0.9') })).toMatchObject({ status: 426, json: { error: { code: 'upgrade_required' } } });
    expect((await call(server, 'GET', '/feed', { token, headers: headers('3.1.0') })).status).toBe(200);
    expect((await call(server, 'GET', '/settings/app', { headers: headers('1.0.0') })).status).toBe(200);
    // Like the portal's middleware, the gate only runs on a matched route: an unknown URL is still 404.
    expect((await call(server, 'GET', '/nowhere', { token, headers: headers('1.0.0') })).status).toBe(404);
  });

  it('can be switched off, and uses the android minimum for an android user agent', async () => {
    const server = createFakeServer();
    server.get('/feed', []);
    const token = employeeToken(server);
    server.setSettings({ min_supported: { ios: '0.0.0', android: '9.0.0' } });
    const android = { 'X-App-Version': '3.0.0', 'User-Agent': 'CoraFlow/3.0.0 (android; build 1) CoraFlowSignin/3' };
    expect((await call(server, 'GET', '/feed', { token, headers: android })).status).toBe(426);
    server.enforceMinVersion = false;
    expect((await call(server, 'GET', '/feed', { token, headers: android })).status).toBe(200);
  });
});

describe('idempotency (plan 5.5)', () => {
  function counting() {
    const server = createFakeServer();
    const token = employeeToken(server);
    let runs = 0;
    server.post('/things', () => {
      runs += 1;
      return created({ id: runs });
    });
    return { server, token, runs: () => runs };
  }

  it('the same key and the same request runs once and replays the first answer with Idempotent-Replay', async () => {
    const { server, token, runs } = counting();
    const options = { token, body: { name: 'a' }, headers: { 'Idempotency-Key': 'key-1' } };
    const first = await post(server, '/things', options);
    const second = await post(server, '/things', options);
    expect(runs()).toBe(1);
    expect(first).toMatchObject({ status: 201, json: { data: { id: 1 } } });
    expect(first.headers('idempotent-replay')).toBeNull();
    expect(second).toMatchObject({ status: 201, json: { data: { id: 1 } } });
    expect(second.headers('idempotent-replay')).toBe('true');

    const [a, b] = server.requests('POST /things');
    expect([a.applied, a.replayed]).toEqual([true, false]);
    expect([b.applied, b.replayed]).toEqual([false, true]);
    expect(server.applied('POST /things')).toHaveLength(1);
  });

  it('the same key with a different request answers 422 idempotency_key_reused and runs nothing', async () => {
    const { server, token, runs } = counting();
    await post(server, '/things', { token, body: { name: 'a' }, headers: { 'Idempotency-Key': 'key-1' } });
    const other = await post(server, '/things', { token, body: { name: 'b' }, headers: { 'Idempotency-Key': 'key-1' } });
    expect(other).toMatchObject({ status: 422, json: { error: { code: 'idempotency_key_reused' } } });
    expect(runs()).toBe(1);
  });

  it('a key still running answers 409 idempotency_in_progress with Retry-After 2', async () => {
    const server = createFakeServer();
    const token = employeeToken(server);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let runs = 0;
    server.post('/slow', async () => {
      runs += 1;
      await gate;
      return created({ done: true });
    });
    const options = { token, body: {}, headers: { 'Idempotency-Key': 'key-slow' } };
    const first = post(server, '/slow', options);
    const second = await post(server, '/slow', options);
    expect(second).toMatchObject({ status: 409, json: { error: { code: 'idempotency_in_progress' } } });
    expect(second.headers('retry-after')).toBe('2');
    release();
    expect((await first).status).toBe(201);
    // Once the first has finished, the same key replays it.
    const third = await post(server, '/slow', options);
    expect(third.headers('idempotent-replay')).toBe('true');
    expect(runs).toBe(1);
  });

  it('keeps only final answers: 422 and 409 conflict are replayed; 429, 500 and 401 clear the claim so the retry runs again', async () => {
    const server = createFakeServer();
    const token = employeeToken(server);
    const answers = [validationFailed({ a: ['bad'] }), conflict('done_already'), rateLimited(1), apiError('server_error', 'Oops', 500)];
    let runs = 0;
    server.post('/mixed', () => answers[runs++ % answers.length]);

    const keyed = (key: string) => post(server, '/mixed', { token, body: {}, headers: { 'Idempotency-Key': key } });
    await keyed('k422');
    expect((await keyed('k422')).headers('idempotent-replay')).toBe('true');
    await keyed('k409');
    expect((await keyed('k409')).headers('idempotent-replay')).toBe('true');
    expect(runs).toBe(2);
    await keyed('k429'); // runs 3
    await keyed('k429'); // runs again (4): a stored 429 would never clear
    expect(runs).toBe(4);
  });

  it('an answer that carries a secret is kept as a status only: the replay is {data: null, meta: {replayed, refetch}}', async () => {
    const server = createFakeServer();
    const token = employeeToken(server);
    let runs = 0;
    server.post('/secrets', () => {
      runs += 1;
      return ok({ device_secret: 'abc' });
    });
    const options = { token, body: {}, headers: { 'Idempotency-Key': 'key-s' } };
    expect((await post(server, '/secrets', options)).json.data.device_secret).toBe('abc');
    const replay = await post(server, '/secrets', options);
    expect(replay.json).toEqual({ data: null, meta: { replayed: true, refetch: true } });
    expect(replay.headers('idempotent-replay')).toBe('true');
    expect(runs).toBe(1);
  });

  it('idempotency: "nostore" never keeps the answer, "required" refuses a missing key with 400, false switches replay off', async () => {
    const server = createFakeServer();
    const token = employeeToken(server);
    server.post('/nostore', () => ok({ n: 1 }), { idempotency: 'nostore' });
    server.post('/required', () => created({}), { idempotency: 'required' });
    let plainRuns = 0;
    server.post('/plain', () => {
      plainRuns += 1;
      return created({});
    }, { idempotency: false });

    const keyed = (key: string) => ({ token, body: {}, headers: { 'Idempotency-Key': key } });
    await post(server, '/nostore', keyed('k-nostore'));
    expect((await post(server, '/nostore', keyed('k-nostore'))).json).toEqual({ data: null, meta: { replayed: true, refetch: true } });
    expect(await post(server, '/required', { token, body: {} })).toMatchObject({ status: 400, json: { error: { code: 'bad_request' } } });
    expect((await post(server, '/required', keyed('k-required'))).status).toBe(201);
    await post(server, '/plain', keyed('k-plain'));
    await post(server, '/plain', keyed('k-plain'));
    expect(plainRuns).toBe(2);
  });

  it('a key belongs to one person: another person using the same key runs their own request', async () => {
    const server = createFakeServer();
    const mine = employeeToken(server);
    const hers = server.issueToken('hod');
    let runs = 0;
    server.post('/things', () => {
      runs += 1;
      return created({ id: runs });
    });
    const headers = { 'Idempotency-Key': 'shared-key' };
    await post(server, '/things', { token: mine, body: {}, headers });
    const other = await post(server, '/things', { token: hers, body: {}, headers });
    expect(other.headers('idempotent-replay')).toBeNull();
    expect(runs).toBe(2);
  });

  it('reads never replay: a GET with a key runs every time', async () => {
    const server = createFakeServer();
    const token = employeeToken(server);
    let runs = 0;
    server.get('/count', () => ok({ runs: ++runs }));
    await call(server, 'GET', '/count', { token, headers: { 'Idempotency-Key': 'k' } });
    await call(server, 'GET', '/count', { token, headers: { 'Idempotency-Key': 'k' } });
    expect(runs).toBe(2);
  });
});

describe('failNext, dropResponse and the network switch', () => {
  it('failNext answers the given reply for the next matching request(s) and then lets the route run', async () => {
    const server = createFakeServer();
    const token = employeeToken(server);
    server.get('/feed', ['ok']);
    server.failNext(busy(), { match: 'GET /feed', times: 2 });
    expect((await get(server, '/feed', token)).status).toBe(503);
    expect((await get(server, '/feed', token)).status).toBe(503);
    expect((await get(server, '/feed', token)).status).toBe(200);
    // A failed answer is not an applied one.
    expect(server.applied('GET /feed')).toHaveLength(1);
  });

  it('clearFailures forgets the failNext and dropResponse switches that are not used up', async () => {
    const server = createFakeServer();
    const token = employeeToken(server);
    server.get('/feed', ['ok']);
    server.failNext(busy(), { match: 'GET /feed', times: 5 });
    expect((await get(server, '/feed', token)).status).toBe(503);
    server.dropResponse({ match: 'GET /feed', times: 5 });
    server.clearFailures();
    expect((await get(server, '/feed', token)).status).toBe(200);
  });

  it('dropResponse: the server applies the request, then the app never sees the answer', async () => {
    const server = createFakeServer();
    const token = employeeToken(server);
    let runs = 0;
    server.post('/things', () => {
      runs += 1;
      return created({ id: runs });
    });
    server.dropResponse({ match: 'POST /things' });
    const options = { token, body: { a: 1 }, headers: { 'Idempotency-Key': 'lost-1' } };
    await expect(post(server, '/things', options)).rejects.toThrow('Network request failed');
    const [lost] = server.requests('POST /things');
    expect(lost).toMatchObject({ applied: true, dropped: true, status: 201 });

    // The retry carries the same key: the server replays the first answer instead of applying a second time.
    const retry = await post(server, '/things', options);
    expect(retry).toMatchObject({ status: 201, json: { data: { id: 1 } } });
    expect(retry.headers('idempotent-replay')).toBe('true');
    expect(runs).toBe(1);
  });

  it('setOnline(false): every request fails like a dropped connection and is not in the log', async () => {
    const server = createFakeServer();
    const token = employeeToken(server);
    server.get('/feed', []);
    server.setOnline(false);
    expect(server.online).toBe(false);
    await expect(get(server, '/feed', token)).rejects.toThrow('Network request failed');
    expect(server.log).toHaveLength(0);
    expect(server.unreachable).toEqual(['GET /feed']);
    server.setOnline(true);
    expect((await get(server, '/feed', token)).status).toBe(200);
  });

  it('an aborted request throws an AbortError', async () => {
    const server = createFakeServer();
    const controller = new AbortController();
    controller.abort();
    await expect(server.fetch(`${FAKE_BASE_URL}/settings/app`, { method: 'GET', signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('the request log', () => {
  it('records the bearer, the person, the key, the status and the answer of every request', async () => {
    const server = createFakeServer();
    const token = employeeToken(server);
    server.post('/things', () => created({ id: 7 }));
    await post(server, '/things?x=1', { token, body: { a: 1 }, headers: { 'Idempotency-Key': 'k-log' } });
    await get(server, '/me', 'wrong-token');

    const [first, second] = server.log;
    expect(first).toMatchObject({
      index: 0,
      method: 'POST',
      path: '/things',
      query: { x: '1' },
      body: { a: 1 },
      bearer: token,
      staffId: staffIdOf('employee'),
      idempotencyKey: 'k-log',
      status: 201,
      response: { data: { id: 7 } },
    });
    expect(second).toMatchObject({ index: 1, bearer: 'wrong-token', staffId: null, status: 401 });
  });

  it('requests() matches "METHOD /pattern/:param", a bare path, a RegExp and a function', async () => {
    const server = createFakeServer();
    const token = employeeToken(server);
    server.get('/exit-passes/:id', ok({}));
    server.post('/exit-passes/:id/approve', ok({}));
    await get(server, '/exit-passes/1', token);
    await get(server, '/exit-passes/2', token);
    await post(server, '/exit-passes/2/approve', { token });

    expect(server.requests('GET /exit-passes/:id')).toHaveLength(2);
    expect(server.requests('/exit-passes/:id')).toHaveLength(2);
    expect(server.requests('POST /exit-passes/:id/approve')).toHaveLength(1);
    expect(server.requests(/^GET \/exit-passes\/2$/)).toHaveLength(1);
    expect(server.requests((request) => request.method === 'POST')).toHaveLength(1);
    expect(server.requests()).toHaveLength(3);
  });
});

describe('settings, the pulse and channel authorisation', () => {
  it('GET /settings/app answers the live settings body and setSettings changes it deeply', async () => {
    const server = createFakeServer();
    expect((await get(server, '/settings/app')).json.data).toMatchObject({ mode: 'native', realtime: { versions: false, socket: false } });
    server.setSettings({ mode: 'web', realtime: { versions: true, host: 'relay.test' } });
    const settings = (await get(server, '/settings/app')).json.data;
    expect(settings).toMatchObject({ mode: 'web', realtime: { versions: true, socket: false, host: 'relay.test', poll_seconds: 30 } });
  });

  it('GET /sync/pulse answers the versions a test set, and which modules are wide', async () => {
    const server = createFakeServer();
    const token = employeeToken(server);
    server.setVersion('exit_pass', 41);
    server.setVersion('feed', 7, { wide: true });
    expect((await get(server, '/sync/pulse', token)).json.data).toEqual({ versions: { exit_pass: 41, feed: 7 }, wide: ['feed'], poll_seconds: 30 });
  });

  it('POST /broadcasting/auth signs only the person\'s own channel, and answers the bare {auth} shape', async () => {
    const server = createFakeServer();
    const token = employeeToken(server);
    const id = server.user('employee').me.user.id;
    const own = await post(server, '/broadcasting/auth', { token, body: { socket_id: '1.2', channel_name: `private-user.${id}` } });
    expect(own).toMatchObject({ status: 200, json: { auth: expect.stringMatching(/^fake-app-key:/) } });
    const foreign = await post(server, '/broadcasting/auth', { token, body: { socket_id: '1.2', channel_name: 'private-user.1' } });
    expect(foreign.status).toBe(403);
  });
});

describe('people', () => {
  it('addUser adds a person of your own; user() finds a person by role or by staff id', async () => {
    const server = createFakeServer({ users: false });
    expect(server.users.size).toBe(0);
    const added = server.addUser('employee', { password: 'only-mine', pin: '1111' });
    expect(server.user('employee')).toBe(added);
    expect(server.user(staffIdOf('employee').toLowerCase())).toBe(added);
    expect(() => server.user('nobody')).toThrow('no such person');
    const login = await post(server, '/auth/login', { body: { user_id: staffIdOf('employee'), password: 'only-mine' } });
    expect(login.status).toBe(200);
  });

  it('defaults: false leaves the server without the built-in routes', async () => {
    const server = createFakeServer({ defaults: false });
    expect(await get(server, '/settings/app')).toMatchObject({ status: 404 });
  });
});
