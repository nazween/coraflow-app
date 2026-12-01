/**
 * Y-APP-07: My rooms left open across the 16:00 opening of the evening. The answer said "Evening service opens at 16:00", and nothing read
 * the rooms again, so the evening buttons stayed off until a pull to refresh. The screen now reads the rooms again just after the moment
 * the window is known to change, and again every half minute (for ten minutes at most) while the reads do not move it.
 */
import React from 'react';
import { act, configure, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';

import { MyRoomsScreen } from '../rooms/MyRoomsScreen';
import { serviceTiming } from '../rooms/hooks';
import { openHk, quietNativeBits, resetHkState } from '../rooms/testing/open';
import { TEST_DATE, service } from '../rooms/testing/portal';

configure({ asyncUtilTimeout: 6000 });

const original = { ...serviceTiming };

beforeEach(() => {
  // Odd waits, so that no other timer of the screen can be taken for the boundary timer.
  serviceTiming.graceMs = 7_777;
  serviceTiming.retryMs = 31_111;
  resetNetMonitor();
  resetHkState();
  quietNativeBits();
});
afterEach(() => {
  Object.assign(serviceTiming, original);
  jest.restoreAllMocks();
});

const GET_ROOMS = 'GET /housekeeping/rooms';

/** The timers the screen set for a wait of this many milliseconds. */
function timersFor(spy: jest.SpyInstance, ms: number): (() => void)[] {
  return spy.mock.calls.filter(([, wait]) => wait === ms).map(([callback]) => callback as () => void);
}

describe('the service window moves on while My rooms stays open', () => {
  it('reads the rooms again just after 16:00 and shows the evening open, without a pull', async () => {
    serviceTiming.now = () => Date.parse(`${TEST_DATE}T15:55:00+05:00`);
    const spy = jest.spyOn(globalThis, 'setTimeout');
    const { server, portal } = await openHk(<MyRoomsScreen />);
    await screen.findByTestId('hk-list');
    expect(server.requests(GET_ROOMS)).toHaveLength(1);

    await fireEvent.press(screen.getByRole('radio', { name: 'Evening' }));
    expect(await screen.findByTestId('hk-service-closed')).toHaveTextContent('Evening service opens at 16:00');

    // Five minutes to 16:00, and the grace the server's own clock needs: one timer, and a second one half a minute behind it.
    const wait = 5 * 60_000 + serviceTiming.graceMs;
    const first = timersFor(spy, wait);
    const second = timersFor(spy, wait + serviceTiming.retryMs);
    expect(first.length).toBeGreaterThanOrEqual(1);
    expect(second.length).toBeGreaterThanOrEqual(1);

    // 16:00 passes at the resort: the server now says the evening is open.
    portal.service = service({
      evening_open: true,
      slots: { morning: { open: true, reason: null }, evening: { open: true, reason: null } },
    });
    await act(async () => {
      first[first.length - 1]();
    });
    await waitFor(() => expect(server.requests(GET_ROOMS)).toHaveLength(2));
    await waitFor(() => expect(screen.queryByTestId('hk-service-closed')).toBeNull());
  });

  it('keeps reading every retry while the server still shows the old window (a phone clock ahead), for ten minutes at most', async () => {
    serviceTiming.now = () => Date.parse(`${TEST_DATE}T15:55:00+05:00`);
    const spy = jest.spyOn(globalThis, 'setTimeout');
    const { server } = await openHk(<MyRoomsScreen />);
    await screen.findByTestId('hk-list');
    expect(server.requests(GET_ROOMS)).toHaveLength(1);

    const wait = 5 * 60_000 + serviceTiming.graceMs;
    const retries = Math.floor(serviceTiming.retrySpanMs / serviceTiming.retryMs);
    expect(timersFor(spy, wait + retries * serviceTiming.retryMs).length).toBeGreaterThanOrEqual(1);
    expect(timersFor(spy, wait + (retries + 1) * serviceTiming.retryMs)).toHaveLength(0);

    // The first two reads come back with the same window (the server has not reached 16:00 yet): the third read is still made.
    for (const k of [0, 1, 2]) {
      const timers = timersFor(spy, wait + k * serviceTiming.retryMs);
      await act(async () => {
        timers[timers.length - 1]();
      });
      await waitFor(() => expect(server.requests(GET_ROOMS)).toHaveLength(k + 2));
    }
  });

  it('sets no timer for a service day that is already over, so an old cached answer does not wake the phone', async () => {
    serviceTiming.now = () => Date.parse(`${TEST_DATE}T23:59:59+05:00`) + 86_400_000;
    const spy = jest.spyOn(globalThis, 'setTimeout');
    await openHk(<MyRoomsScreen />);
    await screen.findByTestId('hk-list');
    const waits = spy.mock.calls.map(([, ms]) => ms as number);
    expect(waits.filter((ms) => ms % 1000 === 777 || ms % 1000 === 888)).toHaveLength(0);
  });
});
