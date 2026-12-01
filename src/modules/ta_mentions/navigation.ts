import { useCallback } from 'react';
import { useRouter } from 'expo-router';

/**
 * Where the screens of Reviews live. Other modules reach this one by route only (the Home card, the quick action and the
 * website's links name these paths), so they are plain text here and never an import of a screen.
 */
export const TA_HOME = '/m/ta_mentions';
export const TA_BATCHES = '/m/ta_mentions/batches';
export const TA_MINE = '/m/ta_mentions/mine';

const BATCHES = '/m/ta_mentions/batches';
/** The Home tab: where Back goes when a link or a push opened a screen with nothing under it. */
const HOME = '/(tabs)/home';

/** `/m/ta_mentions/batches/7`: the id is digits from the server, and anything else is made safe for a route. */
export function batchRoute(id: string | number): string {
  return `${BATCHES}/${encodeURIComponent(String(id))}`;
}

/** `/m/ta_mentions/batches/7/edit` */
export function batchEditRoute(id: string | number): string {
  return `${batchRoute(id)}/edit`;
}

/** `router.push` for a route string. */
export function useGo() {
  const router = useRouter();
  return useCallback((href: string) => router.push(href as never), [router]);
}

/**
 * Back one screen, or to `fallback` when the screen was the first of its stack (opened from a link or a push).
 *
 * The default is the Home tab. It is never the module's own entry: that is the log form, which sends anybody who may not
 * log straight to My mentions, so Back would only come back to where it started.
 */
export function useGoBack(fallback: string = HOME) {
  const router = useRouter();
  return useCallback(() => {
    let canGoBack = false;
    try {
      canGoBack = router.canGoBack();
    } catch {
      canGoBack = false;
    }
    if (canGoBack) router.back();
    else router.replace(fallback as never);
  }, [router, fallback]);
}
