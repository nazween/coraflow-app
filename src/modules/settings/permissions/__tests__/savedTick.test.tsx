/**
 * The save status of a switch or role row: the spinner shows for at least 500 ms (the theme's count-up duration) before the
 * "Saved" tick, so a fast save does not flash, while the answer itself is handed back at once.
 */
import { act, renderHook } from '@testing-library/react-native';

import { duration } from '@/ui/theme';

import { SAVED_TICK_MS, SAVING_MIN_MS, useSaveStatus } from '../components/SavedTick';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('useSaveStatus', () => {
  it('holds the spinner for the minimum, then shows the tick, then goes quiet', async () => {
    expect(SAVING_MIN_MS).toBe(duration.countUp);
    const { result } = await renderHook(() => useSaveStatus());

    let answer: unknown;
    await act(async () => {
      answer = await result.current.run(async () => 'done');
    });
    expect(answer).toEqual({ ok: true, value: 'done' });
    expect(result.current.status).toBe('saving');

    await act(async () => {
      jest.advanceTimersByTime(SAVING_MIN_MS);
    });
    expect(result.current.status).toBe('saved');

    await act(async () => {
      jest.advanceTimersByTime(SAVED_TICK_MS);
    });
    expect(result.current.status).toBe('idle');
  });

  it('goes back to quiet at once when the save fails', async () => {
    const { result } = await renderHook(() => useSaveStatus());

    let answer: { ok: boolean } | undefined;
    await act(async () => {
      answer = await result.current.run(async () => {
        throw new Error('no');
      });
    });
    expect(answer?.ok).toBe(false);
    expect(result.current.status).toBe('idle');
  });
});
