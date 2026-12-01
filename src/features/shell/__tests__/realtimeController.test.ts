import { parseAppSettings, type AppSettings } from '@/lib/auth';
import { FakePusher, createFakeAppState, createFakeNetInfo } from '@/lib/realtime/testing/fakes';

import { createRealtimeController, type RealtimeController } from '../wiring';

// Hoisted above the imports by babel-plugin-jest-hoist.
jest.mock('pusher-js/react-native', () => ({
  __esModule: true,
  default: jest.requireActual('@/lib/realtime/testing/fakes').FakePusher,
}));

const settings = (realtime: Record<string, unknown>): AppSettings =>
  parseAppSettings({ realtime: { host: 'relay.test', key: 'test-key', port: 443, scheme: 'https', poll_seconds: 30, ...realtime } }) as AppSettings;

const BOTH = settings({ versions: true, socket: true });
const PULSE_ONLY = settings({ versions: true, socket: false });
const OFF = settings({ versions: false, socket: false });

let controller: RealtimeController;
let fetchPulse: jest.Mock;
let authorize: jest.Mock;
let onNotices: jest.Mock;

const advance = (ms: number) => jest.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  jest.useFakeTimers();
  FakePusher.reset();
  fetchPulse = jest.fn(async () => ({ versions: {}, wide: [], poll_seconds: 30 }));
  authorize = jest.fn(async () => ({ auth: 'test-key:signature' }));
  onNotices = jest.fn();
  controller = createRealtimeController({
    fetchPulse,
    authorize,
    onNotices,
    appState: createFakeAppState('active'),
    netInfo: createFakeNetInfo(),
    random: () => 0.5,
  });
});

afterEach(() => {
  controller.stop();
  jest.useRealTimers();
});

describe('the realtime manager follows the session and the settings', () => {
  it('starts the pulse when versions is on, and opens the socket only when socket is on as well', async () => {
    controller.sync({ active: true, userId: 7, settings: PULSE_ONLY });
    await advance(0);
    expect(fetchPulse).toHaveBeenCalledTimes(1);
    expect(FakePusher.instances).toHaveLength(0);
    expect(controller.current()?.status()).toBe('polling');

    controller.stop();
    controller.sync({ active: true, userId: 7, settings: BOTH });
    await advance(0);
    expect(FakePusher.instances).toHaveLength(1);
    expect(FakePusher.last.connectCalls).toBe(1);
    expect(FakePusher.last.options.wsHost).toBe('relay.test');
  });

  it('with versions off, nothing runs: no pulse, no socket', async () => {
    controller.sync({ active: true, userId: 7, settings: OFF });
    await advance(120_000);
    expect(fetchPulse).not.toHaveBeenCalled();
    expect(FakePusher.instances).toHaveLength(0);
    expect(controller.current()?.status()).toBe('off');
  });

  it('a settings change from socket true to false closes the socket and leaves the pulse running', async () => {
    controller.sync({ active: true, userId: 7, settings: BOTH });
    await advance(0);
    const pusher = FakePusher.last;
    pusher.simulateConnected();
    await advance(0);
    expect(controller.current()?.status()).toBe('live');
    const pulsesWhileLive = fetchPulse.mock.calls.length;

    controller.sync({ active: true, userId: 7, settings: PULSE_ONLY });
    await advance(0);
    expect(pusher.disconnectCalls).toBeGreaterThan(0);
    expect(controller.current()?.status()).toBe('polling');

    // The pulse keeps asking on its own interval (30 s, plus or minus 20 percent).
    await advance(40_000);
    expect(fetchPulse.mock.calls.length).toBeGreaterThan(pulsesWhileLive);
  });

  it('a settings change from versions off to on starts the pulse, and back to off stops it', async () => {
    controller.sync({ active: true, userId: 7, settings: OFF });
    await advance(0);
    expect(fetchPulse).not.toHaveBeenCalled();

    controller.sync({ active: true, userId: 7, settings: PULSE_ONLY });
    await advance(0);
    expect(fetchPulse).toHaveBeenCalledTimes(1);

    controller.sync({ active: true, userId: 7, settings: OFF });
    await advance(0);
    const calls = fetchPulse.mock.calls.length;
    await advance(120_000);
    expect(fetchPulse.mock.calls.length).toBe(calls);
  });

  it('the same settings again change nothing (one manager, one config)', async () => {
    controller.sync({ active: true, userId: 7, settings: BOTH });
    await advance(0);
    const manager = controller.current();
    controller.sync({ active: true, userId: 7, settings: settings({ versions: true, socket: true }) });
    expect(controller.current()).toBe(manager);
    expect(FakePusher.instances).toHaveLength(1);
  });

  it('signing out stops it all: the socket is closed and the pulse is silent', async () => {
    controller.sync({ active: true, userId: 7, settings: BOTH });
    await advance(0);
    const pusher = FakePusher.last;
    controller.sync({ active: false, userId: null, settings: BOTH });
    await advance(0);
    expect(controller.current()).toBeNull();
    expect(pusher.disconnectCalls).toBeGreaterThan(0);
    const calls = fetchPulse.mock.calls.length;
    await advance(120_000);
    expect(fetchPulse.mock.calls.length).toBe(calls);
  });

  it('another person gets a new manager on their own channel', async () => {
    controller.sync({ active: true, userId: 7, settings: BOTH });
    await advance(0);
    const first = FakePusher.last;
    controller.sync({ active: true, userId: 8, settings: BOTH });
    await advance(0);
    expect(FakePusher.instances).toHaveLength(2);
    expect(first.disconnectCalls).toBeGreaterThan(0);
    expect(FakePusher.last.subscribeCalls).toEqual(['private-user.8']);
  });

  it('waits for the settings: a signed-in person without them has no manager yet', async () => {
    controller.sync({ active: true, userId: 7, settings: null });
    await advance(0);
    expect(controller.current()).toBeNull();
    expect(fetchPulse).not.toHaveBeenCalled();
  });

  it('delivers a socket notice to the notice handler', async () => {
    controller.sync({ active: true, userId: 7, settings: BOTH });
    await advance(0);
    const pusher = FakePusher.last;
    pusher.simulateConnected();
    await advance(0);
    pusher.channel('private-user.7').receive('change', {
      version: 9,
      spread: 3,
      notices: [{ module: 'exit_pass', entity: 'pass', id: 12, action: 'approved' }],
    });
    await advance(5_000);
    expect(onNotices).toHaveBeenCalledTimes(1);
    expect(onNotices.mock.calls[0][0]).toEqual([expect.objectContaining({ module: 'exit_pass', id: 12, version: 9 })]);
  });
});
