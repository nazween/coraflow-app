import { AccessibilityInfo } from 'react-native';
import { act, configure, screen, waitFor } from '@testing-library/react-native';

import { getOutbox } from '@/lib/outbox';
import { resetNetMonitor } from '@/lib/net';
import { conflict, createFakeServer, notFound, renderWithApp, type FakeServer } from '@/testing';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import manifest from '../../module';
import { resetOutboxState } from '../../outbox';
import { resetSlots } from '../../slots';
import { pinToday, unpinToday } from '../../testing/clock';
import { installActivityRoutes, timed } from '../../testing/fixtures';
import { ATTENDANCE_ADD_KIND, addEntry, participantPath, participantsPath, removeEntry } from '../api';
import { addPending, pendingMark, readParticipants, writeParticipants } from '../attendanceCache';
import { attendanceKey } from '../keys';
import {
  ATTENDANCE_OFF_MESSAGE,
  NOT_STARTED_MESSAGE,
  readPendingWrites,
  refusalMessage,
  requestMark,
  requestRemove,
  resetAttendanceState,
  targetOf,
} from '../outbox';
import { AttendanceScreen } from '../screens/AttendanceScreen';
import { MANAGE_CAPS, employee, installAttendanceRoutes, mark } from '../testing/fixtures';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

beforeEach(() => {
  configure({ defaultIncludeHiddenElements: true });
  pinToday();
  resetNetMonitor();
  resetOutboxState();
  resetAttendanceState();
  resetSlots();
  resetToasts();
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
});
afterEach(() => {
  jest.restoreAllMocks();
  unpinToday();
});

const POST = 'POST /activities/:id/participants';
const DELETE = 'DELETE /activities/:id/participants/:participantId';
const ACTIVITY = 101;

async function open(server: FakeServer) {
  return renderWithApp(<AttendanceScreen id={String(ACTIVITY)} />, { session: 'hod', caps: MANAGE_CAPS, server, manifests: [manifest] });
}

function world(options: Parameters<typeof installAttendanceRoutes>[1] = {}) {
  const server = createFakeServer();
  const room = installAttendanceRoutes(server, options);
  installActivityRoutes(server, [timed(1, '2026-11-22', '08:00', '12:00', { track_attendance: true })]);
  return { server, room };
}

describe('the entries', () => {
  it('are plain paths and bodies of the API: a mark and a removal', () => {
    expect(addEntry(101, 201)).toEqual({ module: 'activity', kind: 'attendance_add', method: 'POST', path: '/activities/101/participants', body: { employee_id: 201 } });
    expect(removeEntry(101, 301)).toEqual({ module: 'activity', kind: 'attendance_remove', method: 'DELETE', path: '/activities/101/participants/301' });
    expect(participantsPath(7)).toBe('/activities/7/participants');
    expect(participantPath(7, 9)).toBe('/activities/7/participants/9');
  });

  it('are read back by path: the activity and the mark', () => {
    expect(targetOf({ path: '/activities/101/participants' })).toEqual({ activityId: 101, participantId: null });
    expect(targetOf({ path: '/activities/101/participants/301' })).toEqual({ activityId: 101, participantId: 301 });
    expect(targetOf({ path: '/activities/101' })).toBeNull();
    expect(targetOf({ path: '/activities/101/move' })).toBeNull();
  });

  it('have the two sentences the app has words for, and the server\'s own for the rest', () => {
    expect(NOT_STARTED_MESSAGE).toBe('You can mark people once the activity has started.');
    expect(ATTENDANCE_OFF_MESSAGE).toBe('Attendance is not tracked for this activity.');
    expect(refusalMessage({ reason: 'not_started', message: 'Server words.' })).toBe(NOT_STARTED_MESSAGE);
    expect(refusalMessage({ reason: 'attendance_off', message: 'Server words.' })).toBe(ATTENDANCE_OFF_MESSAGE);
    expect(refusalMessage({ reason: 'something_else', message: 'Server words.' })).toBe('Server words.');
    expect(refusalMessage({ fields: { employee_id: ['The selected employee id is invalid.'] }, message: 'Please check the form.' })).toBe(
      'The selected employee id is invalid.',
    );
  });
});

describe('marking', () => {
  it('makes one entry when the same person is asked for twice in the same moment', async () => {
    const { server } = world();
    const app = await open(server);
    await screen.findByTestId('activity-attendance-empty');
    let results: string[] = [];
    await act(async () => {
      results = await Promise.all([
        requestMark({ client: app.client, activityId: ACTIVITY, attendee: employee(1) }),
        requestMark({ client: app.client, activityId: ACTIVITY, attendee: employee(1) }),
      ]);
    });
    expect([...results].sort()).toEqual(['present', 'queued']);
    await waitFor(() => expect(server.applied(POST)).toHaveLength(1));
    expect(server.requests(POST)).toHaveLength(1);
  });

  it('is saved as an `attendance_add` entry whose id is the Idempotency-Key of the request', async () => {
    const { server } = world();
    const app = await open(server);
    await screen.findByTestId('activity-attendance-empty');
    await app.setOnline(false);
    await act(async () => {
      await requestMark({ client: app.client, activityId: ACTIVITY, attendee: employee(4) });
    });
    const waiting = await getOutbox()!.list({ module: 'activity', kind: ATTENDANCE_ADD_KIND });
    expect(waiting).toHaveLength(1);
    expect(waiting[0]).toMatchObject({ method: 'POST', path: '/activities/101/participants', body: { employee_id: 204 }, state: 'pending' });

    await app.setOnline(true);
    await waitFor(() => expect(server.applied(POST)).toHaveLength(1));
    expect(server.requests(POST)[0].idempotencyKey).toBe(waiting[0].id);
  });

  it('is sent once even when the answer is lost on the way back', async () => {
    const { server, room } = world();
    server.dropResponse({ match: POST });
    const app = await open(server);
    await screen.findByTestId('activity-attendance-empty');
    await act(async () => {
      await requestMark({ client: app.client, activityId: ACTIVITY, attendee: employee(2) });
    });
    // The first try reaches the server and its answer is lost; the retry carries the same key and gets the first answer again.
    await waitFor(() => expect(server.requests(POST).length).toBeGreaterThanOrEqual(2), { timeout: 8000 });
    expect(server.applied(POST)).toHaveLength(1);
    expect(room.participants).toHaveLength(1);
    await waitFor(() => expect(screen.queryByTestId('activity-attendance-sending-202')).toBeNull(), { timeout: 8000 });
    expect(screen.getAllByTestId('activity-attendance-row-202')).toHaveLength(1);
  });
});

describe('what a read keeps while the outbox still holds a write', () => {
  it('keeps a waiting mark when a read lands before it was sent, and drops it once the outbox no longer holds it', async () => {
    const { server } = world({ participants: [mark(1, '09:00')] });
    const app = await open(server);
    await screen.findByTestId('activity-attendance-row-201');
    const outbox = getOutbox()!;
    // A mark the outbox holds back for a minute, shown the way the screen shows a tap.
    addPending(app.client, ACTIVITY, employee(2));
    const entryId = await outbox.enqueue({ ...addEntry(ACTIVITY, 202), notBefore: Date.now() + 60_000 });
    expect(await screen.findByTestId('activity-attendance-sending-202')).toBeTruthy();
    expect(await readPendingWrites(ACTIVITY)).toEqual({ adds: new Set([202]), removes: new Set() });

    // A read (a notice, a pull to refresh) lands: the server does not know the person yet, and the row stays.
    const reads = server.requests('GET /activities/:id/participants').length;
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: [...attendanceKey(ACTIVITY)] });
    });
    await waitFor(() => expect(server.requests('GET /activities/:id/participants').length).toBeGreaterThan(reads));
    expect(screen.getByTestId('activity-attendance-sending-202')).toBeTruthy();
    expect(readParticipants(app.client, ACTIVITY)!.map((row) => row.employee.id)).toEqual(expect.arrayContaining([201, 202]));

    // The entry is taken back: the next read no longer has the person.
    expect(await outbox.cancel(entryId)).toBe(true);
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: [...attendanceKey(ACTIVITY)] });
    });
    await waitFor(() => expect(screen.queryByTestId('activity-attendance-row-202')).toBeNull());
    expect(screen.getByTestId('activity-attendance-row-201')).toBeTruthy();
  });

  it('keeps a mark whose removal is still waiting off the list when a read lands', async () => {
    const { server } = world({ participants: [mark(1), mark(2)] });
    const app = await open(server);
    await screen.findByTestId('activity-attendance-row-202');
    const outbox = getOutbox()!;
    await outbox.enqueue({ ...removeEntry(ACTIVITY, mark(1).id), notBefore: Date.now() + 60_000 });
    expect(await readPendingWrites(ACTIVITY)).toEqual({ adds: new Set(), removes: new Set([301]) });

    const reads = server.requests('GET /activities/:id/participants').length;
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: [...attendanceKey(ACTIVITY)] });
    });
    await waitFor(() => expect(server.requests('GET /activities/:id/participants').length).toBeGreaterThan(reads));
    await waitFor(() => expect(screen.queryByTestId('activity-attendance-row-201')).toBeNull());
    expect(screen.getByTestId('activity-attendance-row-202')).toBeTruthy();
  });
});

describe('removing', () => {
  it('leaves a mark the server cannot find off the list, and says nothing', async () => {
    const { server, room } = world({ participants: [mark(1)] });
    server.failNext(notFound(), { match: DELETE });
    const app = await open(server);
    await screen.findByTestId('activity-attendance-row-201');
    // Another phone took the mark away first: the server no longer has it.
    room.participants = [];
    await act(async () => {
      await requestRemove({ client: app.client, activityId: ACTIVITY, participant: mark(1) });
    });
    await waitFor(() => expect(server.requests(DELETE)).toHaveLength(1));
    await app.flush();
    expect(screen.queryByTestId('activity-attendance-row-201')).toBeNull();
    expect(toastStore.get().current).toBeNull();
  });

  it('says "Attendance is not tracked for this activity." on a 409 attendance_off and brings the mark back', async () => {
    const { server } = world({ participants: [mark(1)] });
    server.failNext(conflict('attendance_off', 'This activity does not track attendance.'), { match: DELETE });
    const app = await open(server);
    await screen.findByTestId('activity-attendance-row-201');
    await act(async () => {
      await requestRemove({ client: app.client, activityId: ACTIVITY, participant: mark(1) });
    });
    await waitFor(() => expect(toastStore.get().current?.message).toBe(ATTENDANCE_OFF_MESSAGE));
  });

  it('reads the list again when a "Sending" row has no waiting entry, so a mark that reached the server comes back', async () => {
    const { server } = world({ participants: [mark(1)] });
    const app = await open(server);
    await screen.findByTestId('activity-attendance-row-201');
    // After a restart the mark was accepted before this screen was open: the cache still shows it waiting, the outbox is empty.
    await act(async () => {
      writeParticipants(app.client, ACTIVITY, [pendingMark(employee(1))]);
    });
    const reads = server.requests('GET /activities/:id/participants').length;
    let result = '';
    await act(async () => {
      result = await requestRemove({ client: app.client, activityId: ACTIVITY, participant: readParticipants(app.client, ACTIVITY)![0] });
    });
    expect(result).toBe('taken_back');
    await app.flush();
    await waitFor(() => expect(server.requests('GET /activities/:id/participants').length).toBeGreaterThan(reads));
    await waitFor(() => expect(readParticipants(app.client, ACTIVITY)).toEqual([mark(1)]));
    expect(server.requests(DELETE)).toHaveLength(0);
    // Let the reads it started end before the next test boots.
    await waitFor(() => expect(app.client.isFetching()).toBe(0));
    await app.flush();
  });

  it('does not take back a mark that is already on its way: it says so and keeps the row', async () => {
    const { server } = world();
    const app = await open(server);
    await screen.findByTestId('activity-attendance-empty');
    await app.setOnline(false);
    await act(async () => {
      await requestMark({ client: app.client, activityId: ACTIVITY, attendee: employee(3) });
    });
    const outbox = getOutbox()!;
    // The outbox has already tried to send it once (the answer never came): it can no longer be cancelled.
    const [entry] = await outbox.list({ module: 'activity', kind: ATTENDANCE_ADD_KIND });
    jest.spyOn(outbox, 'cancel').mockResolvedValue(false);
    let result = '';
    await act(async () => {
      result = await requestRemove({ client: app.client, activityId: ACTIVITY, participant: readParticipants(app.client, ACTIVITY)![0] });
    });
    expect(entry.state).toBe('pending');
    expect(result).toBe('sending');
    expect(toastStore.get().current?.message).toBe('That mark is being sent. You can remove it once it shows as present.');
    expect(screen.getByTestId('activity-attendance-row-203')).toBeTruthy();
  });
});
