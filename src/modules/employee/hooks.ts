import { useEffect, useId, useState } from 'react';
import { usePreventScreenCapture } from 'expo-screen-capture';

import { useApiQuery, type CursorPageMeta } from '@/lib/query';
import { kv } from '@/lib/storage';

import { fetchEmployee, fetchEmployeeOptions } from './api';
import { employeeKeys, employeeOptionsKey } from './keys';
import type { EmployeeDetail, EmployeeOptions } from './schemas';

/**
 * Blocks screenshots and screen recording while the calling screen or sheet is mounted. Every mounted instance gets its own
 * key: expo-screen-capture keeps the keys in one set and lets capture through again as soon as that set is empty, so with
 * the shared key `default` the first screen that closed (a pushed profile, a sheet, an edit screen) would re-allow capture
 * while the list underneath it is still on screen.
 */
export function useBlockScreenCapture(): void {
  const id = useId();
  usePreventScreenCapture(`employee:${id}`);
}

/** The pick lists of the forms and the list filters. They change rarely, so a fetch is reused for five minutes. */
export function useEmployeeOptions(enabled = true) {
  return useApiQuery<EmployeeOptions, CursorPageMeta, EmployeeOptions>(
    employeeOptionsKey(),
    async ({ signal }) => ({ data: await fetchEmployeeOptions(signal) }),
    { persist: false, enabled, staleTime: 5 * 60_000, select: (page) => page.data },
  );
}

/** One person, by `users.id`. */
export function useEmployee(id: string | number, enabled = true) {
  return useApiQuery<EmployeeDetail, CursorPageMeta, EmployeeDetail>(
    employeeKeys.detail(id),
    async ({ signal }) => ({ data: await fetchEmployee(id, signal) }),
    { persist: false, enabled, select: (page) => page.data },
  );
}

/** The value, but only after it has stopped changing for `ms` milliseconds (the list's search waits 300 ms). */
export function useDebouncedValue<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (Object.is(settled, value)) return undefined;
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms, settled]);
  return settled;
}

export type ListLayout = 'list' | 'cards';

/** `device.` keeps the choice when the person signs out; the person's own id keeps it apart from other people on the phone. */
function layoutKey(userId: string | number | null | undefined): string {
  return `device.employee.layout.${userId ?? 'anonymous'}`;
}

/**
 * The layout of the HR list (List or Cards), remembered per person. It starts as `list` and switches to the saved choice as
 * soon as it is read. Reading or writing can fail (storage); the screen then simply keeps the choice for this visit.
 */
export function useListLayout(userId: string | number | null | undefined): [ListLayout, (next: ListLayout) => void] {
  const [layout, setLayout] = useState<ListLayout>('list');
  useEffect(() => {
    let active = true;
    kv.get<ListLayout>(layoutKey(userId), 'list').then(
      (saved) => {
        if (active && (saved === 'list' || saved === 'cards')) setLayout(saved);
      },
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [userId]);

  const change = (next: ListLayout) => {
    setLayout(next);
    kv.set(layoutKey(userId), next).catch(() => undefined);
  };
  return [layout, change];
}
