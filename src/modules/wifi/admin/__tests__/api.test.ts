import { api } from '@/lib/api';

import {
  decisionEntry,
  decisionOfKind,
  fetchRequests,
  fetchUserCode,
  isRoutableStaffId,
  requestIdOfPath,
  resetCodeById,
  resetUserCode,
  searchCodes,
  setMacLock,
  toCodeRow,
  toRequest,
  toUserCode,
} from '../api';
import { codeRowSchema, requestRowSchema, userStateSchema } from '../schemas';
import { ALI, SECRET_CODE, codeRow, request } from '../testing/portal';

afterEach(() => jest.restoreAllMocks());

describe('the requests', () => {
  it('turns a row of the server into a request with the person, both limits, the reason and the dates', () => {
    const row = toRequest(requestRowSchema.parse(request(11, ALI)));

    expect(row).toMatchObject({
      id: 11,
      person: { id: 101, staffId: 'TEST0101', name: 'Ali Testson', avatarUrl: null, department: 'Housekeeping' },
      currentLimit: 1,
      requestedLimit: 2,
      reason: 'I use a tablet for the room checklist as well as my phone.',
      status: 'pending',
      reviewedAt: null,
    });
    expect(row.createdAt).not.toBeNull();
  });

  it('reads a person without a department or a picture', () => {
    const row = toRequest(requestRowSchema.parse(request(11, { ...ALI, department: null, avatar_url: '  ' })));

    expect(row.person.department).toBeNull();
    expect(row.person.avatarUrl).toBeNull();
  });

  it('asks for the pending ones, with the cursor of the page after the one it has', async () => {
    const get = jest.spyOn(api, 'get').mockResolvedValue({ data: [request(11, ALI)], meta: { next_cursor: '11', has_more: true } });

    const result = await fetchRequests('20');

    expect(get).toHaveBeenCalledWith('/wifi/device-requests', { query: { status: 'pending', cursor: '20' }, signal: undefined });
    expect(result.data.map((item) => item.id)).toEqual([11]);
    expect(result.meta).toEqual({ next_cursor: '11', has_more: true });
  });

  it('fails the whole list, with none of the row in the message, when one row is not what the server promised', async () => {
    jest.spyOn(api, 'get').mockResolvedValue({
      data: [request(11, ALI), { id: 12, reason: 'a private reason nobody should see in a log' }],
      meta: {},
    });

    const failure = await fetchRequests(undefined).catch((error: Error) => error);

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe('The requests answer was not understood.');
    expect((failure as Error).message).not.toContain('private');
  });

  it('fails when the answer is not a list at all', async () => {
    jest.spyOn(api, 'get').mockResolvedValue({ data: { surprise: true }, meta: {} });

    await expect(fetchRequests(undefined)).rejects.toThrow('not understood');
  });
});

describe('the outbox entries of a decision', () => {
  it('are POSTs to the approve and reject routes of the request, in the wifi module, with kinds the manifest declares', () => {
    expect(decisionEntry('approve', 12)).toEqual({ module: 'wifi', kind: 'request_approve', method: 'POST', path: '/wifi/device-requests/12/approve' });
    expect(decisionEntry('reject', 12)).toEqual({ module: 'wifi', kind: 'request_reject', method: 'POST', path: '/wifi/device-requests/12/reject' });
  });

  it('give the request back from the path of an entry, and the way from its kind', () => {
    expect(requestIdOfPath('/wifi/device-requests/12/approve')).toBe(12);
    expect(requestIdOfPath('/wifi/device-requests/7/reject')).toBe(7);
    expect(requestIdOfPath('/wifi/device-requests/7')).toBeNull();
    expect(requestIdOfPath('/wifi/device-requests/x/approve')).toBeNull();
    expect(requestIdOfPath('/gate-passes/7/approve')).toBeNull();
    expect(decisionOfKind('request_approve')).toBe('approve');
    expect(decisionOfKind('request_reject')).toBe('reject');
    expect(decisionOfKind('reorder')).toBeNull();
  });
});

describe('the staff WiFi codes list', () => {
  it('is read without the plain code of any row: the code is not in the mapped row, not even as a stray key', () => {
    const wire = codeRow(201, ALI);
    expect(wire.code).toBe(SECRET_CODE);

    const row = toCodeRow(codeRowSchema.parse(wire));

    expect(JSON.stringify(row)).not.toContain(SECRET_CODE);
    expect(Object.keys(row).sort()).toEqual(['deviceLimit', 'devicesOnline', 'id', 'lastRotatedAt', 'macLock', 'person', 'status']);
    expect(row).toMatchObject({ id: 201, deviceLimit: 2, macLock: false, devicesOnline: 1, status: 'active' });
  });

  it('keeps nothing of the code in what the call hands over', async () => {
    jest.spyOn(api, 'get').mockResolvedValue({ data: [codeRow(201, ALI), codeRow(202, ALI, { code: 'lagoonbreeze88' })], meta: {} });

    const result = await searchCodes(' ali ');

    expect(JSON.stringify(result)).not.toContain(SECRET_CODE);
    expect(JSON.stringify(result)).not.toContain('lagoonbreeze88');
    expect(api.get).toHaveBeenCalledWith('/wifi/admin/codes', { query: { q: 'ali' }, signal: undefined });
  });

  it('sends no q for an empty search, and throws a plain error with no code in it for a bad row', async () => {
    const get = jest.spyOn(api, 'get').mockResolvedValue({ data: [{ id: 1, code: 'secretcode99' }], meta: {} });

    const failure = await searchCodes('  ').catch((error: Error) => error);

    expect(get).toHaveBeenCalledWith('/wifi/admin/codes', { query: { q: undefined }, signal: undefined });
    expect((failure as Error).message).toBe('The codes answer was not understood.');
    expect((failure as Error).message).not.toContain('secretcode99');
  });

  it('knows a status it does not know as active, so the row still reads', () => {
    expect(toCodeRow(codeRowSchema.parse({ ...codeRow(201, ALI), status: 'from_the_future' })).status).toBe('active');
    expect(toCodeRow(codeRowSchema.parse({ ...codeRow(201, ALI), status: 'failed' })).status).toBe('failed');
  });
});

describe("one person's code", () => {
  it('reads a person with a code', () => {
    const state = toUserCode(
      userStateSchema.parse({
        id: 201,
        exists: true,
        code: SECRET_CODE,
        device_limit: 2,
        devices_online: 1,
        mac_lock: true,
        status: 'active',
        error: null,
        last_rotated_at: '2026-11-20T08:00:00+05:00',
      }),
    );

    expect(state).toEqual({
      id: 201,
      exists: true,
      code: SECRET_CODE,
      deviceLimit: 2,
      devicesOnline: 1,
      macLock: true,
      status: 'active',
      error: null,
      lastRotatedAt: '2026-11-20T08:00:00+05:00',
    });
  });

  it('reads a person without a code row: nothing exists, whatever else the answer holds', () => {
    const state = toUserCode(
      userStateSchema.parse({ id: null, exists: false, code: null, device_limit: null, devices_online: 0, mac_lock: false, status: null, error: null, last_rotated_at: null }),
    );

    expect(state).toMatchObject({ id: null, exists: false, code: null, deviceLimit: null, devicesOnline: 0, macLock: false, status: 'none' });
  });

  it('keeps the gateway error of a failed change and a status it does not know reads from the code', () => {
    const failed = toUserCode(userStateSchema.parse({ id: 1, exists: true, code: 'a1', status: 'failed', error: 'The gateway did not answer.' }));
    const odd = toUserCode(userStateSchema.parse({ id: 1, exists: true, code: null, status: 'from_the_future' }));

    expect(failed).toMatchObject({ status: 'failed', error: 'The gateway did not answer.' });
    expect(odd.status).toBe('none');
  });

  it('asks the route of the plan, and throws a plain error with no code in it', async () => {
    const get = jest.spyOn(api, 'get').mockResolvedValue({ data: { code: 'secretcode99', exists: 'yes' }, meta: {} });

    const failure = await fetchUserCode('TEST0101').catch((error: Error) => error);

    expect(get).toHaveBeenCalledWith('/wifi/admin/users/TEST0101', { signal: undefined });
    expect((failure as Error).message).toBe('The WiFi answer was not understood.');
    expect((failure as Error).message).not.toContain('secretcode99');
  });

  it('refuses a staff ID the server has no route for, without asking it', async () => {
    const get = jest.spyOn(api, 'get');

    await expect(fetchUserCode('../etc')).rejects.toThrow('no WiFi page');
    await expect(fetchUserCode('')).rejects.toThrow('no WiFi page');
    expect(get).not.toHaveBeenCalled();
    expect(isRoutableStaffId('TEST0101')).toBe(true);
    expect(isRoutableStaffId('a_b-9')).toBe(true);
    expect(isRoutableStaffId('a b')).toBe(false);
    expect(isRoutableStaffId('x'.repeat(51))).toBe(false);
    expect(isRoutableStaffId(null)).toBe(false);
  });
});

describe('the writes', () => {
  it('post to the routes of the plan: the person reset, the code row reset and the MAC lock', async () => {
    const post = jest.spyOn(api, 'post').mockResolvedValue({ data: { id: 201, status: 'pending_sync', mac_lock: true }, meta: {} });

    await resetUserCode('TEST0101');
    await resetCodeById(201);
    const locked = await setMacLock(201, true);

    expect(post.mock.calls.map((call) => call.slice(0, 2))).toEqual([
      ['/wifi/admin/users/TEST0101/reset'],
      ['/wifi/admin/codes/201/reset'],
      ['/wifi/admin/codes/201/mac-lock', { enabled: true }],
    ]);
    expect(locked).toBe(true);
  });

  it('answers the lock the server set, and the one asked for when the answer has a new shape', async () => {
    jest.spyOn(api, 'post').mockResolvedValueOnce({ data: { mac_lock: false }, meta: {} }).mockResolvedValueOnce({ data: null, meta: {} });

    await expect(setMacLock(201, true)).resolves.toBe(false);
    await expect(setMacLock(201, true)).resolves.toBe(true);
  });

  it('treats the replayed answer of the user reset (data null) as a success', async () => {
    jest.spyOn(api, 'post').mockResolvedValue({ data: null, meta: { replayed: true, refetch: true } });

    await expect(resetUserCode('TEST0101')).resolves.toBeUndefined();
  });
});
