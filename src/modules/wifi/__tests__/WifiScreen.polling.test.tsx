/**
 * When the WiFi screen asks the server again (acceptance 5 and 7): every 60 s while it is in front, every 5 s for at most
 * 2 minutes while a reset is being applied, never in the background, and not at the fast rate once the reset has landed. The
 * rule itself is a pure function; the timers run on fake time.
 */
import { act, screen } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';

import { PENDING_REFRESH_MS, PENDING_WINDOW_MS, REFRESH_MS } from '../constants';
import { openWifi } from '../testing/open';
import { pollInterval } from '../useWifi';

jest.mock('../copy', () => ({ copyText: jest.fn() }));
// The spinner turns for ever on the fake clock: minutes of fake time would cost a frame every 16 ms. It is not under test here.
jest.mock('@/ui/primitives/Spinner', () => ({ Spinner: () => null }));

const FAKE: Parameters<typeof jest.useFakeTimers>[0] = {
  doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
  advanceTimers: true,
};

beforeEach(() => {
  resetNetMonitor();
  jest.useFakeTimers(FAKE);
});

afterEach(() => {
  jest.useRealTimers();
});

const advance = async (ms: number) => {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
};

describe('the rule', () => {
  it('is 60 s while the screen is visible, 5 s while a reset is applied, and never when it is not visible', () => {
    expect(REFRESH_MS).toBe(60_000);
    expect(PENDING_REFRESH_MS).toBe(5_000);
    expect(PENDING_WINDOW_MS).toBe(120_000);

    const visible = { visible: true, waitExpired: false };
    expect(pollInterval({ status: 'active' }, visible)).toBe(60_000);
    expect(pollInterval({ status: 'none' }, visible)).toBe(60_000);
    expect(pollInterval({ status: 'failed' }, visible)).toBe(60_000);
    expect(pollInterval({ status: 'pending_sync' }, visible)).toBe(5_000);
    expect(pollInterval(undefined, visible)).toBe(60_000);
  });

  it('falls back to 60 s once the 2 minute window has passed', () => {
    expect(pollInterval({ status: 'pending_sync' }, { visible: true, waitExpired: true })).toBe(60_000);
  });

  it('is off while the screen is not in front or the app is in the background, whatever the status', () => {
    for (const status of ['active', 'pending_sync', 'none', 'failed'] as const) {
      expect(pollInterval({ status }, { visible: false, waitExpired: false })).toBe(false);
    }
    expect(pollInterval(undefined, { visible: false, waitExpired: false })).toBe(false);
  });
});

describe('on the screen', () => {
  it('asks again about once a minute while it is in front', async () => {
    const { server } = await openWifi();
    await screen.findByText('2 of 2 in use');
    const reads = () => server.requests('GET /wifi').length;
    expect(reads()).toBe(1);

    await advance(29_000);
    expect(reads()).toBe(1);

    await advance(32_000);
    expect(reads()).toBe(2);

    await advance(60_000);
    expect(reads()).toBe(3);
  });

  it('asks every 5 seconds while a reset is applied, and shows the new code when it lands', async () => {
    const { server, portal } = await openWifi({ portal: { status: 'pending_sync' } });
    await screen.findByText('Updating your WiFi code…');
    const reads = () => server.requests('GET /wifi').length;
    expect(reads()).toBe(1);

    await advance(5_500);
    expect(reads()).toBe(2);
    await advance(5_000);
    expect(reads()).toBe(3);

    portal.applyReset();
    await advance(5_000);

    expect(await screen.findByText('lagoon')).toBeTruthy();
    expect(screen.queryByText('Updating your WiFi code…')).toBeNull();
  });

  it('stops the fast checks when the reset has landed: the next one is a minute away', async () => {
    const { server, portal } = await openWifi({ portal: { status: 'pending_sync' } });
    await screen.findByText('Updating your WiFi code…');
    const reads = () => server.requests('GET /wifi').length;

    portal.applyReset();
    await advance(5_500);
    await screen.findByText('lagoon');
    const landed = reads();

    await advance(40_000);
    expect(reads()).toBe(landed);

    await advance(25_000);
    expect(reads()).toBe(landed + 1);
  });

  it('stops asking every 5 seconds after 2 minutes, says it is taking longer, and goes on once a minute', async () => {
    const { server } = await openWifi({ portal: { status: 'pending_sync' } });
    await screen.findByText('Updating your WiFi code…');
    const reads = () => server.requests('GET /wifi').length;
    expect(screen.getByText('Usually under a minute. Your old code works until then.')).toBeTruthy();

    await advance(PENDING_WINDOW_MS + 2_000);

    // 24 fast checks fit in the window; a few more are never made.
    expect(reads()).toBeGreaterThanOrEqual(23);
    expect(reads()).toBeLessThanOrEqual(27);
    expect(
      screen.getByText('This is taking longer than usual. Your old code still works. Pull down to check again.'),
    ).toBeTruthy();
    expect(screen.queryByText('Usually under a minute. Your old code works until then.')).toBeNull();
    // Still "updating": the server has not said otherwise.
    expect(screen.getByText('Updating your WiFi code…')).toBeTruthy();

    const atExpiry = reads();
    await advance(30_000);
    expect(reads()).toBeLessThanOrEqual(atExpiry + 1);
    await advance(60_000);
    expect(reads()).toBeLessThanOrEqual(atExpiry + 3);
    expect(reads()).toBeGreaterThan(atExpiry);
  });

  it('never asks while the app is in the background', async () => {
    const { app, server } = await openWifi({ portal: { status: 'pending_sync' } });
    await screen.findByText('Updating your WiFi code…');
    await app.appState.set('background');
    const before = server.requests('GET /wifi').length;

    await advance(5 * 60_000);

    expect(server.requests('GET /wifi')).toHaveLength(before);
  });
});
