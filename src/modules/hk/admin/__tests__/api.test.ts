/**
 * The calls of the housekeeping admin side against a mocked API client (acceptance 7, "mappers and schemas"): the path, the method, the
 * query and the Idempotency-Key of every call, and that each answer is read through its schema before a screen sees it.
 */
import { api } from '@/lib/api';

import { ADMIN_BASE, fetchAttendants, fetchDashboard, fetchEditor, fetchGateway, fetchLogStatus, fetchReport, fetchRoomsBoard, resetVisit, saveLogReminders, saveReminders, updateVisit } from '../api';
import { attendantsJson, dashboardJson, editorJson, gatewayJson, housekeepingReportJson, logStatusJson, minibarReportJson, roomsBoardJson } from '../testing/fixtures';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return { ...actual, api: { get: jest.fn(), post: jest.fn(), put: jest.fn() } };
});

const mocked = api as unknown as Record<'get' | 'post' | 'put', jest.Mock>;
const KEY = 'key-of-this-write';
const signal = new AbortController().signal;

beforeEach(() => {
  for (const verb of Object.values(mocked)) verb.mockReset();
});

describe('the reads', () => {
  it('read the dashboard of one day, and ask for no day when the screen wants the service day', async () => {
    mocked.get.mockResolvedValue({ data: dashboardJson(), meta: {} });

    const today = await fetchDashboard(null, signal);
    expect(mocked.get).toHaveBeenLastCalledWith(`${ADMIN_BASE}/dashboard`, { signal });
    expect(today.data.visits).toHaveLength(6);

    await fetchDashboard('2026-11-20', signal);
    expect(mocked.get).toHaveBeenLastCalledWith(`${ADMIN_BASE}/dashboard`, { query: { date: '2026-11-20' }, signal });
  });

  it('read the rooms board, the team and the gateway state from their own paths', async () => {
    mocked.get.mockResolvedValueOnce({ data: roomsBoardJson(), meta: {} }).mockResolvedValueOnce({ data: attendantsJson(), meta: {} }).mockResolvedValueOnce({ data: gatewayJson(), meta: {} });

    expect((await fetchRoomsBoard(signal)).data.rooms).toHaveLength(4);
    expect(mocked.get).toHaveBeenLastCalledWith(`${ADMIN_BASE}/rooms`, { signal });
    expect((await fetchAttendants(signal)).data.attendants).toHaveLength(5);
    expect(mocked.get).toHaveBeenLastCalledWith(`${ADMIN_BASE}/attendants`, { signal });
    expect((await fetchGateway(signal)).data?.label).toBe('WhatsApp gateway: connected');
    expect(mocked.get).toHaveBeenLastCalledWith(`${ADMIN_BASE}/reminders/gateway`, { signal });
  });

  it('read one visit editor by its number', async () => {
    mocked.get.mockResolvedValue({ data: editorJson(), meta: {} });
    const editor = await fetchEditor(501, signal);
    expect(mocked.get).toHaveBeenCalledWith(`${ADMIN_BASE}/visits/501`, { signal });
    expect(editor.data.form.in_at).toBe('09:05');
    expect(editor.data.visit?.logged_by?.name).toBe('Test Attendant One');
  });

  it('read Log status with the date and the service, or neither for the service day', async () => {
    mocked.get.mockResolvedValue({ data: logStatusJson(), meta: {} });
    await fetchLogStatus('2026-11-24', 'evening', signal);
    expect(mocked.get).toHaveBeenLastCalledWith(`${ADMIN_BASE}/log-status`, { query: { date: '2026-11-24', slot: 'evening' }, signal });
    await fetchLogStatus(null, null, signal);
    expect(mocked.get).toHaveBeenLastCalledWith(`${ADMIN_BASE}/log-status`, { signal });
  });

  it('read the two reports, with the range and the room only when they are given', async () => {
    mocked.get.mockResolvedValueOnce({ data: housekeepingReportJson(), meta: {} }).mockResolvedValueOnce({ data: minibarReportJson(), meta: {} });

    const housekeeping = await fetchReport('housekeeping', { from: null, to: null, room: null }, signal);
    expect(mocked.get).toHaveBeenLastCalledWith(`${ADMIN_BASE}/reports`, { signal });
    expect(housekeeping.data.report?.kind).toBe('housekeeping');

    const minibar = await fetchReport('minibar', { from: '2026-11-01', to: '2026-11-24', room: '101' }, signal);
    expect(mocked.get).toHaveBeenLastCalledWith(`${ADMIN_BASE}/minibar/reports`, { query: { from: '2026-11-01', to: '2026-11-24', room: '101' }, signal });
    expect(minibar.data.report?.kind).toBe('minibar');
  });
});

describe('the writes', () => {
  it('put only the changed fields of a visit, and answers what the server stored', async () => {
    const stored = editorJson();
    // The portal answers the visit as stored, and its form (inside the visit) follows.
    const form = { ...(stored.form as object), pax: 3 };
    mocked.put.mockResolvedValue({ data: { visit: { ...(stored.visit as object), pax: 3, form } }, meta: {} });
    const answer = await updateVisit(501, { pax: 3 });
    expect(mocked.put).toHaveBeenCalledWith(`${ADMIN_BASE}/visits/501`, { pax: 3 });
    expect(answer.data.visit?.pax).toBe(3);
    // The editor starts again from the stored form, not from what was typed.
    expect(answer.data.form).toMatchObject({ pax: 3, in_at: '09:05', comment: 'Extra towels by the pool.' });
  });

  it('reset a service with the reason and this try own key', async () => {
    mocked.post.mockResolvedValue({ data: { reset: true, date: '2026-11-24' }, meta: {} });
    const answer = await resetVisit(502, 'Logged on the wrong room', KEY);
    expect(mocked.post).toHaveBeenCalledWith(`${ADMIN_BASE}/visits/502/reset`, { reason: 'Logged on the wrong room' }, { idempotencyKey: KEY });
    expect(answer.data).toEqual({ reset: true, date: '2026-11-24' });
  });

  it('save each reminder card with its own names, and the whole list of recipients', async () => {
    mocked.put.mockResolvedValueOnce({ data: { message: 'Rollover reminder settings saved.' }, meta: {} }).mockResolvedValueOnce({ data: { message: 'Log reminder settings saved.' }, meta: {} });

    expect((await saveReminders({ enabled: true, user_ids: [11, 12] })).data.message).toBe('Rollover reminder settings saved.');
    expect(mocked.put).toHaveBeenLastCalledWith(`${ADMIN_BASE}/reminders`, { enabled: true, user_ids: [11, 12] });

    expect((await saveLogReminders({ log_enabled: false, log_user_ids: [] })).data.message).toBe('Log reminder settings saved.');
    expect(mocked.put).toHaveBeenLastCalledWith(`${ADMIN_BASE}/log-reminders`, { log_enabled: false, log_user_ids: [] });
  });
});
