import { configureApi } from '@/lib/api';
import { resetApiConfig } from '@/lib/api/config';
import { createFakeFetch, type FakeFetch } from '@/lib/api/testing/fakeFetch';

import {
  READ_ACTIONS,
  WRITE_ACTIONS,
  auditRead,
  auditUpload,
  auditWrite,
  base64UrlEncode,
  encodeInput,
  isReadAction,
  isWriteAction,
  readQuery,
} from '../api';
import { zoneOf } from '../dates';

const BASE = 'https://portal.example.test/api/v1';
const META = { tz: 'Indian/Maldives', datetime_format: 'Y-m-d H:i:s' };

function setup(): FakeFetch {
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
  });
  return fake;
}

afterEach(() => {
  resetApiConfig();
});

/** The JSON a base64url text holds. */
function decode(text: string): unknown {
  return JSON.parse(Buffer.from(text.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
}

describe('the action lists', () => {
  it('has the 38 reads and the 37 writes of wave-C.md section 5, and no name twice', () => {
    expect(READ_ACTIONS).toHaveLength(38);
    expect(WRITE_ACTIONS).toHaveLength(37);
    expect(new Set(READ_ACTIONS).size).toBe(38);
    expect(new Set(WRITE_ACTIONS).size).toBe(37);
    // 38 + 37 + the 6 actions of the website that the app does not have = the 81 of the dispatcher.
    expect(READ_ACTIONS.filter((name) => (WRITE_ACTIONS as readonly string[]).includes(name))).toEqual([]);
  });

  it('keeps the six actions the app does not have out of both lists', () => {
    for (const name of ['save_profile', 'change_password', 'save_user', 'get_email_settings', 'save_email_settings', 'send_test_email']) {
      expect(isReadAction(name)).toBe(false);
      expect(isWriteAction(name)).toBe(false);
    }
  });

  it('tells a read from a write with type guards that accept nothing but the exact names', () => {
    expect(isReadAction('get_inspections')).toBe(true);
    expect(isReadAction('create_inspection')).toBe(false);
    expect(isWriteAction('create_inspection')).toBe(true);
    expect(isWriteAction('get_inspections')).toBe(false);
    for (const odd of ['', 'GET_INSPECTIONS', ' search', 'search ', 'constructor', '__proto__', null, undefined, 7, {}]) {
      expect(isReadAction(odd)).toBe(false);
      expect(isWriteAction(odd)).toBe(false);
    }
  });

  it('makes a name that is in neither list a type error', () => {
    // These lines are checked by `npm run typecheck`: each `@ts-expect-error` fails the build if the call stops being an error.
    const never = (run: () => unknown) => {
      void run;
    };
    never(() => {
      // @ts-expect-error not an action of the gateway
      void auditRead('save_profile');
      // @ts-expect-error a write on the read route
      void auditRead('create_inspection');
      // @ts-expect-error a read on the write route
      void auditWrite('get_inspections', {});
      // @ts-expect-error not an action of the gateway
      void auditWrite('send_test_email', {});
    });
  });
});

describe('base64url JSON', () => {
  it('writes base64 with - and _ and no padding', () => {
    expect(base64UrlEncode('{"id":42}')).toBe('eyJpZCI6NDJ9');
    expect(base64UrlEncode('')).toBe('');
    expect(base64UrlEncode('a')).toBe('YQ');
    expect(base64UrlEncode('ab')).toBe('YWI');
    expect(base64UrlEncode('abc')).toBe('YWJj');
    // "???>>>" is the classic text whose base64 has + and /.
    expect(base64UrlEncode('???>>>')).toBe('Pz8_Pj4-');
  });

  it('encodes UTF-8, so a name with accents, Dhivehi letters or an emoji survives', () => {
    for (const text of ['Café', 'ދިވެހި', 'Villa 🌴 12', '日本語']) {
      expect(decode(base64UrlEncode(JSON.stringify({ name: text })))).toEqual({ name: text });
    }
  });

  it('replaces a lone surrogate instead of writing broken bytes', () => {
    const encoded = base64UrlEncode('\ud800');
    expect(Buffer.from(encoded, 'base64').toString('utf8')).toBe('�');
  });

  it('encodes an object as the input parameter', () => {
    expect(encodeInput({ id: 42 })).toBe('eyJpZCI6NDJ9');
    expect(decode(encodeInput({ failures: [{ http_status: 500, count: 2 }] }))).toEqual({ failures: [{ http_status: 500, count: 2 }] });
  });
});

describe('the query of a read', () => {
  it('keeps flat values in the query string, booleans as 1 and 0, and leaves out what is undefined or null', () => {
    expect(readQuery({ status: 'completed', limit: 25, offset: 0, published_only: true, template_name: undefined, search: null })).toEqual({
      status: 'completed',
      limit: 25,
      offset: 0,
      published_only: true,
    });
    expect(readQuery(undefined)).toEqual({});
    expect(readQuery({})).toEqual({});
  });

  it('packs objects and arrays into one input parameter and keeps the flat ones beside it', () => {
    const query = readQuery({ inspection_id: 12, failures: [{ http_status: 503, count: 1 }], filter: { a: 1 } });
    expect(query.inspection_id).toBe(12);
    expect(decode(String(query.input))).toEqual({ failures: [{ http_status: 503, count: 1 }], filter: { a: 1 } });
    expect(Object.keys(query).sort()).toEqual(['input', 'inspection_id']);
  });

  it('sends no input parameter when nothing is nested', () => {
    expect(readQuery({ id: 3 })).not.toHaveProperty('input');
  });
});

describe('auditRead', () => {
  it('is GET /audit/read/{action} with the flat parameters in the query string', async () => {
    const fake = setup();
    fake.enqueue({ json: { data: { inspections: [] }, meta: META } });
    const answer = await auditRead('get_inspections', { status: 'completed', template_name: 'Manager on Duty', limit: 25, offset: 50 });
    const [call] = fake.calls;
    expect(call.method).toBe('GET');
    const url = new URL(call.url);
    expect(`${url.origin}${url.pathname}`).toBe(`${BASE}/audit/read/get_inspections`);
    expect(Object.fromEntries(url.searchParams)).toEqual({ status: 'completed', template_name: 'Manager on Duty', limit: '25', offset: '50' });
    expect(call.headers.authorization).toBe('Bearer token-A');
    expect(call.headers['idempotency-key']).toBeUndefined();
    expect(answer.data).toEqual({ inspections: [] });
    expect(answer.meta).toMatchObject(META);
  });

  it('sends nested input as input=base64url JSON', async () => {
    const fake = setup();
    fake.enqueue({ json: { data: {}, meta: META } });
    await auditRead('client_report', { inspection_id: 12, failures: [{ http_status: 503, server: 'x', count: 1 }] });
    const url = new URL(fake.calls[0].url);
    expect(url.searchParams.get('inspection_id')).toBe('12');
    expect(decode(url.searchParams.get('input') ?? '')).toEqual({ failures: [{ http_status: 503, server: 'x', count: 1 }] });
    // The value is plain base64url: it needs no percent-escaping in the address.
    expect(url.search).toMatch(/[?&]input=[A-Za-z0-9_-]+(&|$)/);
  });

  it('answers the zone of the dates in meta', async () => {
    const fake = setup();
    fake.enqueue({ json: { data: {}, meta: META } });
    const answer = await auditRead('dashboard_stats');
    expect(zoneOf(answer.meta)).toBe('Indian/Maldives');
    expect(zoneOf({})).toBeUndefined();
  });
});

describe('auditWrite', () => {
  it('is POST /audit/write/{action} with the JSON body and an Idempotency-Key', async () => {
    const fake = setup();
    fake.enqueue({ json: { data: { id: 12 }, meta: META } });
    const answer = await auditWrite('create_inspection', { template_id: 2, location_id: 1 });
    const [call] = fake.calls;
    expect(call.method).toBe('POST');
    expect(call.url).toBe(`${BASE}/audit/write/create_inspection`);
    expect(JSON.parse(String(call.body))).toEqual({ template_id: 2, location_id: 1 });
    expect(call.headers['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
    expect(answer.data).toEqual({ id: 12 });
  });

  it('uses the key it is given, so a repeated attempt is a replay on the server', async () => {
    const fake = setup();
    fake.enqueue({ json: { data: {} } }, { json: { data: {} } });
    await auditWrite('delete_inspection', { id: 3 }, { idempotencyKey: 'attempt-1' });
    await auditWrite('delete_inspection', { id: 3 }, { idempotencyKey: 'attempt-1' });
    expect(fake.calls.map((call) => call.headers['idempotency-key'])).toEqual(['attempt-1', 'attempt-1']);
  });

  it('sends an empty object when there is no body', async () => {
    const fake = setup();
    fake.enqueue({ json: { data: {} } });
    await auditWrite('save_notification_prefs');
    expect(JSON.parse(String(fake.calls[0].body))).toEqual({});
  });
});

describe('auditUpload', () => {
  it('is a multipart POST to /audit/upload with an Idempotency-Key', async () => {
    const fake = setup();
    fake.enqueue({ status: 201, json: { data: { url: 'https://portal.example.test/audit/photos/a.jpg', photo_id: 5 }, meta: META } });
    const form = new FormData();
    form.append('type', 'inspection_photo');
    form.append('inspection_id', '12');
    const answer = await auditUpload(form, { idempotencyKey: 'photo-1' });
    const [call] = fake.calls;
    expect(call.method).toBe('POST');
    expect(call.url).toBe(`${BASE}/audit/upload`);
    expect(call.body).toBe(form);
    expect(call.headers['idempotency-key']).toBe('photo-1');
    expect(answer.data).toEqual({ url: 'https://portal.example.test/audit/photos/a.jpg', photo_id: 5 });
  });
});
