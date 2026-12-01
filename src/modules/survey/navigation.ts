import { router } from 'expo-router';

/** The routes of the module, written once. */
export const ROUTES = {
  rounds: '/m/survey',
  round: (id: number | string) => `/m/survey/${id}`,
  results: (id: number | string) => `/m/survey/${id}/results`,
  suggestions: (id: number | string) => `/m/survey/${id}/suggestions`,
} as const;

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

/** Opens a screen of the module. */
export function openRoute(route: string): void {
  router.push(route as Parameters<typeof router.push>[0]);
}
