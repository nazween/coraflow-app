import { idKey, normaliseSpread } from './versions';
import type { ChangeNotice, Timers } from './types';

export interface BatcherDeps {
  /** Called once per window with the merged list. */
  deliver: (notices: ChangeNotice[]) => void;
  /** Like Math.random. */
  random: () => number;
  timers: Timers;
}

export interface Batcher {
  /** Queues accepted notices; each waits for a window of random(0, its spread) seconds. */
  add(notices: readonly ChangeNotice[]): void;
  /** Number of windows that are waiting. */
  readonly pending: number;
  /** Drops everything that is waiting, without delivering it. */
  cancel(): void;
}

interface Window {
  handle: unknown;
  notices: Map<string, ChangeNotice>;
}

function mergeKey(n: ChangeNotice): string {
  return JSON.stringify([n.module, n.entity, idKey(n.id)]);
}

/**
 * The merge window that spreads refetches over time (plan section 7). A notice carries a spread in seconds.
 * The first notice of a spread opens a window that closes after random(0, spread) seconds; notices that arrive
 * while it is open join it without restarting it; when it closes they are delivered once as one list, with
 * duplicates by module + entity + id removed (the one with the highest version stays, a later arrival wins a
 * tie).
 *
 * Notices with different spreads get separate windows. A pulse answer names a shared (wide) module with spread
 * 30 and the others with spread 3; putting them in one window would either delay the quick ones or let the wide
 * ones go out early, and the wide spread exists to keep several hundred phones off the host's connection limit.
 */
export function createBatcher(deps: BatcherDeps): Batcher {
  const windows = new Map<number, Window>();

  function close(spread: number): void {
    const window = windows.get(spread);
    if (!window) return;
    windows.delete(spread);
    deps.deliver([...window.notices.values()]);
  }

  return {
    add(notices) {
      for (const notice of notices) {
        const spread = normaliseSpread(notice.spread);
        let window = windows.get(spread);
        if (!window) {
          const fraction = Math.min(Math.max(deps.random(), 0), 1);
          const delayMs = Math.round(fraction * spread * 1000);
          window = { handle: null, notices: new Map() };
          window.handle = deps.timers.setTimeout(() => close(spread), delayMs);
          windows.set(spread, window);
        }
        const key = mergeKey(notice);
        const existing = window.notices.get(key);
        if (!existing || notice.version >= existing.version) {
          // Map.set keeps the original position of an existing key, which keeps the list order stable.
          window.notices.set(key, notice);
        }
      }
    },

    get pending() {
      return windows.size;
    },

    cancel() {
      for (const window of windows.values()) deps.timers.clearTimeout(window.handle);
      windows.clear();
    },
  };
}
