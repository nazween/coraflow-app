import { FakePusher } from '../testing/fakes';
import { advance, baseConfig, flush, setup } from '../testing/harness';
import type { ChangeNotice, PulseAnswer } from '../types';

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

const versionsOnly = { ...baseConfig, socket: false };

describe('versions switched off', () => {
  it('does nothing at all', async () => {
    const t = setup({ config: { ...baseConfig, versions: false } });
    const statuses: string[] = [];
    t.realtime.subscribeStatus((s) => statuses.push(s));
    t.realtime.start();
    await advance(10 * 60_000);
    t.appState.set('background');
    t.appState.set('active');
    await advance(10 * 60_000);
    expect(t.fetchPulse).not.toHaveBeenCalled();
    expect(FakePusher.instances).toHaveLength(0);
    expect(t.appState.addEventListener).not.toHaveBeenCalled();
    expect(t.netInfo.addEventListener).not.toHaveBeenCalled();
    expect(t.realtime.status()).toBe('off');
    expect(statuses).toEqual([]);
    expect(t.onNotices).not.toHaveBeenCalled();
  });

  it('does nothing before start()', async () => {
    const t = setup();
    await advance(60_000);
    expect(t.fetchPulse).not.toHaveBeenCalled();
    expect(FakePusher.instances).toHaveLength(0);
    expect(t.realtime.status()).toBe('off');
  });

  it('does nothing without a signed-in user', async () => {
    const t = setup({ userId: null });
    t.realtime.start();
    await advance(60_000);
    expect(t.fetchPulse).not.toHaveBeenCalled();
    expect(FakePusher.instances).toHaveLength(0);
    expect(t.realtime.status()).toBe('off');
  });
});

describe('versions only (socket switched off)', () => {
  it('runs the pulse at once, then every poll interval, and never opens a socket', async () => {
    const t = setup({ config: versionsOnly });
    t.realtime.start();
    expect(t.fetchPulse).toHaveBeenCalledTimes(1);
    expect(t.realtime.status()).toBe('polling');
    await flush();
    await advance(29_999);
    expect(t.fetchPulse).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(t.fetchPulse).toHaveBeenCalledTimes(2);
    await advance(30_000);
    expect(t.fetchPulse).toHaveBeenCalledTimes(3);
    expect(FakePusher.instances).toHaveLength(0);
  });

  it('varies the interval by 20 % either way', async () => {
    const early = setup({ config: versionsOnly, random: () => 0 });
    early.realtime.start();
    await flush();
    await advance(23_999);
    expect(early.fetchPulse).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(early.fetchPulse).toHaveBeenCalledTimes(2);
    early.realtime.stop();

    const late = setup({ config: versionsOnly, random: () => 0.999999 });
    late.realtime.start();
    await flush();
    await advance(35_999);
    expect(late.fetchPulse).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(late.fetchPulse).toHaveBeenCalledTimes(2);
  });

  it('uses poll_seconds from the last pulse answer, over the config value', async () => {
    const t = setup({ config: versionsOnly });
    t.fetchPulse.mockResolvedValue({ versions: {}, wide: [], poll_seconds: 60 });
    t.realtime.start();
    await flush();
    await advance(59_999);
    expect(t.fetchPulse).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(t.fetchPulse).toHaveBeenCalledTimes(2);
    // The next answer changes it again.
    t.fetchPulse.mockResolvedValue({ versions: {}, wide: [], poll_seconds: 15 });
    await advance(60_000);
    await flush();
    expect(t.fetchPulse).toHaveBeenCalledTimes(3);
    await advance(15_000);
    expect(t.fetchPulse).toHaveBeenCalledTimes(4);
  });

  it('lets a new poll interval from the settings replace the one from the pulse', async () => {
    const t = setup({ config: versionsOnly });
    t.fetchPulse.mockResolvedValue({ versions: {}, wide: [], poll_seconds: 60 });
    t.realtime.start();
    await flush();
    t.realtime.updateConfig({ ...versionsOnly, pollSeconds: 20 });
    t.fetchPulse.mockResolvedValue({ versions: {}, wide: [] });
    await advance(60_000);
    expect(t.fetchPulse).toHaveBeenCalledTimes(2);
    await flush();
    // The answer named no interval, so the settings value (20 s) is in force.
    await advance(20_000);
    expect(t.fetchPulse).toHaveBeenCalledTimes(3);
  });

  it('keeps polling after a failed call and ignores the failure', async () => {
    const t = setup({ config: versionsOnly });
    t.fetchPulse.mockRejectedValue(new Error('offline'));
    t.realtime.start();
    await flush();
    await advance(30_000);
    await advance(30_000);
    expect(t.fetchPulse).toHaveBeenCalledTimes(3);
    expect(t.onError).not.toHaveBeenCalled();
    expect(t.onNotices).not.toHaveBeenCalled();
  });

  it('gives up on a call that never answers, aborts it, and polls again', async () => {
    const t = setup({ config: versionsOnly });
    t.fetchPulse.mockImplementation(() => new Promise(() => {}));
    t.realtime.start();
    const signal = t.fetchPulse.mock.calls[0][0];
    expect(signal.aborted).toBe(false);
    await advance(19_999);
    expect(signal.aborted).toBe(false);
    await advance(1);
    expect(signal.aborted).toBe(true);
    // 30 s after the call was given up.
    await advance(29_999);
    expect(t.fetchPulse).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(t.fetchPulse).toHaveBeenCalledTimes(2);
  });

  it('never runs two calls at once', async () => {
    const t = setup({ config: versionsOnly });
    t.fetchPulse.mockImplementation(() => new Promise(() => {}));
    t.realtime.start();
    t.appState.set('background');
    t.appState.set('active');
    expect(t.fetchPulse).toHaveBeenCalledTimes(1);
  });

  it('survives a pulse function that throws at once', async () => {
    const t = setup({ config: versionsOnly });
    t.fetchPulse.mockImplementation(() => {
      throw new Error('boom');
    });
    t.realtime.start();
    await flush();
    await advance(30_000);
    expect(t.fetchPulse).toHaveBeenCalledTimes(2);
  });
});

describe('foreground and background', () => {
  it('does not start in the background, and starts at once on the first foreground', async () => {
    const t = setup({ config: versionsOnly });
    t.appState.set('background');
    t.realtime.start();
    await advance(5 * 60_000);
    expect(t.fetchPulse).not.toHaveBeenCalled();
    expect(t.realtime.status()).toBe('off');
    t.appState.set('active');
    expect(t.fetchPulse).toHaveBeenCalledTimes(1);
    expect(t.realtime.status()).toBe('polling');
  });

  it('stops the timer in the background and pulses once on each return to the foreground', async () => {
    const t = setup({ config: versionsOnly });
    t.realtime.start();
    await flush();
    t.appState.set('background');
    expect(t.realtime.status()).toBe('off');
    await advance(5 * 60_000);
    expect(t.fetchPulse).toHaveBeenCalledTimes(1);
    t.appState.set('active');
    expect(t.fetchPulse).toHaveBeenCalledTimes(2);
    await flush();
    t.appState.set('background');
    t.appState.set('active');
    expect(t.fetchPulse).toHaveBeenCalledTimes(3);
  });

  it('leaves everything as it is while the app is only inactive', async () => {
    const t = setup({ config: versionsOnly });
    t.realtime.start();
    await flush();
    t.appState.set('inactive');
    expect(t.realtime.status()).toBe('polling');
    await advance(30_000);
    expect(t.fetchPulse).toHaveBeenCalledTimes(2);
    t.appState.set('active');
    // Never left the foreground, so no extra pulse.
    expect(t.fetchPulse).toHaveBeenCalledTimes(2);
  });

  it('reads the state at start from AppState.currentState', async () => {
    const t = setup({ config: versionsOnly });
    t.appState.set('inactive');
    t.realtime.start();
    expect(t.fetchPulse).not.toHaveBeenCalled();
    t.appState.set('active');
    expect(t.fetchPulse).toHaveBeenCalledTimes(1);
  });
});

describe('pulse answers', () => {
  const answer = (over: Partial<PulseAnswer> = {}): PulseAnswer => ({
    versions: { feed: 5, exit_pass: 7 },
    wide: ['feed'],
    poll_seconds: 30,
    ...over,
  });
  const delivered = (t: ReturnType<typeof setup>): ChangeNotice[][] => t.onNotices.mock.calls.map((c) => c[0]);

  it('turns a higher version into a synthetic notice: 3 s spread, 30 s for a wide module', async () => {
    const t = setup({ config: versionsOnly });
    t.fetchPulse.mockResolvedValue(answer());
    t.realtime.start();
    await flush();
    // random 0.5: half of each spread.
    await advance(1_499);
    expect(t.onNotices).not.toHaveBeenCalled();
    await advance(1);
    expect(delivered(t)).toEqual([
      [{ module: 'exit_pass', entity: '*', id: null, action: 'changed', version: 7, spread: 3 }],
    ]);
    await advance(13_499);
    expect(t.onNotices).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(delivered(t)[1]).toEqual([
      { module: 'feed', entity: '*', id: null, action: 'changed', version: 5, spread: 30 },
    ]);
  });

  it('delivers nothing for equal or lower values on later pulses', async () => {
    const t = setup({ config: versionsOnly });
    t.fetchPulse.mockResolvedValue(answer());
    t.realtime.start();
    await flush();
    await advance(15_000);
    expect(t.onNotices).toHaveBeenCalledTimes(2);
    // The same answer again, then a lower one.
    await advance(30_000);
    await advance(30_000);
    t.fetchPulse.mockResolvedValue(answer({ versions: { feed: 3, exit_pass: 7 } }));
    await advance(30_000);
    await advance(60_000);
    expect(t.fetchPulse.mock.calls.length).toBeGreaterThanOrEqual(4);
    expect(t.onNotices).toHaveBeenCalledTimes(2);
  });

  it('delivers a module again when its version rises', async () => {
    const t = setup({ config: versionsOnly });
    t.fetchPulse.mockResolvedValue(answer({ versions: { exit_pass: 7 }, wide: [] }));
    t.realtime.start();
    await flush();
    await advance(3_000);
    expect(t.onNotices).toHaveBeenCalledTimes(1);
    t.fetchPulse.mockResolvedValue(answer({ versions: { exit_pass: 9 }, wide: [] }));
    await advance(30_000);
    await advance(3_000);
    expect(t.onNotices).toHaveBeenCalledTimes(2);
    expect(delivered(t)[1][0].version).toBe(9);
  });

  it('copes with an empty answer in the PHP array form', async () => {
    const t = setup({ config: versionsOnly });
    t.fetchPulse.mockResolvedValue({ versions: [], wide: [], poll_seconds: 30 } as unknown as PulseAnswer);
    t.realtime.start();
    await flush();
    await advance(60_000);
    expect(t.onNotices).not.toHaveBeenCalled();
    expect(t.fetchPulse.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('ignores an answer that is not an object', async () => {
    const t = setup({ config: versionsOnly });
    t.fetchPulse.mockResolvedValue(null as unknown as PulseAnswer);
    t.realtime.start();
    await flush();
    await advance(60_000);
    expect(t.onNotices).not.toHaveBeenCalled();
  });
});

describe('onNotices', () => {
  it('reports an error thrown by the consumer and keeps delivering', async () => {
    const t = setup({ config: versionsOnly });
    t.onNotices.mockImplementationOnce(() => {
      throw new Error('consumer bug');
    });
    t.fetchPulse.mockResolvedValue({ versions: { exit_pass: 1 }, wide: [] });
    t.realtime.start();
    await flush();
    await advance(3_000);
    expect(t.onError).toHaveBeenCalledTimes(1);
    t.fetchPulse.mockResolvedValue({ versions: { exit_pass: 2 }, wide: [] });
    await advance(30_000);
    await advance(3_000);
    expect(t.onNotices).toHaveBeenCalledTimes(2);
  });
});
