import { useCallback } from 'react';
import { useRouter } from 'expo-router';

/** Where "back" goes when there is nothing to go back to (a screen opened from a push or a link). */
export const TRIP_HOME = '/m/trip';

/** The route of one trip, and of the people on it. Modules reach each other by route only, so the paths are plain text. */
export const tripRoute = (id: number | string): string => `/m/trip/${id}`;
export const participantsRoute = (id: number | string): string => `/m/trip/${id}/participants`;

/** `router.push` for a route string. */
export function useGo() {
  const router = useRouter();
  return useCallback((href: string) => router.push(href as never), [router]);
}

/** Back one screen, or to `fallback` when this screen was the first of its stack (a push or a link opened it). */
export function useGoBack(fallback: string = '/(tabs)/home') {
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
