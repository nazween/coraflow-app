import { useCallback } from 'react';
import { useRouter } from 'expo-router';

import type { QueryClient } from '@tanstack/react-query';

import { invalidateForNotice } from '@/lib/query';

import { EMPLOYEE_HOD_ROOT, employeeKeys } from './keys';

/** Where "back" goes when there is nothing to go back to (a screen opened from a link or a push). */
export const EMPLOYEE_HOME = '/m/employee';

/** `router.push` for a route string. Modules reach each other by route only, so the paths are plain text. */
export function useGo() {
  const router = useRouter();
  return useCallback((href: string) => router.push(href as never), [router]);
}

/** Back one screen, or to the list when the screen was the first of its stack. */
export function useGoBack(fallback: string = EMPLOYEE_HOME) {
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

/** Makes every cached list, detail and head-of-department query stale after a change made on this phone. */
export function refreshEmployees(client: QueryClient): void {
  void invalidateForNotice(client, [employeeKeys.list(), employeeKeys.custom('detail'), [...EMPLOYEE_HOD_ROOT]]);
}
