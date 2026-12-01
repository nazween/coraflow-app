import { useCallback, useEffect, useRef, useState } from 'react';

import { kv, registerWipeHook } from '@/lib/storage';

import { useDebouncedCallback } from './useDebouncedCallback';

/** A change is written to the phone this long after the last keystroke. */
export const DRAFT_SAVE_DELAY_MS = 300;

/** Draft names in the key-value store. They are user-scoped (no "device." prefix), so every sign-out removes them. */
export const DRAFT_PREFIX = 'draft.';

/**
 * What the sign-out wipe has done to drafts. `epoch` goes up on every wipe: an edit made before a wipe belongs to the person
 * who left, so it is never written after it, even when the screen only unmounts (and would flush) a moment later. `written`
 * is every draft this app run has written, so the wipe can remove one that landed in the store while it was running.
 */
let epoch = 0;
const written = new Set<string>();
const cancelWriters = new Set<() => void>();

registerWipeHook('opskit.drafts', async () => {
  epoch += 1;
  for (const cancel of [...cancelWriters]) cancel();
  const names = [...written];
  written.clear();
  await Promise.all(
    names.map((name) =>
      kv.remove(name).catch(() => {
        // The wipe reports its own failures; one draft that cannot be removed must not stop the others.
      }),
    ),
  );
});

export interface DraftState<T> {
  /** The draft: what was saved last time when there was one, else `initial`. */
  draft: T;
  /**
   * Replaces the draft (or computes the next one from the current one). The screen shows it at once; the phone stores it
   * 300 ms after the last change.
   */
  setDraft: (next: T | ((previous: T) => T)) => void;
  /** Forgets the draft: back to `initial` now, the stored copy removed, and any save that was waiting dropped. */
  clear: () => Promise<void>;
  /** The stored draft has been read (or there was none). Before that `draft` is `initial`. */
  ready: boolean;
  /** A saved draft was found when the screen opened and `draft` started from it, so the screen can say "Draft restored". */
  restored: boolean;
}

interface Pending<T> {
  name: string;
  value: T;
  epoch: number;
}

/**
 * A JSON draft kept on the phone, so that leaving a form or closing the app loses nothing:
 *
 *     const { draft, setDraft, clear, ready } = useDraft('audit:draft:' + id, { answers: {}, notes: '' });
 *     // ... setDraft((d) => ({ ...d, notes })) while typing; await clear() after a successful send.
 *
 * It lives in the key-value store of `@/lib/storage` under "draft.<key>", which every sign-out and "End shift" empties, and a
 * wipe also drops a save that is still waiting. Changes are written 300 ms after the last one, and a waiting change is
 * written at once when the screen goes away. A value that cannot be stored (storage full, not JSON) is not an error: the
 * draft stays in memory and the screen carries on.
 *
 * Draft values must be JSON (text, numbers, booleans, null, arrays and plain objects): a Date comes back as text. `initial`
 * is only read when there is nothing saved and when `clear()` runs; changing it later does not reset the draft. A new `key`
 * saves the old draft and loads the new one.
 */
export function useDraft<T>(key: string, initial: T): DraftState<T> {
  const name = DRAFT_PREFIX + key;
  const initialRef = useRef(initial);

  const [state, setState] = useState<{ draft: T; ready: boolean; restored: boolean }>({ draft: initial, ready: false, restored: false });
  const current = useRef<T>(initial);
  const touched = useRef(false);
  const pending = useRef<Pending<T> | null>(null);

  const persist = useCallback(() => {
    const job = pending.current;
    pending.current = null;
    if (!job || job.epoch !== epoch) return;
    written.add(job.name);
    kv.set(job.name, { v: job.value })
      .then(() => {
        // A wipe ran while the write was on its way: it belongs to the person who left.
        if (job.epoch !== epoch) void kv.remove(job.name).catch(() => undefined);
      })
      .catch(() => {
        // Storage refused (full, unavailable): the draft stays in memory.
      });
  }, []);

  // One debouncer for the life of the screen (its identity never changes), so the effects and callbacks below can depend on it.
  const save = useDebouncedCallback(persist, DRAFT_SAVE_DELAY_MS, { flushOnUnmount: true });

  // `initial` is only read when the screen opens, when the key changes and in clear(): keep the newest for those.
  useEffect(() => {
    initialRef.current = initial;
  });

  // A wipe drops what is waiting, whichever screen it belongs to.
  useEffect(() => {
    const drop = () => {
      save.cancel();
      pending.current = null;
    };
    cancelWriters.add(drop);
    return () => {
      cancelWriters.delete(drop);
    };
  }, [save]);

  // Read the stored draft when the screen opens and whenever the key changes; write the old one first.
  useEffect(() => {
    let alive = true;
    touched.current = false;
    current.current = initialRef.current;
    setState({ draft: initialRef.current, ready: false, restored: false });
    kv.get<{ v: T }>(name).then((stored) => {
      if (!alive) return;
      if (touched.current) {
        // The person typed before the read finished: their text wins over the old draft.
        setState((previous) => ({ ...previous, ready: true }));
      } else if (stored !== null && typeof stored === 'object' && 'v' in stored) {
        current.current = stored.v;
        setState({ draft: stored.v, ready: true, restored: true });
      } else {
        setState((previous) => ({ ...previous, ready: true }));
      }
    });
    return () => {
      alive = false;
      save.flush();
    };
  }, [name, save]);

  const setDraft = useCallback(
    (next: T | ((previous: T) => T)) => {
      const value = typeof next === 'function' ? (next as (previous: T) => T)(current.current) : next;
      touched.current = true;
      current.current = value;
      pending.current = { name, value, epoch };
      setState((previous) => ({ ...previous, draft: value }));
      save();
    },
    [name, save],
  );

  const clear = useCallback(async () => {
    save.cancel();
    pending.current = null;
    touched.current = false;
    current.current = initialRef.current;
    setState({ draft: initialRef.current, ready: true, restored: false });
    written.delete(name);
    try {
      await kv.remove(name);
    } catch {
      // The copy stays until the next sign-out; the screen already shows an empty draft.
    }
  }, [name, save]);

  return { draft: state.draft, setDraft, clear, ready: state.ready, restored: state.restored };
}
