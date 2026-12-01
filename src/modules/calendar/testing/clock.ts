/**
 * Pins "today" for a test: Sunday 22 November 2026, 10:00 in Maldives. Only `Date` is faked (it starts there and keeps running); timers, promises and animation
 * frames keep running, so `waitFor` and the outbox work as in any other test. Call it in `beforeEach`, and `unpinToday` in `afterEach`.
 */
export const TEST_TODAY = '2026-11-22';

export function pinToday(): void {
  jest.useFakeTimers({
    now: new Date('2026-11-22T10:00:00+05:00'),
    // The clock starts there and then runs on in real time, so the outbox's retry waits still end.
    advanceTimers: true,
    doNotFake: [
      'nextTick',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
      'queueMicrotask',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'performance',
      'hrtime',
    ],
  });
}

export function unpinToday(): void {
  jest.useRealTimers();
}
