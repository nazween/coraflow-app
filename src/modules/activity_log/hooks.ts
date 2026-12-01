import { useCallback, useEffect, useId, useState } from 'react';
import { usePreventScreenCapture } from 'expo-screen-capture';
import { useRouter } from 'expo-router';

/** How long the search waits after the last key before it asks the server. */
export const SEARCH_DEBOUNCE_MS = 300;

/**
 * Blocks screenshots and screen recording while the calling screen is mounted. Every screen takes a key of its own:
 * expo-screen-capture keeps its keys in one set and lets capture through again as soon as the set is empty, so with the
 * shared key `default` the first screen that closed would re-allow capture while another one of the module (the list of
 * logs under a log) is still on screen.
 */
export function useBlockScreenCapture(): void {
  const id = useId();
  usePreventScreenCapture(`activity_log:${id}`);
}

/** The value once it has stopped changing for `ms`. The first value is returned at once. */
export function useDebouncedValue<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (Object.is(settled, value)) return undefined;
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms, settled]);
  return settled;
}

/** `router.push` for a route string. Modules reach each other by route only, so the paths are plain text. */
export function useGo() {
  const router = useRouter();
  return useCallback((href: string) => router.push(href as never), [router]);
}

/** Back one screen, or to `fallback` when there is nothing under this one (a screen opened from a link or a push). */
export function useGoBack(fallback: string) {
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

/** The server said 403, or the error is shaped like it. */
export function isForbiddenError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as { status?: unknown; code?: unknown };
  return status === 403 || code === 'forbidden';
}

/** The server said 404, or the error is shaped like it. */
export function isNotFoundError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as { status?: unknown; code?: unknown };
  return status === 404 || code === 'not_found';
}
