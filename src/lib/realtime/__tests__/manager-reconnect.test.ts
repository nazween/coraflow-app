import { FakePusher } from '../testing/fakes';
import { advance, baseConfig, flush, goLive, setup } from '../testing/harness';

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

describe('reconnect backoff', () => {
  it('backs off 1.5 s, 3 s, 6 s, 12 s, 24 s, then 45 s (random 0.5), and reconnects each time', async () => {
    const t = setup();
    t.realtime.start();
    const pusher = FakePusher.last;
    let connects = 1;
    for (const delay of [1_500, 3_000, 6_000, 12_000, 24_000, 45_000, 45_000]) {
      pusher.simulateUnavailable();
      await flush();
      expect(t.realtime.status()).toBe('polling');
      await advance(delay - 1);
      expect(pusher.connectCalls).toBe(connects);
      await advance(1);
      connects += 1;
      expect(pusher.connectCalls).toBe(connects);
      expect(t.realtime.status()).toBe('connecting');
    }
    expect(FakePusher.instances).toHaveLength(1);
  });

  it('stays between 1 s and 60 s whatever the random value', async () => {
    for (const random of [0, 0.999999]) {
      FakePusher.reset();
      const t = setup({ random: () => random });
      t.realtime.start();
      const pusher = FakePusher.last;
      let last = 0;
      for (let i = 0; i < 12; i += 1) {
        pusher.simulateUnavailable();
        await flush();
        const before = pusher.connectCalls;
        const start = Date.now();
        while (pusher.connectCalls === before) await advance(500);
        last = Date.now() - start;
        expect(last).toBeGreaterThanOrEqual(1_000);
        expect(last).toBeLessThanOrEqual(60_500);
      }
      t.realtime.stop();
    }
  });

  it('stops the library from retrying by itself: the manager owns reconnecting', async () => {
    const t = setup();
    t.realtime.start();
    const pusher = FakePusher.last;
    await goLive();
    pusher.simulateDrop();
    await flush();
    expect(pusher.disconnectCalls).toBe(1);
    expect(pusher.connection.state).toBe('disconnected');
  });

  it('starts again from 1 s after a connection that stayed live for 30 s', async () => {
    const t = setup();
    t.realtime.start();
    const pusher = FakePusher.last;
    // Two failures run the counter up (1.5 s and 3 s waits).
    for (const delay of [1_500, 3_000]) {
      pusher.simulateUnavailable();
      await flush();
      await advance(delay);
    }
    await goLive();
    await advance(30_000);
    pusher.simulateDrop();
    await flush();
    await advance(1_499);
    expect(pusher.connectCalls).toBe(3);
    await advance(1);
    expect(pusher.connectCalls).toBe(4);
  });

  it('keeps backing off after a connection that fell over within 30 s', async () => {
    const t = setup();
    t.realtime.start();
    const pusher = FakePusher.last;
    for (const delay of [1_500, 3_000]) {
      pusher.simulateUnavailable();
      await flush();
      await advance(delay);
    }
    await goLive();
    await advance(10_000);
    pusher.simulateDrop();
    await flush();
    // The third failure in a row: 6 s.
    await advance(5_999);
    expect(pusher.connectCalls).toBe(3);
    await advance(1);
    expect(pusher.connectCalls).toBe(4);
  });

  it('gives up on an attempt that never subscribes after 25 s', async () => {
    const t = setup();
    t.realtime.start();
    const pusher = FakePusher.last;
    await advance(24_999);
    expect(t.realtime.status()).toBe('connecting');
    await advance(1);
    expect(t.realtime.status()).toBe('polling');
    await flush();
    expect(pusher.disconnectCalls).toBe(1);
    await advance(1_499);
    expect(pusher.connectCalls).toBe(1);
    await advance(1);
    expect(pusher.connectCalls).toBe(2);
  });

  it('does not count a transport that is up but never subscribed as live', async () => {
    const t = setup();
    t.realtime.start();
    const pusher = FakePusher.last;
    pusher.autoAcknowledge = false;
    pusher.simulateConnected();
    await flush();
    await advance(24_999);
    expect(t.realtime.status()).toBe('connecting');
    await advance(1);
    expect(t.realtime.status()).toBe('polling');
  });

  it('treats a transport that falls over before the subscription is answered as a failed attempt', async () => {
    const t = setup();
    t.realtime.start();
    const pusher = FakePusher.last;
    // The relay accepts the handshake, then drops the socket before it answers the subscribe.
    pusher.autoAcknowledge = false;
    const delays = [1_500, 3_000, 6_000];
    for (let round = 0; round < delays.length; round += 1) {
      pusher.simulateConnected();
      await flush();
      expect(t.authorize).toHaveBeenCalledTimes(round + 1);
      // pusher-js goes back to "connecting" and would retry every second, asking for a signature each time.
      pusher.simulateDrop();
      await flush();
      expect(pusher.disconnectCalls).toBe(round + 1);
      expect(pusher.connection.state).toBe('disconnected');
      expect(t.realtime.status()).toBe('polling');
      await advance(delays[round] - 1);
      expect(pusher.connectCalls).toBe(round + 1);
      expect(t.authorize).toHaveBeenCalledTimes(round + 1);
      await advance(1);
      expect(pusher.connectCalls).toBe(round + 2);
      expect(t.realtime.status()).toBe('connecting');
    }
  });

  it('still waits for a library that goes to "connecting" before the transport was ever up', async () => {
    const t = setup();
    t.realtime.start();
    const pusher = FakePusher.last;
    pusher.setState('initialized');
    pusher.setState('connecting');
    await flush();
    expect(t.realtime.status()).toBe('connecting');
    expect(pusher.disconnectCalls).toBe(0);
  });

  it('polls during every wait, so the app keeps working while the relay is away', async () => {
    const t = setup();
    t.realtime.start();
    const pusher = FakePusher.last;
    await flush();
    pusher.simulateUnavailable();
    await flush();
    await advance(5 * 60_000);
    expect(t.fetchPulse.mock.calls.length).toBeGreaterThanOrEqual(9);
  });
});

describe('a failed channel authorisation', () => {
  it('waits at least 30 s before the next attempt (35 s with random 0.5)', async () => {
    const t = setup();
    t.authorize.mockRejectedValue(new Error('forbidden'));
    t.realtime.start();
    const pusher = FakePusher.last;
    pusher.simulateConnected();
    await flush();
    expect(t.realtime.status()).toBe('polling');
    expect(pusher.sentSubscribes).toEqual([]);
    await advance(29_999);
    expect(pusher.connectCalls).toBe(1);
    await advance(5_000);
    expect(pusher.connectCalls).toBe(1);
    await advance(1);
    expect(pusher.connectCalls).toBe(2);
  });

  it('never asks again within 30 s, however long the failures go on', async () => {
    const t = setup();
    const times: number[] = [];
    t.authorize.mockImplementation(async () => {
      times.push(Date.now());
      throw new Error('forbidden');
    });
    t.realtime.start();
    const pusher = FakePusher.last;
    pusher.simulateConnected();
    await flush();
    for (let i = 0; i < 180; i += 1) {
      await advance(10_000);
      if (pusher.connection.state === 'connecting') {
        pusher.simulateConnected();
        await flush();
      }
    }
    expect(times.length).toBeGreaterThanOrEqual(8);
    for (let i = 1; i < times.length; i += 1) expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(30_000);
  });

  it('keeps the 30 s when the app goes to the background and back, or the network flaps', async () => {
    const t = setup();
    t.authorize.mockRejectedValue(new Error('forbidden'));
    t.realtime.start();
    const pusher = FakePusher.last;
    pusher.simulateConnected();
    await flush();
    expect(pusher.connectCalls).toBe(1);

    t.appState.set('background');
    t.appState.set('active');
    t.netInfo.set(false);
    t.netInfo.set(true);
    expect(pusher.connectCalls).toBe(1);
    expect(t.realtime.status()).toBe('polling');
    await advance(34_999);
    expect(pusher.connectCalls).toBe(1);
    await advance(1);
    expect(pusher.connectCalls).toBe(2);
  });

  it('is live again once authorisation works', async () => {
    const t = setup();
    t.authorize.mockRejectedValueOnce(new Error('forbidden'));
    t.realtime.start();
    const pusher = FakePusher.last;
    pusher.simulateConnected();
    await flush();
    await advance(35_000);
    await goLive();
    expect(t.realtime.status()).toBe('live');
  });

  it('treats a 4009 error from the relay as a failed authorisation (35 s with random 0.5)', async () => {
    const t = setup();
    t.realtime.start();
    const pusher = FakePusher.last;
    pusher.autoAcknowledge = false;
    pusher.simulateConnected();
    await flush();
    pusher.connection.emit('error', { type: 'PusherError', data: { code: 4009, message: 'unauthorised' } });
    await flush();
    expect(t.realtime.status()).toBe('polling');
    expect(pusher.disconnectCalls).toBe(1);
    await advance(34_999);
    expect(pusher.connectCalls).toBe(1);
    await advance(1);
    expect(pusher.connectCalls).toBe(2);
  });

  it('treats any relay error between "connected" and the subscription as a failed authorisation', async () => {
    const t = setup();
    t.realtime.start();
    const pusher = FakePusher.last;
    pusher.autoAcknowledge = false;
    pusher.simulateConnected();
    await flush();
    pusher.connection.emit('error', { type: 'PusherError', data: { code: null, message: 'Invalid signature' } });
    await flush();
    expect(t.realtime.status()).toBe('polling');
    await advance(34_999);
    expect(pusher.connectCalls).toBe(1);
    await advance(1);
    expect(pusher.connectCalls).toBe(2);
  });

  it('ignores transport errors and other relay errors on a live socket', async () => {
    const t = setup();
    t.realtime.start();
    const pusher = FakePusher.last;
    pusher.autoAcknowledge = false;
    pusher.simulateConnected();
    await flush();
    pusher.connection.emit('error', { type: 'WebSocketError', error: {} });
    expect(t.realtime.status()).toBe('connecting');
    pusher.channel().acknowledge();
    expect(t.realtime.status()).toBe('live');
    pusher.connection.emit('error', { type: 'PusherError', data: { code: 4200, message: 'reconnect' } });
    expect(t.realtime.status()).toBe('live');
    expect(pusher.disconnectCalls).toBe(0);
  });

  it('keeps polling while it cannot subscribe', async () => {
    const t = setup();
    t.authorize.mockRejectedValue(new Error('forbidden'));
    t.realtime.start();
    FakePusher.last.simulateConnected();
    await flush();
    await advance(2 * 60_000);
    expect(t.fetchPulse.mock.calls.length).toBeGreaterThanOrEqual(4);
  });
});

describe('network changes', () => {
  it('does not try to connect while the phone is offline, and does at once when it is back', async () => {
    const t = setup();
    t.realtime.start();
    const pusher = FakePusher.last;
    pusher.simulateUnavailable();
    await flush();
    t.netInfo.set(false);
    await advance(10 * 60_000);
    expect(pusher.connectCalls).toBe(1);
    t.netInfo.set(true);
    expect(pusher.connectCalls).toBe(2);
    expect(t.realtime.status()).toBe('connecting');
  });

  it('does not wait out a long backoff once the network is back', async () => {
    const t = setup();
    t.realtime.start();
    const pusher = FakePusher.last;
    for (const delay of [1_500, 3_000, 6_000, 12_000]) {
      pusher.simulateUnavailable();
      await flush();
      await advance(delay);
    }
    pusher.simulateUnavailable();
    await flush();
    expect(pusher.connectCalls).toBe(5);
    t.netInfo.set(false);
    t.netInfo.set(true);
    expect(pusher.connectCalls).toBe(6);
  });

  it('runs one pulse when the network returns', async () => {
    const t = setup({ config: { ...baseConfig, socket: false } });
    t.realtime.start();
    await flush();
    t.netInfo.set(false);
    t.netInfo.set(true);
    expect(t.fetchPulse).toHaveBeenCalledTimes(2);
  });

  it('does not tear down a live socket because the phone reports offline', async () => {
    const t = setup();
    t.realtime.start();
    await goLive();
    t.netInfo.set(false);
    expect(t.realtime.status()).toBe('live');
    expect(FakePusher.last.disconnectCalls).toBe(0);
    t.netInfo.set(true);
    expect(t.fetchPulse.mock.calls.length).toBeLessThanOrEqual(1);
    expect(t.realtime.status()).toBe('live');
  });

  it('treats an unknown connection state as online', async () => {
    const t = setup();
    t.realtime.start();
    t.netInfo.set(null);
    expect(FakePusher.last.connectCalls).toBe(1);
    FakePusher.last.simulateUnavailable();
    await flush();
    await advance(1_500);
    expect(FakePusher.last.connectCalls).toBe(2);
  });

  it('resets the backoff on a new foreground', async () => {
    const t = setup();
    t.realtime.start();
    const pusher = FakePusher.last;
    for (const delay of [1_500, 3_000, 6_000]) {
      pusher.simulateUnavailable();
      await flush();
      await advance(delay);
    }
    t.appState.set('background');
    t.appState.set('active');
    expect(pusher.connectCalls).toBe(5);
    pusher.simulateUnavailable();
    await flush();
    await advance(1_500);
    expect(pusher.connectCalls).toBe(6);
  });
});
