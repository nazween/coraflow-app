/**
 * B-APP-30, acceptance 7: the shared gate phone (review focus 4 of the master plan) with the Wave B screens.
 *
 * Signed in as the shared security account (`shared_device: true`):
 *  - the gate screens (the hub, the scan, Today's departures) and the roll call work;
 *  - nothing of Wave B is written to the persisted query cache (a private phone is the control: there it is);
 *  - "End shift" with a gate action still waiting on the phone asks first, says what is lost, and discards it only when told to.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AccessibilityInfo } from 'react-native';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import type { ModuleManifest } from '@/lib/modules';
import { getSession } from '@/lib/auth';
import { resetNetMonitor } from '@/lib/net';
import { PERSIST_KEY, PERSIST_THROTTLE_MS } from '@/lib/query';
import activity from '@/modules/activity/module';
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

import { SEED, createWaveBServer, personaMe, type Persona } from './fakeWaveB';
import { WAVE_B_IDS } from './kit';

configure({ asyncUtilTimeout: 8000 });

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

const MANIFESTS: ModuleManifest[] = [exitPass, gatePass, trip, event, activity, task, buggy, calendar];
const GATE_ACTION = 'POST /exit-passes/:id/security/approve';
const ROLL_CALL = 'POST /trips/:id/roll-call';

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  resetDecisions();
  resetFlowOutboxState();
  resetTripOutboxState();
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function start(who: Persona, options: { shared?: boolean } = {}) {
  const { server, wave } = createWaveBServer();
  const app: RoutedHarness = await renderApp({ server, session: personaMe(who), manifests: MANIFESTS, shared: options.shared });
  await screen.findByTestId('tabs-layout');
  return { app, server, wave };
}

async function go(app: RoutedHarness, href: string) {
  router.push(href as never);
  await waitFor(() => expect(app.pathname()).toBe(href.split('?')[0]));
}

/** The wave B queries the cache holds in memory (a screen read them), by module. */
const waveBInMemory = (app: RoutedHarness) =>
  app.client
    .getQueryCache()
    .getAll()
    .filter((query) => query.state.data !== undefined && (WAVE_B_IDS as readonly string[]).includes(String(query.queryKey[0])));

/** The queries of the persisted blob, or an empty list when there is none. */
async function persistedQueries(): Promise<{ queryKey: unknown[] }[]> {
  const raw = await AsyncStorage.getItem(PERSIST_KEY);
  if (raw === null) return [];
  const blob = JSON.parse(raw) as { clientState?: { queries?: { queryKey: unknown[] }[] } };
  return blob.clientState?.queries ?? [];
}

describe('the gate and the roll call on the shared phone', () => {
  it('the person signed in is the shared security account, on a shared phone', async () => {
    const { app } = await start('security');
    expect(getSession().shared).toBe(true);
    expect(app.me?.shared_device).toBe(true);
    expect(app.me?.user.role).toBe('Security');
  });

  it('the gate hub lists the passes that are ready and Today\'s departures shows the summary', async () => {
    const { app } = await start('security');
    await go(app, '/m/exit_pass/security-check');
    expect(await screen.findByTestId('exit-pass-gate')).toBeTruthy();
    expect(await screen.findByTestId(`exit-pass-gate-row-${SEED.pass.readyAtGate}`)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Scan a pass' })).toBeTruthy();

    await go(app, '/m/exit_pass/departures');
    // One ready, one cleared, none stopped; the pass at the HR step leaves on another day.
    const summary = await screen.findByTestId('exit-pass-summary');
    for (const key of ['ready', 'cleared', 'stopped', 'waiting']) expect(within(summary).getByTestId(`exit-pass-summary-${key}`)).toBeTruthy();
    expect(await screen.findByTestId(`exit-pass-today-row-${SEED.pass.readyAtGate}`)).toBeTruthy();
  });

  it('a pass is typed in, checked with the server and let through: one gate action, sent at once, with its key', async () => {
    const { app, server, wave } = await start('security');
    await go(app, '/m/exit_pass/security-check/scan');
    await fireEvent.press(await screen.findByRole('button', { name: 'Type the number instead' }));
    await fireEvent.changeText(await screen.findByLabelText('Pass number'), String(SEED.pass.readyAtGate));
    await fireEvent.press(screen.getByTestId('exit-pass-number-check'));

    const card = await screen.findByTestId('exit-pass-scan-result');
    expect(within(screen.getByTestId('exit-pass-scan-result-status')).getByText('Ready')).toBeTruthy();
    await fireEvent.press(within(card).getByRole('button', { name: 'Let through' }));

    await waitFor(() => expect(server.applied(GATE_ACTION)).toHaveLength(1), { timeout: 5000 });
    expect(server.requests(GATE_ACTION)[0]).toMatchObject({ bearer: app.token, status: 200 });
    expect(server.requests(GATE_ACTION)[0].idempotencyKey).toBeTruthy();
    expect(wave.exitPass.passes.find((pass) => pass.id === SEED.pass.readyAtGate)?.stage).toBe('cleared');
    await waitFor(async () => expect(await app.outbox().pendingCount()).toBe(0));
  }, 30000);

  it('the roll call shows the people of the trip, saves the ticks as one write, and marks nobody by mistake', async () => {
    const { app, server } = await start('security');
    await go(app, `/m/trip/${SEED.trip.open}/roll-call`);
    expect(await screen.findByTestId('trip-roll-call-staff')).toBeTruthy();
    const rows = screen.getAllByTestId(/^trip-roll-call-row-/);
    expect(rows.length).toBe(2);

    await fireEvent.press(screen.getByTestId('trip-roll-call-everyone'));
    await fireEvent.press(screen.getByRole('button', { name: 'Save roll call' }));

    await waitFor(() => expect(server.applied(ROLL_CALL)).toHaveLength(1), { timeout: 5000 });
    const [sent] = server.requests(ROLL_CALL);
    expect(sent.idempotencyKey).toBeTruthy();
    expect(sent.body).toMatchObject({ mode: 'depart', staff: [{ present: true }, { present: true }] });
    await waitFor(async () => expect(await app.outbox().pendingCount()).toBe(0));
  }, 30000);
});

describe('nothing of Wave B reaches the disk of a shared phone', () => {
  it('the screens read their data into memory, and the persisted cache stays empty', async () => {
    const { app } = await start('security');
    await go(app, '/m/exit_pass/security-check');
    await screen.findByTestId(`exit-pass-gate-row-${SEED.pass.readyAtGate}`);
    await go(app, `/m/trip/${SEED.trip.open}/roll-call`);
    await screen.findByTestId('trip-roll-call-staff');
    await go(app, '/m/trip/security');
    await go(app, '/m/gate_pass');
    await go(app, '/m/task');
    await go(app, '/m/calendar');

    // Not vacuous: the data is in memory.
    expect(waveBInMemory(app).length).toBeGreaterThan(0);
    // Past the save throttle, and still nothing on disk.
    await sleep(PERSIST_THROTTLE_MS + 700);
    await app.flush();
    expect(await persistedQueries()).toEqual([]);
    const raw = await AsyncStorage.getItem(PERSIST_KEY);
    expect(raw === null || !/exit_pass|gate_pass|"trip"|"task"|"calendar"/.test(raw)).toBe(true);
  }, 40000);

  it('control: on a private phone the same kind of screens are saved (so the check above can fail)', async () => {
    const { app } = await start('employee');
    await go(app, '/m/exit_pass');
    await screen.findByTestId('exit-pass-hub');
    await screen.findByTestId(`exit-pass-row-${SEED.pass.waitingHod}`);
    await go(app, '/m/task');
    await screen.findByText('Test Task 61');

    await sleep(PERSIST_THROTTLE_MS + 700);
    await app.flush();
    const roots = (await persistedQueries()).map((query) => String(query.queryKey[0]));
    expect(roots).toEqual(expect.arrayContaining(['exit_pass', 'task']));
  }, 40000);
});

describe('End shift with a gate action still on the phone', () => {
  /** A gate action made with no connection: saved on the phone, not sent. */
  async function letThroughOffline() {
    const started = await start('security');
    const { app, server } = started;
    await go(app, '/m/exit_pass/security-check/scan');
    await fireEvent.press(await screen.findByRole('button', { name: 'Type the number instead' }));
    await fireEvent.changeText(await screen.findByLabelText('Pass number'), String(SEED.pass.readyAtGate));
    await fireEvent.press(screen.getByTestId('exit-pass-number-check'));
    const card = await screen.findByTestId('exit-pass-scan-result');
    await app.setOnline(false);
    await fireEvent.press(within(card).getByRole('button', { name: 'Let through' }));
    await waitFor(async () => expect(await app.outbox().pendingCount()).toBe(1));
    expect(server.requests(GATE_ACTION)).toHaveLength(0);
    // Back to the Home tab, where End shift is.
    router.dismissAll();
    router.navigate('/(tabs)/home' as never);
    await waitFor(() => expect(screen.getByTestId('end-shift')).toBeTruthy());
    return started;
  }

  it('asks first, and says that the change has not been sent and will be lost', async () => {
    const { app, server } = await letThroughOffline();
    await fireEvent.press(screen.getByTestId('end-shift'));

    expect(await screen.findByText('End your shift?')).toBeTruthy();
    expect(screen.getByText(/1 change has not been sent yet and will be lost/)).toBeTruthy();
    // While the question is open, nothing is discarded and nobody is signed out.
    expect(getSession().status).toBe('signedIn');
    expect(await app.outbox().pendingCount()).toBe(1);

    // "No": the shift goes on and the gate action is still there to be sent.
    await fireEvent.press(screen.getByTestId('action-sheet-cancel'));
    await waitFor(() => expect(screen.queryByTestId('action-sheet')).toBeNull());
    expect(getSession().status).toBe('signedIn');
    expect(await app.outbox().pendingCount()).toBe(1);

    await app.setOnline(true);
    await waitFor(() => expect(server.applied(GATE_ACTION)).toHaveLength(1), { timeout: 10000 });
    await waitFor(async () => expect(await app.outbox().pendingCount()).toBe(0));
  }, 40000);

  it('"End shift" after the question discards the gate action: the server never hears of it', async () => {
    const { app, server } = await letThroughOffline();
    await fireEvent.press(screen.getByTestId('end-shift'));
    expect(await screen.findByText('End your shift?')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('action-sheet-action-0'));
    expect(await screen.findByTestId('signin-screen')).toBeTruthy();

    expect(getSession().status).toBe('signedOut');
    expect(await app.outbox().list({ allUsers: true, states: ['pending', 'sending', 'done', 'dead'] })).toEqual([]);
    expect(app.client.getQueryCache().getAll().filter((query) => query.state.data !== undefined)).toEqual([]);

    // The network comes back: the ended session is logged out with its own token, and the gate action is never sent.
    await app.setOnline(true);
    await waitFor(() => expect(server.requests('POST /auth/logout')).toHaveLength(1));
    await sleep(300);
    expect(server.requests(GATE_ACTION)).toEqual([]);
  }, 40000);
});
