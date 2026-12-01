import { router } from 'expo-router';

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

/** Back to the Guest ID entry screen: Back when there is a screen to return to, otherwise the entry screen itself. */
export function backToEntry(): void {
  let canGoBack = false;
  try {
    canGoBack = router.canGoBack();
  } catch {
    canGoBack = false;
  }
  if (canGoBack) router.back();
  else router.replace('/m/guest_id');
}

/** Other modules are reached by route string only, never by import. */
export const REGISTER_ROUTE = '/m/guest_id/register';
export const DEVICES_ROUTE = '/m/guest_id_devices';
