import { router } from 'expo-router';

/** The routes of the module. The route files are in src/app/m/accommodation. */
export const OVERVIEW_ROUTE = '/m/accommodation';
export const NEW_ROOM_ROUTE = '/m/accommodation/new';

/** The New room screen, opened on a block. */
export function newRoomRoute(block?: string): string {
  return block ? `${NEW_ROOM_ROUTE}?block=${encodeURIComponent(block)}` : NEW_ROOM_ROUTE;
}

/** Back to where the screen was opened from; with nothing under it (a link or a push), to the Home tab. */
export function leave(): void {
  let canGoBack = false;
  try {
    canGoBack = router.canGoBack();
  } catch {
    canGoBack = false;
  }
  if (canGoBack) router.back();
  else router.replace('/(tabs)/home');
}

/** A block letter from a route parameter: the first value, trimmed, or undefined. The screen checks it against the blocks it has. */
export function blockParam(value: string | string[] | undefined): string | undefined {
  const first = Array.isArray(value) ? value[0] : value;
  const text = first?.trim();
  return text ? text : undefined;
}
