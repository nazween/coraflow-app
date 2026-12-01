import { useCallback } from 'react';
import { useRouter } from 'expo-router';

/** The routes of part 2. Modules reach each other by route only, so the paths are plain text. */
export const MANAGE_ROUTE = '/m/trip/manage';
export const MANAGE_HISTORY_ROUTE = '/m/trip/manage?tab=history';
export const NEW_TRIP_ROUTE = '/m/trip/new';
export const SECURITY_ROUTE = '/m/trip/security';
export const editRoute = (id: number | string): string => `/m/trip/${id}/edit`;
export const peopleRoute = (id: number | string): string => `/m/trip/${id}/people`;
export const rollCallRoute = (id: number | string): string => `/m/trip/${id}/roll-call`;

/** `router.replace` for a route string: the form is swapped for the trip it made, so Back does not return to the form. */
export function useReplace() {
  const router = useRouter();
  return useCallback((href: string) => router.replace(href as never), [router]);
}
