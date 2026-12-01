import { useCallback } from 'react';
import { useRouter } from 'expo-router';

import type { QueryClient } from '@tanstack/react-query';

import { invalidateForNotice } from '@/lib/query';

import { careerApplicantsRoot, careerKeys } from './keys';

/** Where "back" goes when there is nothing to go back to (a screen opened from a link or a push). */
export const CAREER_HOME = '/m/career';

/** `router.push` for a route string. Modules reach each other by route only, so the paths are plain text. */
export function useGo() {
  const router = useRouter();
  return useCallback((href: string) => router.push(href as never), [router]);
}

/** Back one screen, or to `fallback` (the job list by default) when the screen was the first of its stack. */
export function useGoBack(fallback: string = CAREER_HOME) {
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

/** Replace the current screen (after "new job" saved, the form is swapped for the job). */
export function useReplace() {
  const router = useRouter();
  return useCallback((href: string) => router.replace(href as never), [router]);
}

/**
 * Makes the cached lists and details stale after a change made on this phone: the job list, the job (or every job when
 * `jobId` is left out) and that job's applicants.
 */
export function refreshCareers(client: QueryClient, jobId?: number | string): void {
  void invalidateForNotice(client, [
    careerKeys.list(),
    jobId === undefined ? careerKeys.custom('detail') : careerKeys.detail(jobId),
    careerApplicantsRoot(jobId),
  ]);
}
