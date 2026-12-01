import { act, renderHook } from '@testing-library/react-native';

import { resetPushStateForTests } from '../state';
import { getPushStatus, setPushStatus, subscribePushStatus, usePushStatus } from '../status';

beforeEach(() => {
  resetPushStateForTests();
});

describe('push status store', () => {
  it('starts as unknown', () => {
    expect(getPushStatus()).toBe('unknown');
  });

  it('tells subscribers once per change and never for the same value', () => {
    const listener = jest.fn();
    const off = subscribePushStatus(listener);

    setPushStatus('registering');
    setPushStatus('registering');
    setPushStatus('denied');
    off();
    setPushStatus('registered');

    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('keeps notifying the others when one listener throws', () => {
    const good = jest.fn();
    const offBad = subscribePushStatus(() => {
      throw new Error('broken listener');
    });
    const offGood = subscribePushStatus(good);

    setPushStatus('failed');

    expect(good).toHaveBeenCalledTimes(1);
    offBad();
    offGood();
  });

  it('usePushStatus re-renders with the new status', async () => {
    const { result } = await renderHook(() => usePushStatus());
    expect(result.current).toBe('unknown');

    await act(async () => {
      setPushStatus('denied');
    });

    expect(result.current).toBe('denied');
  });
});
