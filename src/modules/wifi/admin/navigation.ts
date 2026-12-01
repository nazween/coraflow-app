import { router } from 'expo-router';

import { CODES_ROUTE, USER_ROUTE } from './constants';
import { rememberPerson } from './people';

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

/**
 * Opens the code screen of one person. Their name and department are remembered in memory (people.ts) for the title; the route
 * carries only the staff ID, so that no link can put one person's name over another person's code.
 */
export function openUserCode(person: { staffId: string; name?: string | null; department?: string | null }): void {
  rememberPerson(person);
  router.push(`${USER_ROUTE}/${encodeURIComponent(person.staffId)}`);
}

/** Opens the staff WiFi codes screen. */
export function openCodes(): void {
  router.push(CODES_ROUTE);
}
