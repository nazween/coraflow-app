/**
 * Shared setup of the manager tests. Each test file mocks the pusher-js client itself (jest.mock is hoisted per
 * file), then builds a manager here with fake dependencies and a fixed random value of 0.5, which makes every
 * jittered delay its middle value:
 *   poll interval 30 s, catch-up pulses 15 s, reconnect 1.5 s / 3 s / 6 s / 12 s / 24 s / 45 s, auth retry 35 s,
 *   merge window = half the spread.
 */
import { createRealtime } from '../manager';
import type { ChannelAuthorization, PulseAnswer, RealtimeConfig, RealtimeDeps } from '../types';
import { FakePusher, createFakeAppState, createFakeNetInfo } from './fakes';

export const baseConfig: RealtimeConfig = {
  versions: true,
  socket: true,
  scheme: 'https',
  host: 'relay.example.test',
  port: 443,
  key: 'test-app-key',
  pollSeconds: 30,
};

export const TEST_USER_ID = 42;
export const CHANNEL = 'private-user.42';

export function setup(over: Partial<RealtimeDeps> = {}) {
  const appState = createFakeAppState('active');
  const netInfo = createFakeNetInfo();
  const authorize = jest.fn(
    async (_socketId: string, _channelName: string): Promise<ChannelAuthorization> => ({ auth: 'test-key:signature' }),
  );
  const fetchPulse = jest.fn(
    async (_signal: AbortSignal): Promise<PulseAnswer> => ({ versions: {}, wide: [], poll_seconds: 30 }),
  );
  const onNotices = jest.fn();
  const onError = jest.fn();
  const realtime = createRealtime({
    config: baseConfig,
    userId: TEST_USER_ID,
    authorize,
    fetchPulse,
    onNotices,
    appState,
    netInfo,
    random: () => 0.5,
    onError,
    ...over,
  });
  return { realtime, appState, netInfo, authorize, fetchPulse, onNotices, onError };
}

/** Lets pending promise callbacks run (fake timers do not touch the microtask queue). */
export const flush = (): Promise<void> => jest.advanceTimersByTimeAsync(0);

export const advance = (ms: number): Promise<void> => jest.advanceTimersByTimeAsync(ms);

/** The transport comes up and the server accepts the subscription: the manager is live. */
export async function goLive(pusher: FakePusher = FakePusher.last): Promise<void> {
  pusher.simulateConnected();
  await flush();
}

export function changeEvent(
  notices: { module: string; entity: string; id: number | string | null; action: string }[],
  version: number,
  spread?: number,
) {
  return { version, spread, notices };
}
