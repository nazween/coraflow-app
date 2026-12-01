/**
 * The phone's clock for a test: set to a time of `TODAY` in Maldives, and still running from there. The app reads the clock through
 * `Date.now` (`nowMvt`), so a screen that opens at "now" opens at a known time. The clock is moved, not frozen: the outbox waits by
 * the same clock (a retry after a lost answer), so time has to go on. Tests only.
 */
import { toEpochMs } from '@/features/datetime';

import { TODAY } from './fixtures';

/** The clock as it really is, taken before any test could replace it. */
const realNow = Date.now.bind(Date);
let spy: jest.SpyInstance | null = null;

/** Puts the clock at `hhmm` (default "14:05") on TODAY. Call it before the screen is opened. */
export function setClock(hhmm = '14:05'): void {
  restoreClock();
  const shift = toEpochMs(`${TODAY}T${hhmm}:00`) - realNow();
  spy = jest.spyOn(Date, 'now').mockImplementation(() => realNow() + shift);
}

/** Gives the clock back. Call it after each test. */
export function restoreClock(): void {
  spy?.mockRestore();
  spy = null;
}
