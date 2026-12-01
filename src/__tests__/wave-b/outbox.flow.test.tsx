/**
 * B-APP-30, acceptance 6: the outbox flows of Wave B through the real screens, the real outbox (on an in-memory database), the real
 * API client and the fake portal of `fakeWaveB.ts`. Only the network and the phone's connection are fake.
 *
 *  - approve an exit pass, Undo within 5 s: the server hears nothing; approve and wait: one request with an Idempotency-Key; a lost
 *    response followed by the retry is applied once;
 *  - join a trip offline, come online: one request; a 409 `full` rolls the optimistic join back;
 *  - an attendance mark made twice offline is sent once.
 */
import { AccessibilityInfo } from 'react-native';
import { configure, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import type { ModuleManifest } from '@/lib/modules';
import { resetNetMonitor } from '@/lib/net';
import activity from '@/modules/activity/module';
import { resetAttendanceState } from '@/modules/activity/extras/outbox';
import buggy from '@/modules/buggy/module';
import calendar from '@/modules/calendar/module';
import event from '@/modules/event/module';
import exitPass from '@/modules/exit_pass/module';
import { resetDecisions } from '@/modules/exit_pass/flow/decisions';
import { resetFlowOutboxState } from '@/modules/exit_pass/flow/outbox';
import gatePass from '@/modules/gate_pass/module';
import task from '@/modules/task/module';
import trip from '@/modules/trip/module';
import { resetOutboxState as resetTripOutboxState } from '@/modules/trip/outbox';
import { renderApp, type RoutedHarness } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import { SEED, createWaveBServer, iso, makeTrip, personaMe, type Persona, type WaveB } from './fakeWaveB';

configure({ asyncUtilTimeout: 8000 });

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

const MANIFESTS: ModuleManifest[] = [exitPass, gatePass, trip, event, activity, task, buggy, calendar];

const APPROVE = 'POST /exit-passes/:id/approve';
const JOIN = 'POST /trips/:id/join';
const MARK = 'POST /activities/:id/participants';

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  resetDecisions();
  resetFlowOutboxState();
  resetTripOutboxState();
  resetAttendanceState();
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The app, signed in as `who`, on a screen of Wave B opened the way a tile or a link does (a push on the stack). */
async function open(who: Persona, href: string, prepare?: (wave: WaveB) => void) {
  const { server, wave } = createWaveBServer();
  prepare?.(wave);
  const app: RoutedHarness = await renderApp({ server, session: personaMe(who), manifests: MANIFESTS });
  await screen.findByTestId('tabs-layout');
  router.push(href as never);
  await waitFor(() => expect(app.pathname()).toBe(href.split('?')[0]));
  return { app, server, wave };
}

/** Lets the outbox and the network settle, so that "nothing more was sent" is a fair thing to check. */
async function settle(app: RoutedHarness) {
  for (let i = 0; i < 4; i += 1) await app.flush();
  await sleep(60);
  await app.flush();
}

const approveButton = () => screen.findByRole('button', { name: 'Approve exit pass' });

// ---------------------------------------------------------------------------------------------------------
// Exit pass: approve, Undo, the lost answer
// ---------------------------------------------------------------------------------------------------------

describe('exit pass: approve', () => {
  it('Undo within 5 seconds: the server never hears of the approval', async () => {
    const { app, server, wave } = await open('hod', `/m/exit_pass/${SEED.pass.waitingHod}`);
    await fireEvent.press(await approveButton());
    // The toast offers Undo for five seconds; the entry waits locally.
    await fireEvent.press(await screen.findByRole('button', { name: 'Undo' }));

    // Past the 5 s window nothing was sent, and the outbox holds nothing.
    await sleep(6000);
    await settle(app);
    expect(server.requests(APPROVE)).toHaveLength(0);
    expect(await app.outbox().pendingCount()).toBe(0);
    expect(wave.exitPass.passes.find((pass) => pass.id === SEED.pass.waitingHod)?.stage).toBe('hod_pending');
  }, 40000);

  it('approve and wait: one request, carrying an Idempotency-Key and the person\'s own token', async () => {
    const { app, server, wave } = await open('hod', `/m/exit_pass/${SEED.pass.waitingHod}`);
    await fireEvent.press(await approveButton());
    await screen.findByRole('button', { name: 'Undo' });
    // While the Undo is on offer nothing goes out.
    expect(server.requests(APPROVE)).toHaveLength(0);

    await waitFor(() => expect(server.applied(APPROVE)).toHaveLength(1), { timeout: 12000 });
    const sent = server.requests(APPROVE);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ path: `/exit-passes/${SEED.pass.waitingHod}/approve`, method: 'POST', bearer: app.token, status: 200, replayed: false });
    expect(sent[0].idempotencyKey).toEqual(expect.any(String));
    expect(sent[0].idempotencyKey).not.toBe('');

    await waitFor(async () => expect(await app.outbox().pendingCount()).toBe(0));
    await settle(app);
    expect(server.requests(APPROVE)).toHaveLength(1);
    expect(wave.exitPass.passes.find((pass) => pass.id === SEED.pass.waitingHod)?.stage).toBe('hr_pending');
  }, 40000);

  it('a lost response and the retry: the same Idempotency-Key, the server replays the first answer, and the pass is approved once', async () => {
    const { app, server, wave } = await open('hod', `/m/exit_pass/${SEED.pass.waitingHod}`);
    // The server applies the first request and the answer never arrives.
    server.dropResponse({ match: APPROVE });
    await fireEvent.press(await approveButton());

    await waitFor(() => expect(server.requests(APPROVE)).toHaveLength(1), { timeout: 12000 });
    expect(server.requests(APPROVE)[0]).toMatchObject({ applied: true, dropped: true, status: 200 });
    // The app does not know: the entry is waiting for its retry (backoff 2 s).
    expect(await app.outbox().pendingCount()).toBe(1);

    await waitFor(() => expect(server.requests(APPROVE)).toHaveLength(2), { timeout: 12000 });
    const [first, second] = server.requests(APPROVE);
    expect(second.idempotencyKey).toBe(first.idempotencyKey);
    expect(second).toMatchObject({ replayed: true, applied: false, status: 200 });
    // One application on the server: one change of stage, one record, one notification.
    expect(server.applied(APPROVE)).toHaveLength(1);
    expect(wave.exitPass.passes.find((pass) => pass.id === SEED.pass.waitingHod)?.stage).toBe('hr_pending');

    await waitFor(async () => expect(await app.outbox().pendingCount()).toBe(0));
    await settle(app);
    expect(server.requests(APPROVE)).toHaveLength(2);
  }, 60000);

  it('the gate\'s own decision waits for no Undo: it is sent at once', async () => {
    const { app, server } = await open('security', `/m/exit_pass/${SEED.pass.readyAtGate}`);
    const letThrough = await screen.findByTestId('exit-pass-gate-let-through');
    await fireEvent.press(letThrough);
    await waitFor(() => expect(server.applied('POST /exit-passes/:id/security/approve')).toHaveLength(1), { timeout: 3000 });
    expect(server.requests('POST /exit-passes/:id/security/approve')[0].idempotencyKey).toBeTruthy();
    await waitFor(async () => expect(await app.outbox().pendingCount()).toBe(0));
  }, 30000);
});

// ---------------------------------------------------------------------------------------------------------
// Trips: join offline, 409 full
// ---------------------------------------------------------------------------------------------------------

describe('trips: join', () => {
  it('join a trip offline, come online: one request, and the person is on the trip', async () => {
    const { app, server, wave } = await open('employee', `/m/trip/${SEED.trip.open}`);
    const join = await screen.findByRole('button', { name: 'Join this trip' });
    await app.setOnline(false);
    await fireEvent.press(join);

    // Optimistic: the Leave button is there at once; nothing reached the server; the write waits on the phone.
    expect(await screen.findByRole('button', { name: 'Leave this trip' })).toBeTruthy();
    await settle(app);
    expect(server.requests(JOIN)).toHaveLength(0);
    const waiting = await app.outbox().list({ states: ['pending'] });
    expect(waiting).toHaveLength(1);
    expect(waiting[0]).toMatchObject({ module: 'trip', kind: 'join', method: 'POST', path: `/trips/${SEED.trip.open}/join` });

    await app.setOnline(true);
    await waitFor(() => expect(server.applied(JOIN)).toHaveLength(1), { timeout: 10000 });
    await waitFor(async () => expect(await app.outbox().pendingCount()).toBe(0));
    await settle(app);

    const sent = server.requests(JOIN);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ idempotencyKey: waiting[0].id, bearer: app.token, status: 200 });
    expect(wave.trips.trips.find((candidate) => candidate.id === SEED.trip.open)?.staff.map((person: { staff_id: string }) => person.staff_id)).toContain('TEST0004');
    // The screen shows the server's answer: still joined.
    expect(screen.getByRole('button', { name: 'Leave this trip' })).toBeTruthy();
  }, 40000);

  it('a 409 full rolls the optimistic join back and says so', async () => {
    // One seat is left when the screen loads; somebody else takes it before the write reaches the server.
    const { app, server, wave } = await open('employee', '/m/trip/34', (state) => {
      state.trips.trips.push(makeTrip(34, { name: 'Test Last Seat Trip', max_participants: 3, staff: [{ id: 9011, staff_id: 'TEST0011', name: 'Test Colleague One', department: 'Test Kitchen', position: 'Test Cook', avatar_url: null }, { id: 9012, staff_id: 'TEST0012', name: 'Test Colleague Two', department: 'Test Kitchen', position: 'Test Cook', avatar_url: null }] }));
    });
    const join = await screen.findByRole('button', { name: 'Join this trip' });
    await app.setOnline(false);
    await fireEvent.press(join);
    expect(await screen.findByRole('button', { name: 'Leave this trip' })).toBeTruthy();
    const trip34 = wave.trips.trips.find((candidate) => candidate.id === 34);
    trip34?.staff.push({ id: 9013, staff_id: 'TEST0013', name: 'Test Colleague Three', department: 'Test Kitchen', position: 'Test Cook', avatar_url: null });

    await app.setOnline(true);
    await waitFor(() => expect(server.requests(JOIN)).toHaveLength(1), { timeout: 10000 });
    expect(server.requests(JOIN)[0]).toMatchObject({ status: 409, applied: true });
    expect(server.requests(JOIN)[0].response).toMatchObject({ error: { code: 'conflict', reason: 'full' } });

    // Rolled back: no Leave button, no place taken, the server's sentence on screen, and the entry is gone (no retry of a refusal).
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Leave this trip' })).toBeNull());
    expect(await screen.findAllByText('This trip is full.')).not.toHaveLength(0);
    await waitFor(async () => expect(await app.outbox().pendingCount()).toBe(0));
    await settle(app);
    expect(server.requests(JOIN)).toHaveLength(1);
    expect(trip34?.staff.some((person: { staff_id: string }) => person.staff_id === 'TEST0004')).toBe(false);
  }, 40000);
});

// ---------------------------------------------------------------------------------------------------------
// Activities: attendance
// ---------------------------------------------------------------------------------------------------------

describe('activities: attendance', () => {
  it('a mark made twice offline is one entry, and is sent once when the phone is online again', async () => {
    const { app, server, wave } = await open('hod', `/m/activity/${SEED.activity.today}/attendance`, (state) => {
      // Started this morning, so that people can be marked (the server answers 409 not_started before the start).
      const started = state.activities.activities.find((candidate) => candidate.id === SEED.activity.today);
      if (started) Object.assign(started, { start_at: iso(0, '00:00'), end_at: iso(0, '23:59') });
    });

    // The search is read while the phone is still online, so that the offline phone has the list in hand.
    await fireEvent.press(await screen.findByTestId('activity-attendance-mark'));
    const row = await screen.findByTestId('attendee-search-row-501');
    await app.setOnline(false);
    // The same person twice in a row (a double tap): the second press finds the first and does nothing.
    await fireEvent.press(row);
    await fireEvent.press(row);
    await settle(app);

    // Marked at once, with a "Sending" mark under the sheet; the row of the sheet says "present" and is off; the write waits on the phone.
    expect(await screen.findByLabelText('Test Attendee One, present')).toBeDisabled();
    expect(screen.getByTestId('activity-attendance-sending-501', { includeHiddenElements: true })).toBeTruthy();
    expect(server.requests(MARK)).toHaveLength(0);
    const waiting = await app.outbox().list({ states: ['pending'] });
    expect(waiting.filter((entry) => entry.kind === 'attendance_add')).toHaveLength(1);

    await app.setOnline(true);
    await waitFor(() => expect(server.applied(MARK)).toHaveLength(1), { timeout: 10000 });
    await waitFor(async () => expect(await app.outbox().pendingCount()).toBe(0));
    await settle(app);

    expect(server.requests(MARK)).toHaveLength(1);
    expect(server.requests(MARK)[0]).toMatchObject({ idempotencyKey: waiting[0].id, body: { employee_id: 501 }, status: 201 });
    expect(wave.activities.attendance[SEED.activity.today]).toHaveLength(1);
  }, 40000);
});
