import type { Timers } from '../types';

export interface ManualClock {
  /** The fake "now", in epoch milliseconds. */
  now(): number;
  /** Timer functions to pass to `createOutbox({ timers })`. Nothing fires until `advance` is called. */
  timers: Timers;
  /** Moves time forward and runs the timers that fall due, oldest first. */
  advance(ms: number): void;
  /** How many timers are waiting. */
  waiting(): number;
}

/**
 * A fake clock with its own timers, so tests of the outbox never wait and never depend on the real clock.
 * (Jest's fake timers would also work; this one keeps `now` and the timers in one place.)
 */
export function createManualClock(start = 1_700_000_000_000): ManualClock {
  let current = start;
  let sequence = 0;
  const waiting = new Map<number, { at: number; fn: () => void }>();

  return {
    now: () => current,
    timers: {
      set(fn, ms) {
        sequence += 1;
        waiting.set(sequence, { at: current + ms, fn });
        return sequence;
      },
      clear(handle) {
        waiting.delete(handle as number);
      },
    },
    advance(ms) {
      const target = current + ms;
      for (;;) {
        let nextId: number | null = null;
        for (const [id, timer] of waiting) {
          if (timer.at <= target && (nextId === null || timer.at < (waiting.get(nextId) as { at: number }).at)) {
            nextId = id;
          }
        }
        if (nextId === null) break;
        const timer = waiting.get(nextId) as { at: number; fn: () => void };
        waiting.delete(nextId);
        current = Math.max(current, timer.at);
        timer.fn();
      }
      current = target;
    },
    waiting: () => waiting.size,
  };
}
