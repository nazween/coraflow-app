import { act, renderHook } from '@testing-library/react-native';

import { useDebouncedCallback } from '../useDebouncedCallback';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const advance = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

describe('useDebouncedCallback', () => {
  it('runs once, with the last arguments, after the quiet time', async () => {
    const fn = jest.fn();
    const { result } = await renderHook(() => useDebouncedCallback(fn, 300));

    result.current('a');
    await advance(200);
    result.current('b');
    await advance(299);
    expect(fn).not.toHaveBeenCalled();
    expect(result.current.pending()).toBe(true);

    await advance(1);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith('b');
    expect(result.current.pending()).toBe(false);
  });

  it('keeps one identity and calls the newest function', async () => {
    const first = jest.fn();
    const second = jest.fn();
    const { result, rerender } = await renderHook(({ fn }: { fn: (x: number) => void }) => useDebouncedCallback(fn, 100), {
      initialProps: { fn: first },
    });
    const before = result.current;
    result.current(1);
    await rerender({ fn: second });
    expect(result.current).toBe(before);

    await advance(100);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith(1);
  });

  it('cancels a waiting call', async () => {
    const fn = jest.fn();
    const { result } = await renderHook(() => useDebouncedCallback(fn, 100));
    result.current();
    result.current.cancel();
    await advance(500);
    expect(fn).not.toHaveBeenCalled();
    expect(result.current.pending()).toBe(false);
  });

  it('flushes a waiting call at once, and does nothing when nothing waits', async () => {
    const fn = jest.fn();
    const { result } = await renderHook(() => useDebouncedCallback(fn, 100));
    result.current.flush();
    expect(fn).not.toHaveBeenCalled();

    result.current('x');
    result.current.flush();
    expect(fn).toHaveBeenCalledWith('x');
    await advance(500);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('drops a waiting call when the component goes away', async () => {
    const fn = jest.fn();
    const { result, unmount } = await renderHook(() => useDebouncedCallback(fn, 100));
    result.current('x');
    await unmount();
    await advance(500);
    expect(fn).not.toHaveBeenCalled();
  });

  it('runs a waiting call on unmount when asked to', async () => {
    const fn = jest.fn();
    const { result, unmount } = await renderHook(() => useDebouncedCallback(fn, 100, { flushOnUnmount: true }));
    result.current('x');
    await unmount();
    expect(fn).toHaveBeenCalledWith('x');
    await advance(500);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
