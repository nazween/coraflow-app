/**
 * The small hooks the manage screens and the detail's actions share.
 */
import { useCallback } from 'react';
import { useRouter } from 'expo-router';

import type { StaffSearch } from '@/features/workflow';
import { useOutbox } from '@/lib/outbox';

import { EVENT_HOME } from '../hooks';
import { searchStaff } from './api';

/** The search the team builder's pickers run: active staff by name or staff ID. A stable function, so a picker never restarts. */
export const staffSearch: StaffSearch = (query, signal) => searchStaff(query, signal);

/** How many writes of the event module are still on their way to the server (every kind, joins included). */
export function usePendingCount(): number {
  return useOutbox('event').pending;
}

/**
 * Leaves the screens of an event that has just been deleted: to the events list, which is the first screen of the module's
 * stack, so the event's detail (which would show it until it was read again) goes with it. Where the stack has no such screen
 * (a link opened the edit form), the list replaces the form.
 */
export function useLeaveDeleted() {
  const router = useRouter();
  return useCallback(() => {
    try {
      router.dismissTo(EVENT_HOME as never);
    } catch {
      router.replace(EVENT_HOME as never);
    }
  }, [router]);
}
