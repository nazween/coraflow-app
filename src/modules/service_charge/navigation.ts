import { router } from 'expo-router';

/** The routes of the module. The route files are in src/app/m/service_charge. */
export const SERVICE_CHARGE_ROUTE = '/m/service_charge';
export const MANAGE_ROUTE = '/m/service_charge/manage';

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

/** The Manage screen, pushed over the Service charge screen. */
export function openManage(): void {
  router.push(MANAGE_ROUTE as never);
}
