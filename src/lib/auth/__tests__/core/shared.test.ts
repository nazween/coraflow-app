import { stored } from '@/lib/storage';

import {
  DEFAULT_SHARED_IDLE_HOURS,
  isIdleExpired,
  isPhoneSharedMode,
  isSessionShared,
  isSharedDevice,
  loadSharedMode,
  resetSharedForTests,
  setSessionShared,
  setSharedMode,
  sharedIdleLimitMs,
  subscribeShared,
} from '../../shared';

const HOUR = 3_600_000;

beforeEach(() => {
  resetSharedForTests();
});

describe('isSharedDevice', () => {
  it('is false on a fresh phone', () => {
    expect(isSharedDevice()).toBe(false);
  });

  it('is true when the person switched the phone to shared mode, and it survives a restart', async () => {
    await setSharedMode(true);
    expect(isSharedDevice()).toBe(true);
    expect(isPhoneSharedMode()).toBe(true);
    expect(await stored.sharedMode.get()).toBe(true);

    resetSharedForTests(); // a new launch: memory is empty
    expect(isSharedDevice()).toBe(false);
    expect(await loadSharedMode()).toBe(true);
    expect(isSharedDevice()).toBe(true);
  });

  it('is true when the session token is shared (the security account), without touching the phone setting', () => {
    setSessionShared(true);

    expect(isSharedDevice()).toBe(true);
    expect(isSessionShared()).toBe(true);
    expect(isPhoneSharedMode()).toBe(false);
  });

  it('stays true while either reason holds', async () => {
    await setSharedMode(true);
    setSessionShared(true);
    setSessionShared(false);
    expect(isSharedDevice()).toBe(true);

    await setSharedMode(false);
    expect(isSharedDevice()).toBe(false);
  });

  it('a switch made while the setting is still being read wins over the old value', async () => {
    await stored.sharedMode.set(true);
    const loading = loadSharedMode();
    await setSharedMode(false);

    await loading;

    expect(isSharedDevice()).toBe(false);
  });

  it('tells listeners only when the answer changes', async () => {
    const seen: boolean[] = [];
    const stop = subscribeShared((shared) => seen.push(shared));

    setSessionShared(true);
    setSessionShared(true);
    await setSharedMode(true); // already shared through the session: no change
    setSessionShared(false); // still shared through the phone
    await setSharedMode(false);
    stop();
    await setSharedMode(true);

    expect(seen).toEqual([true, false]);
  });

  it('a listener that throws does not stop the others', () => {
    const seen: boolean[] = [];
    subscribeShared(() => {
      throw new Error('bug');
    });
    subscribeShared((shared) => seen.push(shared));

    setSessionShared(true);

    expect(seen).toEqual([true]);
  });
});

describe('the idle rule', () => {
  it('uses 12 hours when settings say nothing', () => {
    expect(DEFAULT_SHARED_IDLE_HOURS).toBe(12);
    expect(sharedIdleLimitMs()).toBe(12 * HOUR);
    expect(sharedIdleLimitMs(null)).toBe(12 * HOUR);
  });

  it('uses the hours from settings when they are a positive number', () => {
    expect(sharedIdleLimitMs(4)).toBe(4 * HOUR);
    expect(sharedIdleLimitMs(0.5)).toBe(HOUR / 2);
  });

  it.each([0, -3, Number.NaN, Number.POSITIVE_INFINITY])('ignores %s from settings', (hours) => {
    expect(sharedIdleLimitMs(hours)).toBe(12 * HOUR);
  });

  const NOW = 1_800_000_000_000;
  it.each([
    ['11 h 59 min idle', NOW - (12 * HOUR - 60_000), false],
    ['exactly 12 h idle', NOW - 12 * HOUR, true],
    ['a day idle', NOW - 24 * HOUR, true],
    ['an unknown last use', null, false],
    ['a clock that went backwards', NOW + HOUR, false],
  ])('%s', (_name, since, expected) => {
    expect(isIdleExpired({ now: NOW, since, limitMs: 12 * HOUR })).toBe(expected);
  });
});
