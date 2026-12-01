import { act, renderHook } from '@testing-library/react-native';
import { AppState } from 'react-native';

import { useSkyClock, useSkyState } from '../useSkyState';

/** The instant for a Maldives clock time (UTC+5) on 23 November 2026. */
const at = (time: string) => new Date(`2026-11-23T${time}+05:00`);

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('useSkyState', () => {
  it.each([
    ['06:00:00', 'morning'],
    ['12:00:00', 'midday'],
    ['19:00:00', 'evening'],
    ['05:29:59', 'evening'],
    ['05:30:00', 'morning'],
    ['10:59:59', 'morning'],
    ['11:00:00', 'midday'],
    ['16:59:59', 'midday'],
    ['17:00:00', 'evening'],
  ])('at %s Maldives time it is %s', async (clock, expected) => {
    jest.setSystemTime(at(clock));
    const { result } = await renderHook(() => useSkyState());
    expect(result.current).toBe(expected);
  });

  it('looks again at the start of every minute and moves on when the day does', async () => {
    jest.setSystemTime(at('10:59:30'));
    const { result } = await renderHook(() => useSkyState());
    expect(result.current).toBe('morning');
    await act(async () => {
      jest.advanceTimersByTime(20_000);
    });
    expect(result.current).toBe('morning');
    await act(async () => {
      jest.advanceTimersByTime(11_000);
    });
    expect(result.current).toBe('midday');
    // It keeps going: the next boundary, at 17:00, is picked up too.
    await act(async () => {
      jest.advanceTimersByTime(6 * 60 * 60_000);
    });
    expect(result.current).toBe('evening');
  });

  it('notices a phone clock that was set to another time, within a minute', async () => {
    jest.setSystemTime(at('08:00:00'));
    const { result } = await renderHook(() => useSkyState());
    expect(result.current).toBe('morning');
    jest.setSystemTime(at('19:00:10'));
    expect(result.current).toBe('morning');
    await act(async () => {
      jest.advanceTimersByTime(61_000);
    });
    expect(result.current).toBe('evening');
  });

  it('looks again at once when the app returns to the foreground', async () => {
    let onChange: ((state: string) => void) | undefined;
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, listener: (state: string) => void) => {
      onChange = listener;
      return { remove: jest.fn() };
    }) as never);
    jest.setSystemTime(at('08:00:00'));
    const { result } = await renderHook(() => useSkyState());
    expect(result.current).toBe('morning');

    jest.setSystemTime(at('13:00:00'));
    await act(async () => {
      onChange?.('background');
    });
    expect(result.current).toBe('morning');
    await act(async () => {
      onChange?.('active');
    });
    expect(result.current).toBe('midday');
  });

  it('stops its timer and its listener when it is unmounted', async () => {
    const remove = jest.fn();
    jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove } as never);
    jest.setSystemTime(at('06:00:00'));
    const set = jest.spyOn(globalThis, 'setTimeout');
    const clear = jest.spyOn(globalThis, 'clearTimeout');
    const { unmount } = await renderHook(() => useSkyState());
    // The next look is a moment after the next minute starts: 60 s and 25 ms away.
    const call = set.mock.calls.findIndex(([, delay]) => delay === 60_025);
    expect(call).toBeGreaterThanOrEqual(0);
    const handle = set.mock.results[call].value;
    await unmount();
    expect(clear).toHaveBeenCalledWith(handle);
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('does nothing in the background when it is switched off', async () => {
    const add = jest.spyOn(AppState, 'addEventListener');
    jest.setSystemTime(at('06:00:00'));
    const set = jest.spyOn(globalThis, 'setTimeout');
    const { result } = await renderHook(() => useSkyState(false));
    expect(result.current).toBe('morning');
    expect(set.mock.calls.some(([, delay]) => delay === 60_025)).toBe(false);
    expect(add).not.toHaveBeenCalled();
  });
});

describe('useSkyClock', () => {
  it('answers with the clock, and keeps the same Date while the minute has not changed', async () => {
    jest.setSystemTime(at('06:00:05'));
    const { result } = await renderHook(() => useSkyClock());
    const first = result.current;
    expect(first.getTime()).toBe(at('06:00:05').getTime());
    await act(async () => {
      jest.advanceTimersByTime(60_000);
    });
    expect(result.current).not.toBe(first);
    expect(Math.floor(result.current.getTime() / 60_000)).toBe(Math.floor(at('06:01:05').getTime() / 60_000));
  });
});
