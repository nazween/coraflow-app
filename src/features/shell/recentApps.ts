/**
 * The last four apps the person opened from the launcher (plan section 10, improvement 9), most recent first. Kept in
 * the user-scoped key-value store, so a sign-out or "End shift" removes it with everything else the person left behind.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import { kv } from '@/lib/storage';

export const RECENT_APPS_KEY = 'apps.recent';
export const RECENT_APPS_MAX = 4;

/** `id` moved to the front, duplicates removed, at most four kept. */
export function pushRecent(list: readonly string[], id: string): string[] {
  return [id, ...list.filter((entry) => entry !== id)].slice(0, RECENT_APPS_MAX);
}

function clean(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const ids = value.filter((entry): entry is string => typeof entry === 'string' && entry !== '');
  return [...new Set(ids)].slice(0, RECENT_APPS_MAX);
}

/** The saved list; empty when nothing usable is stored. */
export async function loadRecentApps(): Promise<string[]> {
  return clean(await kv.get<unknown>(RECENT_APPS_KEY));
}

/** Puts `id` first and saves. Answers the new list; a store that cannot be written only loses the memory. */
export async function recordRecentApp(id: string): Promise<string[]> {
  const next = pushRecent(await loadRecentApps(), id);
  try {
    await kv.set(RECENT_APPS_KEY, next);
  } catch {
    // The launcher works without it.
  }
  return next;
}

/** The recent list for the launcher and a function that records an opened app. */
export function useRecentApps(): { recent: readonly string[]; record: (id: string) => void } {
  const [recent, setRecent] = useState<readonly string[]>([]);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    void loadRecentApps().then((list) => {
      if (alive.current) setRecent(list);
    });
    return () => {
      alive.current = false;
    };
  }, []);

  const record = useCallback((id: string) => {
    // At once on screen; saved in the background.
    setRecent((list) => pushRecent(list, id));
    void recordRecentApp(id);
  }, []);

  return { recent, record };
}
