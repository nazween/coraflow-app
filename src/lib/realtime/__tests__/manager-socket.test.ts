import { FakePusher } from '../testing/fakes';
import { CHANNEL, advance, baseConfig, changeEvent, flush, goLive, setup } from '../testing/harness';
import type { ChangeNotice, RealtimeStatus } from '../types';

// Hoisted above the imports by babel-plugin-jest-hoist.
jest.mock('pusher-js/react-native', () => ({
  __esModule: true,
  default: jest.requireActual('../testing/fakes').FakePusher,
}));

beforeEach(() => {
  jest.useFakeTimers();
  FakePusher.reset();
});
afterEach(() => {
  jest.useRealTimers();
});

const delivered = (t: ReturnType<typeof setup>): ChangeNotice[][] => t.onNotices.mock.calls.map((c) => c[0]);
const pass = (id: number, action = 'created') => ({ module: 'exit_pass', entity: 'pass', id, action });

describe('when the socket opens', () => {
  it('opens it with a user, versions on, socket on and the app active', () => {
    const t = setup();
    t.realtime.start();
    expect(FakePusher.instances).toHaveLength(1);
    expect(FakePusher.last.connectCalls).toBe(1);
    expect(t.realtime.status()).toBe('connecting');
  });

  it('does not open it while config.socket is false', () => {
    const t = setup({ config: { ...baseConfig, socket: false } });
    t.realtime.start();
    expect(FakePusher.instances).toHaveLength(0);
  });

  it('does not open it without a user', () => {
    const t = setup({ userId: null });
    t.realtime.start();
    expect(FakePusher.instances).toHaveLength(0);
  });

  it('does not open it while the app is in the background', () => {
    const t = setup();
    t.appState.set('background');
    t.realtime.start();
    expect(FakePusher.instances).toHaveLength(0);
    t.appState.set('active');
    expect(FakePusher.instances).toHaveLength(1);
    expect(FakePusher.last.connectCalls).toBe(1);
  });

  it('does not open it when the relay is not configured', () => {
    const noHost = setup({ config: { ...baseConfig, host: '' } });
    noHost.realtime.start();
    expect(FakePusher.instances).toHaveLength(0);
    expect(noHost.realtime.status()).toBe('polling');
    const noKey = setup({ config: { ...baseConfig, key: ' ' } });
    noKey.realtime.start();
    expect(FakePusher.instances).toHaveLength(0);
  });

  it('builds the client with exactly the self-hosted options', () => {
    const t = setup({ config: { ...baseConfig, host: 'relay.example.test', port: 8443, key: 'abc123' } });
    t.realtime.start();
    const pusher = FakePusher.last;
    expect(pusher.key).toBe('abc123');
    expect(pusher.options).toEqual({
      wsHost: 'relay.example.test',
      wssPort: 8443,
      forceTLS: true,
      enabledTransports: ['ws', 'wss'],
      cluster: '',
      activityTimeout: 30000,
      pongTimeout: 10000,
      channelAuthorization: { customHandler: expect.any(Function) },
    });
  });

  it('keeps TLS on even when the settings say http', () => {
    const t = setup({ config: { ...baseConfig, scheme: 'http' } });
    t.realtime.start();
    expect(FakePusher.last.options.forceTLS).toBe(true);
  });

  it('falls back to port 443 when the port is not usable', () => {
    const t = setup({ config: { ...baseConfig, port: Number.NaN } });
    t.realtime.start();
    expect(FakePusher.last.options.wssPort).toBe(443);
  });
});

describe('the channel and its authorisation', () => {
  it('subscribes to exactly one channel, private-user.<userId>, however often it reconnects', async () => {
    const t = setup();
    t.realtime.start();
    await goLive();
    FakePusher.last.simulateDrop();
    await flush();
    await advance(1_500);
    await goLive();
    expect(FakePusher.instances).toHaveLength(1);
    expect(FakePusher.last.subscribeCalls).toEqual([CHANNEL]);
    expect([...FakePusher.last.channels.keys()]).toEqual([CHANNEL]);
    expect(FakePusher.last.sentSubscribes.map((s) => s.channel)).toEqual([CHANNEL, CHANNEL]);
  });

  it('uses the user id it was given in the channel name', () => {
    const t = setup({ userId: '77' });
    t.realtime.start();
    expect(FakePusher.last.subscribeCalls).toEqual(['private-user.77']);
  });

  it('asks authorize(socketId, channelName) and passes its {auth} result to the library', async () => {
    const t = setup();
    t.realtime.start();
    const pusher = FakePusher.last;
    pusher.connection.socket_id = '111.222';
    const callback = jest.fn();
    pusher.options.channelAuthorization!.customHandler({ socketId: '111.222', channelName: CHANNEL }, callback);
    await flush();
    expect(t.authorize).toHaveBeenCalledWith('111.222', CHANNEL);
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalledWith(null, { auth: 'test-key:signature' });
  });

  it('tells the library when authorize fails, and when it answers without a signature', async () => {
    const t = setup();
    t.realtime.start();
    const pusher = FakePusher.last;
    pusher.connection.socket_id = '1.2';
    const handler = pusher.options.channelAuthorization!.customHandler;

    t.authorize.mockRejectedValueOnce(new Error('forbidden'));
    const failed = jest.fn();
    handler({ socketId: '1.2', channelName: CHANNEL }, failed);
    await flush();
    expect(failed).toHaveBeenCalledWith(expect.objectContaining({ message: 'forbidden' }), null);

    t.authorize.mockResolvedValueOnce({ auth: '' });
    const empty = jest.fn();
    handler({ socketId: '1.2', channelName: CHANNEL }, empty);
    await flush();
    expect(empty).toHaveBeenCalledWith(expect.any(Error), null);

    t.authorize.mockImplementationOnce(() => {
      throw new Error('sync failure');
    });
    const thrown = jest.fn();
    handler({ socketId: '1.2', channelName: CHANNEL }, thrown);
    await flush();
    expect(thrown).toHaveBeenCalledWith(expect.objectContaining({ message: 'sync failure' }), null);
  });

  it('drops an authorisation that answers after its connection is gone', async () => {
    const t = setup();
    t.realtime.start();
    const pusher = FakePusher.last;
    pusher.connection.socket_id = 'new.socket';
    const callback = jest.fn();
    pusher.options.channelAuthorization!.customHandler({ socketId: 'old.socket', channelName: CHANNEL }, callback);
    await flush();
    expect(callback).not.toHaveBeenCalled();
  });
});

describe('status', () => {
  it('is connecting until the channel is subscribed, then live', async () => {
    const t = setup();
    const seen: RealtimeStatus[] = [];
    t.realtime.subscribeStatus((s) => seen.push(s));
    t.realtime.start();
    FakePusher.last.autoAcknowledge = false;
    FakePusher.last.simulateConnected();
    await flush();
    // The transport is up, but nothing is subscribed: events would not arrive, so the pulse must keep running.
    expect(t.realtime.status()).toBe('connecting');
    FakePusher.last.channel().acknowledge();
    expect(t.realtime.status()).toBe('live');
    expect(seen).toEqual(['connecting', 'live']);
  });

  it('tells each change once, not on subscribe, and stops telling after unsubscribe', async () => {
    const t = setup();
    const listener = jest.fn();
    const unsubscribe = t.realtime.subscribeStatus(listener);
    expect(listener).not.toHaveBeenCalled();
    t.realtime.start();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenLastCalledWith('connecting');
    unsubscribe();
    await goLive();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('survives a listener that throws', async () => {
    const t = setup();
    const good = jest.fn();
    t.realtime.subscribeStatus(() => {
      throw new Error('bad listener');
    });
    t.realtime.subscribeStatus(good);
    t.realtime.start();
    expect(good).toHaveBeenCalledWith('connecting');
    expect(t.onError).toHaveBeenCalledTimes(1);
  });

  it('is off, connecting, live, polling (socket down), connecting, live, off over a whole life', async () => {
    const t = setup();
    const seen: RealtimeStatus[] = [t.realtime.status()];
    t.realtime.subscribeStatus((s) => seen.push(s));
    t.realtime.start();
    await goLive();
    FakePusher.last.simulateDrop();
    await flush();
    await advance(1_500);
    await goLive();
    t.realtime.stop();
    expect(seen).toEqual(['off', 'connecting', 'live', 'polling', 'connecting', 'live', 'off']);
  });
});

describe('no polling while live', () => {
  it('stops the pulse timer when the socket goes live and starts it again when the socket is lost', async () => {
    const t = setup();
    t.realtime.start();
    await flush();
    expect(t.fetchPulse).toHaveBeenCalledTimes(1);
    await goLive();
    await advance(10 * 60_000);
    expect(t.fetchPulse).toHaveBeenCalledTimes(1);

    FakePusher.last.simulateDrop();
    await flush();
    // The first pulse after a loss is spread over 0-30 s (15 s with random 0.5), then the ordinary interval
    // applies. The reconnect (1.5 s) only reaches "connecting" here, so the pulse keeps running.
    await advance(14_999);
    expect(t.fetchPulse).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(t.fetchPulse).toHaveBeenCalledTimes(2);
    await flush();
    await advance(30_000);
    expect(t.fetchPulse).toHaveBeenCalledTimes(3);
  });

  it('spreads the first pulse after a loss over 0-30 s, never at once', async () => {
    for (const [random, expected] of [
      [0, 0],
      [0.999999, 30_000],
    ] as const) {
      FakePusher.reset();
      const t = setup({ random: () => random });
      t.realtime.start();
      await flush();
      await goLive();
      const before = t.fetchPulse.mock.calls.length;
      t.realtime.updateConfig({ ...baseConfig, socket: false });
      if (expected > 0) {
        await advance(expected - 1);
        expect(t.fetchPulse.mock.calls.length).toBe(before);
      }
      await advance(1);
      expect(t.fetchPulse.mock.calls.length).toBe(before + 1);
      t.realtime.stop();
    }
  });

  it('polls while the socket is still connecting', async () => {
    const t = setup();
    t.realtime.start();
    await flush();
    await advance(30_000);
    expect(t.fetchPulse).toHaveBeenCalledTimes(2);
    expect(t.realtime.status()).toBe('connecting');
  });

  it('makes one catch-up pulse when the socket goes live and the last answer is old', async () => {
    const t = setup();
    t.realtime.start();
    await flush();
    await advance(10_000);
    // The socket needed 10 s to come up: the last pulse was at 0 s. The catch-up is not made at once (every phone
    // goes live together after a relay restart) but after random(0, 30 s): 15 s with random 0.5.
    await goLive();
    expect(t.fetchPulse).toHaveBeenCalledTimes(1);
    await advance(14_999);
    expect(t.fetchPulse).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(t.fetchPulse).toHaveBeenCalledTimes(2);
    expect(t.realtime.status()).toBe('live');
    await advance(10 * 60_000);
    expect(t.fetchPulse).toHaveBeenCalledTimes(2);
  });

  it('skips the catch-up when the pulse answered less than 5 s ago', async () => {
    const t = setup();
    t.realtime.start();
    await flush();
    await advance(2_000);
    await goLive();
    await advance(10 * 60_000);
    expect(t.fetchPulse).toHaveBeenCalledTimes(1);
  });

  it('drops the waiting catch-up when the socket is lost before it runs', async () => {
    const t = setup();
    t.realtime.start();
    await flush();
    await advance(10_000);
    await goLive();
    await advance(5_000);
    FakePusher.last.simulateDrop();
    await flush();
    // Only the spread first pulse after the loss (15 s), no extra catch-up at the old time.
    await advance(14_999);
    expect(t.fetchPulse).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(t.fetchPulse).toHaveBeenCalledTimes(2);
  });

  it('does not make the catch-up when another pulse answered after the socket went live', async () => {
    const t = setup();
    let release: (() => void) | null = null;
    t.fetchPulse.mockImplementationOnce(
      (_signal: AbortSignal) =>
        new Promise((resolve) => {
          release = () => resolve({ versions: {}, wide: [], poll_seconds: 30 });
        }),
    );
    t.realtime.start();
    await flush();
    // The start pulse is still running when the socket goes live; its answer arrives 1 s later.
    await advance(10_000);
    await goLive();
    await advance(1_000);
    release!();
    await flush();
    await advance(10 * 60_000);
    expect(t.fetchPulse).toHaveBeenCalledTimes(1);
  });
});

describe('background, foreground and stop', () => {
  it('disconnects in the background and reconnects, with one pulse, on the next foreground', async () => {
    const t = setup();
    t.realtime.start();
    await flush();
    await goLive();
    expect(t.fetchPulse).toHaveBeenCalledTimes(1);
    t.appState.set('background');
    expect(FakePusher.last.disconnectCalls).toBe(1);
    expect(t.realtime.status()).toBe('off');
    await advance(10 * 60_000);
    expect(t.fetchPulse).toHaveBeenCalledTimes(1);

    t.appState.set('active');
    // The same client is reused, and the foreground pulse catches up on what the socket missed.
    expect(FakePusher.instances).toHaveLength(1);
    expect(FakePusher.last.connectCalls).toBe(2);
    expect(t.fetchPulse).toHaveBeenCalledTimes(2);
    expect(t.realtime.status()).toBe('connecting');
    await goLive();
    expect(t.realtime.status()).toBe('live');
  });

  it('keeps the socket through an inactive moment', async () => {
    const t = setup();
    t.realtime.start();
    await goLive();
    t.appState.set('inactive');
    expect(FakePusher.last.disconnectCalls).toBe(0);
    expect(t.realtime.status()).toBe('live');
  });

  it('closes and forgets everything on stop()', async () => {
    const t = setup();
    t.realtime.start();
    await goLive();
    FakePusher.last.channel().receive('change', changeEvent([pass(1)], 10, 10));
    t.realtime.stop();
    const pusher = FakePusher.last;
    expect(pusher.disconnectCalls).toBeGreaterThanOrEqual(1);
    expect(pusher.unsubscribeCalls).toEqual([CHANNEL]);
    expect(t.realtime.status()).toBe('off');
    expect(t.appState.listenerCount).toBe(0);
    expect(t.netInfo.listenerCount).toBe(0);
    // The notice that was waiting is not delivered after the manager was stopped.
    await advance(5 * 60_000);
    expect(t.onNotices).not.toHaveBeenCalled();
    expect(t.fetchPulse).toHaveBeenCalledTimes(1);
  });

  it('can be started again after stop(), with a clean memory', async () => {
    const t = setup();
    t.realtime.start();
    await goLive();
    const first = FakePusher.last;
    first.channel().receive('change', changeEvent([pass(1)], 10, 3));
    await advance(3_000);
    expect(t.onNotices).toHaveBeenCalledTimes(1);
    t.realtime.stop();

    t.realtime.start();
    expect(FakePusher.instances).toHaveLength(2);
    await goLive();
    // The same notice is new again: the version memory was cleared by stop().
    FakePusher.last.channel().receive('change', changeEvent([pass(1)], 10, 3));
    await advance(3_000);
    expect(t.onNotices).toHaveBeenCalledTimes(2);
  });

  it('ignores a pulse answer that arrives after stop()', async () => {
    const t = setup({ config: { ...baseConfig, socket: false } });
    let resolve: (value: { versions: Record<string, number>; wide: string[] }) => void = () => {};
    t.fetchPulse.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    t.realtime.start();
    t.realtime.stop();
    resolve({ versions: { feed: 5 }, wide: [] });
    await advance(60_000);
    expect(t.onNotices).not.toHaveBeenCalled();
    expect(t.fetchPulse).toHaveBeenCalledTimes(1);
  });

  it('is safe to call start() and stop() twice', async () => {
    const t = setup();
    t.realtime.start();
    t.realtime.start();
    expect(FakePusher.instances).toHaveLength(1);
    expect(t.appState.addEventListener).toHaveBeenCalledTimes(1);
    t.realtime.stop();
    t.realtime.stop();
    expect(t.realtime.status()).toBe('off');
  });
});

describe('updateConfig', () => {
  it('closes the socket when socket turns off and leaves the pulse running', async () => {
    const t = setup();
    t.realtime.start();
    await flush();
    await goLive();
    expect(t.realtime.status()).toBe('live');

    t.realtime.updateConfig({ ...baseConfig, socket: false });
    expect(FakePusher.last.disconnectCalls).toBe(1);
    expect(t.realtime.status()).toBe('polling');
    // The first pulse is spread over 0-30 s (15 s with random 0.5), then the ordinary interval applies.
    await advance(14_999);
    expect(t.fetchPulse).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(t.fetchPulse).toHaveBeenCalledTimes(2);
    await flush();
    await advance(30_000);
    expect(t.fetchPulse).toHaveBeenCalledTimes(3);
    // The socket stays closed.
    expect(FakePusher.instances).toHaveLength(1);
    expect(FakePusher.last.connectCalls).toBe(1);
  });

  it('opens the socket when socket turns on, polling until it is live', async () => {
    const t = setup({ config: { ...baseConfig, socket: false } });
    t.realtime.start();
    await flush();
    expect(FakePusher.instances).toHaveLength(0);
    t.realtime.updateConfig(baseConfig);
    expect(FakePusher.instances).toHaveLength(1);
    expect(t.realtime.status()).toBe('connecting');
    await advance(30_000);
    expect(t.fetchPulse).toHaveBeenCalledTimes(2);
    await goLive();
    expect(t.realtime.status()).toBe('live');
    await advance(5 * 60_000);
    expect(t.fetchPulse.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it('stops everything when versions turns off, and resumes when it turns on again', async () => {
    const t = setup();
    t.realtime.start();
    await flush();
    await goLive();
    t.realtime.updateConfig({ ...baseConfig, versions: false, socket: false });
    expect(t.realtime.status()).toBe('off');
    expect(FakePusher.last.disconnectCalls).toBeGreaterThanOrEqual(1);
    expect(t.appState.listenerCount).toBe(0);
    await advance(5 * 60_000);
    expect(t.fetchPulse).toHaveBeenCalledTimes(1);

    t.realtime.updateConfig(baseConfig);
    expect(t.fetchPulse).toHaveBeenCalledTimes(2);
    expect(t.appState.listenerCount).toBe(1);
    expect(t.realtime.status()).toBe('connecting');
  });

  it('makes a new connection when the relay address changes', async () => {
    const t = setup();
    t.realtime.start();
    await flush();
    await goLive();
    const first = FakePusher.last;
    const oldChannel = first.channel();
    t.realtime.updateConfig({ ...baseConfig, host: 'other.example.test' });
    expect(first.unsubscribeCalls).toEqual([CHANNEL]);
    expect(first.disconnectCalls).toBeGreaterThanOrEqual(1);
    expect(FakePusher.instances).toHaveLength(2);
    expect(FakePusher.last.options.wsHost).toBe('other.example.test');
    expect(t.realtime.status()).toBe('connecting');
    await goLive();
    expect(t.realtime.status()).toBe('live');
    // Events of the old connection are no longer heard.
    oldChannel.receive('change', changeEvent([pass(1)], 10, 3));
    await advance(5_000);
    expect(t.onNotices).not.toHaveBeenCalled();
  });

  it('does not touch the connection when the config is unchanged', async () => {
    const t = setup();
    t.realtime.start();
    await goLive();
    t.realtime.updateConfig({ ...baseConfig });
    expect(FakePusher.instances).toHaveLength(1);
    expect(FakePusher.last.disconnectCalls).toBe(0);
    expect(t.realtime.status()).toBe('live');
  });

  it('only stores the config before start()', () => {
    const t = setup({ config: { ...baseConfig, versions: false } });
    t.realtime.updateConfig(baseConfig);
    expect(FakePusher.instances).toHaveLength(0);
    t.realtime.start();
    expect(FakePusher.instances).toHaveLength(1);
  });

  it('releases the client when the socket is switched off for good', async () => {
    const t = setup();
    t.realtime.start();
    await goLive();
    t.realtime.updateConfig({ ...baseConfig, socket: false });
    expect(FakePusher.last.unsubscribeCalls).toEqual([CHANNEL]);
    t.realtime.updateConfig(baseConfig);
    // Turned on again: a fresh client.
    expect(FakePusher.instances).toHaveLength(2);
  });
});

describe('change events', () => {
  async function live() {
    const t = setup();
    t.realtime.start();
    await flush();
    await goLive();
    const send = (data: unknown) => FakePusher.last.channel().receive('change', data);
    return { t, send };
  }

  it('delivers an event once, after a window of random(0, spread), with the version on the notice', async () => {
    const { t, send } = await live();
    send(changeEvent([pass(123, 'approved')], 4711, 3));
    await advance(1_499);
    expect(t.onNotices).not.toHaveBeenCalled();
    await advance(1);
    expect(delivered(t)).toEqual([
      [{ module: 'exit_pass', entity: 'pass', id: 123, action: 'approved', version: 4711, spread: 3 }],
    ]);
  });

  it('uses the spread of the event: 3 and 30 seconds', async () => {
    const { t, send } = await live();
    send(changeEvent([pass(1)], 10, 3));
    send(changeEvent([{ module: 'feed', entity: 'post', id: 9, action: 'created' }], 11, 30));
    await advance(1_500);
    expect(delivered(t).map((l) => l.map((n) => n.module))).toEqual([['exit_pass']]);
    await advance(13_499);
    expect(t.onNotices).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(delivered(t).map((l) => l.map((n) => n.module))).toEqual([['exit_pass'], ['feed']]);
  });

  it('clamps the spread to 1-60 and defaults it to 3', async () => {
    const { t, send } = await live();
    send(changeEvent([pass(1)], 10, 500));
    await advance(29_999);
    expect(t.onNotices).not.toHaveBeenCalled();
    await advance(1);
    expect(t.onNotices).toHaveBeenCalledTimes(1);
    send(changeEvent([pass(2)], 11, 0));
    await advance(500);
    expect(t.onNotices).toHaveBeenCalledTimes(2);
    send(changeEvent([pass(3)], 12));
    await advance(1_500);
    expect(t.onNotices).toHaveBeenCalledTimes(3);
  });

  it('accepts two events that carry the SAME version', async () => {
    const { t, send } = await live();
    send(changeEvent([pass(1)], 10, 3));
    send(changeEvent([pass(2)], 10, 3));
    send(changeEvent([pass(1, 'approved')], 10, 3));
    await advance(1_500);
    expect(t.onNotices).toHaveBeenCalledTimes(1);
    // One list; the two notices about pass 1 are merged and the later action stays.
    expect(delivered(t)[0].map((n) => [n.id, n.action])).toEqual([
      [1, 'approved'],
      [2, 'created'],
    ]);
  });

  it('drops the very same notice when it arrives again, even after it was delivered', async () => {
    const { t, send } = await live();
    send(changeEvent([pass(1)], 10, 3));
    send(changeEvent([pass(1)], 10, 3));
    await advance(1_500);
    expect(delivered(t)[0]).toHaveLength(1);
    send(changeEvent([pass(1)], 10, 3));
    await advance(5_000);
    expect(t.onNotices).toHaveBeenCalledTimes(1);
  });

  it('accepts a notice with a lower version than the highest seen', async () => {
    const { t, send } = await live();
    send(changeEvent([pass(1)], 50, 3));
    send(changeEvent([pass(2)], 40, 3));
    await advance(1_500);
    expect(delivered(t)[0].map((n) => n.id)).toEqual([1, 2]);
  });

  it('merges events inside a window without restarting it', async () => {
    const { t, send } = await live();
    send(changeEvent([pass(1)], 10, 10)); // window of 5 s
    await advance(3_000);
    send(changeEvent([pass(2)], 11, 10));
    await advance(1_999);
    expect(t.onNotices).not.toHaveBeenCalled();
    await advance(1);
    expect(t.onNotices).toHaveBeenCalledTimes(1);
    expect(delivered(t)[0].map((n) => n.id)).toEqual([1, 2]);
    await advance(30_000);
    expect(t.onNotices).toHaveBeenCalledTimes(1);
  });

  it('does not let the pulse report what the socket already delivered', async () => {
    const { t, send } = await live();
    t.fetchPulse.mockResolvedValue({ versions: { exit_pass: 4711 }, wide: [] });
    send(changeEvent([pass(1)], 4711, 3));
    await advance(1_500);
    expect(t.onNotices).toHaveBeenCalledTimes(1);
    // The socket drops; the pulse (which now runs) names the same version: nothing new.
    FakePusher.last.simulateDrop();
    await flush();
    await advance(35_000);
    expect(t.fetchPulse.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(t.onNotices).toHaveBeenCalledTimes(1);
  });

  it('reads the JSON string form and ignores malformed events', async () => {
    const { t, send } = await live();
    send(JSON.stringify(changeEvent([pass(1)], 10, 3)));
    send('not json');
    send(null);
    send({ version: 'x', notices: [pass(2)] });
    send({ version: 11, notices: 'oops' });
    await advance(1_500);
    expect(delivered(t)).toHaveLength(1);
    expect(delivered(t)[0].map((n) => n.id)).toEqual([1]);
    expect(t.onError).not.toHaveBeenCalled();
  });

  it('listens to the "change" event only', async () => {
    const { t } = await live();
    FakePusher.last.channel().receive('other', changeEvent([pass(1)], 10, 3));
    await advance(10_000);
    expect(t.onNotices).not.toHaveBeenCalled();
  });
});

describe('a client that cannot be built', () => {
  it('reports the error, keeps polling and tries again with backoff', async () => {
    FakePusher.throwOnConstruct = new Error('bad app key');
    const t = setup();
    t.realtime.start();
    expect(t.onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'bad app key' }));
    expect(t.realtime.status()).toBe('polling');
    expect(t.fetchPulse).toHaveBeenCalledTimes(1);
    await advance(1_499);
    expect(FakePusher.instances).toHaveLength(0);
    await advance(1);
    expect(FakePusher.instances).toHaveLength(1);
    expect(t.realtime.status()).toBe('connecting');
  });
});
