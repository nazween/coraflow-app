import { api } from '@/lib/api';
import { createFakeServer } from '@/testing/fakeServer';

import { fetchWifi, isSignableMac, requestDevice, resetCode, signOutDevice, toWifiState } from '../api';
import { MESSAGE_REASON_SHORT, requestFormSchema, wifiAnswerSchema } from '../schemas';
import { answerOf, installWifiRoutes } from '../testing/portal';

function answer(overrides: Record<string, unknown> = {}) {
  const portal = installWifiRoutes(createFakeServer());
  return { ...answerOf(portal), ...overrides };
}

function parse(overrides: Record<string, unknown> = {}) {
  return toWifiState(wifiAnswerSchema.parse(answer(overrides)));
}

describe('toWifiState', () => {
  it('turns the answer of the server into the picture the screens use', () => {
    const state = parse();

    expect(state).toMatchObject({
      hasCode: true,
      status: 'active',
      code: 'coralmoon47',
      parts: ['coral', 'moon', '47'],
      deviceLimit: 2,
      maxDevices: 5,
      devicesUsed: 2,
      resets: { limit: 3, left: 3, retryAfter: null },
      request: { pending: null, canRequest: true, atMaximum: false },
      isApprover: false,
      pendingRequests: 0,
    });
    expect(state.devices.map((device) => [device.name, device.mac, device.macTail, device.signingOut])).toEqual([
      ['Test Phone', 'AA:BB:CC:00:11:22', '…00:11:22', false],
      ['Test Tablet', 'AA:BB:CC:9C:21:7F', '…9C:21:7F', false],
    ]);
  });

  it('shows the code as one piece when the parts do not spell it', () => {
    expect(parse({ code_parts: ['coral', 'moon', '48'] }).parts).toEqual(['coralmoon47']);
    expect(parse({ code_parts: null }).parts).toEqual(['coralmoon47']);
    expect(parse({ code_parts: [] }).parts).toEqual(['coralmoon47']);
  });

  it('has no code and no parts for a person without one', () => {
    const state = parse({ has_code: false, status: 'none', code: null, code_parts: [], devices: [], devices_used: 0 });

    expect(state).toMatchObject({ hasCode: false, status: 'none', code: null, parts: [], devicesUsed: 0 });
  });

  it('keeps a status it knows and makes sense of one it does not', () => {
    expect(parse({ status: 'pending_sync' }).status).toBe('pending_sync');
    expect(parse({ status: 'failed' }).status).toBe('failed');
    expect(parse({ status: 'from_the_future' }).status).toBe('active');
    expect(parse({ status: 'from_the_future', has_code: false, code: null, code_parts: [] }).status).toBe('none');
  });

  it('reads the pending request, the wait for resets and the approver numbers', () => {
    const state = parse({
      resets: { limit: 3, left: 0, retry_after: 1800 },
      device_request: {
        pending: { id: 9, requested_limit: 3, created_at: '2026-11-23T09:46:00+05:00' },
        can_request: false,
        at_maximum: false,
      },
      is_approver: true,
      pending_requests: 4,
    });

    expect(state.resets).toEqual({ limit: 3, left: 0, retryAfter: 1800 });
    expect(state.request).toEqual({
      pending: { id: 9, requestedLimit: 3, createdAt: '2026-11-23T09:46:00+05:00' },
      canRequest: false,
      atMaximum: false,
    });
    expect(state.isApprover).toBe(true);
    expect(state.pendingRequests).toBe(4);
  });

  it('names a device without a name "Device" and tells one without an address apart', () => {
    const state = parse({
      devices: [
        { mac: null, mac_tail: null, name: null, since: null, signing_out: false },
        { mac: 'AA:BB:CC:DD:EE:01', mac_tail: '…DD:EE:01', name: '  ', since: null, signing_out: true },
      ],
      devices_used: undefined,
    });

    expect(state.devices.map((device) => [device.name, device.mac, device.signingOut])).toEqual([
      ['Device', null, false],
      ['Device', 'AA:BB:CC:DD:EE:01', true],
    ]);
    expect(new Set(state.devices.map((device) => device.key)).size).toBe(2);
    expect(state.devicesUsed).toBe(2);
  });
});

describe('isSignableMac', () => {
  it("accepts the website's format and nothing else", () => {
    expect(isSignableMac('AA:BB:CC:00:11:22')).toBe(true);
    expect(isSignableMac('aa-bb-cc-00-11-22')).toBe(true);
    expect(isSignableMac('AA:BB:CC:00:11')).toBe(false);
    expect(isSignableMac('AA:BB:CC:00:11:2G')).toBe(false);
    expect(isSignableMac('../../etc')).toBe(false);
    expect(isSignableMac('')).toBe(false);
    expect(isSignableMac(null)).toBe(false);
  });
});

describe('the calls', () => {
  afterEach(() => jest.restoreAllMocks());

  it('reads GET /wifi and hands over the mapped state with the meta', async () => {
    const get = jest.spyOn(api, 'get').mockResolvedValue({ data: answer(), meta: {} });

    const result = await fetchWifi();

    expect(get).toHaveBeenCalledWith('/wifi', { signal: undefined });
    expect(result.data.code).toBe('coralmoon47');
  });

  it('throws a plain error with none of the answer in it when the answer is not what the server promised', async () => {
    jest.spyOn(api, 'get').mockResolvedValue({ data: { code: 'secretcode99', status: 7 }, meta: {} });

    const failure = await fetchWifi().catch((error: Error) => error);

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).not.toContain('secretcode99');
  });

  it('posts the reset, the sign-out and the request to the routes of the plan', async () => {
    const post = jest
      .spyOn(api, 'post')
      .mockResolvedValue({ data: { id: 3, requested_limit: 3, status: 'pending', created_at: null }, meta: {} });

    await resetCode();
    await signOutDevice('AA:BB:CC:00:11:22');
    const made = await requestDevice('I use a tablet at work');

    expect(post.mock.calls.map((call) => call.slice(0, 2))).toEqual([
      ['/wifi/reset'],
      ['/wifi/devices/AA:BB:CC:00:11:22/sign-out'],
      ['/wifi/device-requests', { reason: 'I use a tablet at work' }],
    ]);
    expect(made).toEqual({ id: 3, requested_limit: 3, status: 'pending', created_at: null });
  });

  it('refuses to send a sign-out for an address the server would not route', async () => {
    const post = jest.spyOn(api, 'post');

    await expect(signOutDevice('not-a-mac')).rejects.toThrow('cannot be signed out');
    expect(post).not.toHaveBeenCalled();
  });

  it('answers null, not a failure, when the request was made but the answer has a new shape', async () => {
    jest.spyOn(api, 'post').mockResolvedValue({ data: { surprise: true }, meta: {} });

    await expect(requestDevice('I use a tablet at work')).resolves.toBeNull();
  });
});

describe('the request form', () => {
  it('wants 5 to 500 characters once trimmed', () => {
    expect(requestFormSchema.safeParse({ reason: '  four ' }).success).toBe(false);
    expect(requestFormSchema.safeParse({ reason: ' abcde ' }).success).toBe(true);
    const short = requestFormSchema.safeParse({ reason: 'abcd' });
    expect(short.success ? '' : short.error.issues[0].message).toBe(MESSAGE_REASON_SHORT);
    expect(requestFormSchema.safeParse({ reason: 'x'.repeat(500) }).success).toBe(true);
    expect(requestFormSchema.safeParse({ reason: 'x'.repeat(501) }).success).toBe(false);
    expect(requestFormSchema.parse({ reason: '  tablet for work  ' }).reason).toBe('tablet for work');
  });
});
