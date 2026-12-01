import { keepPreviousData, useQuery, useQueryClient, type QueryClient, type UseInfiniteQueryResult, type UseQueryResult } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';

import { isApiError, type ApiError } from '@/lib/api';
import {
  invalidateForNotice,
  useApiInfiniteQuery,
  useApiQuery,
  type ApiInfiniteData,
  type ApiPage,
  type CursorPageMeta,
  type DetailId,
} from '@/lib/query';
import type { ErrorLike } from '@/ui';

import {
  fetchCatalog,
  fetchHistory,
  fetchPeoplePage,
  fetchPerson,
  fetchStats,
  fetchTemplates,
  previewFilter,
  previewTemplate,
  type FilterType,
  type PeopleMeta,
} from './api';
import { afterWriteKeys, permissionsKeys } from './keys';
import type { Catalog, FilterPreview, HistoryEntry, PeopleFilters, Person, Stats, Template, TemplatePreview } from './schemas';

/** The pick lists change rarely, so a fetch is reused for five minutes. */
const CATALOG_STALE_MS = 5 * 60_000;

/** The flags, departments, roles and the two role lists. */
export function useCatalog(enabled = true): UseQueryResult<Catalog, ApiError> {
  return useApiQuery<Catalog, CursorPageMeta, Catalog, ApiError>(
    permissionsKeys.catalog(),
    async ({ signal }) => ({ data: await fetchCatalog(signal) }),
    { persist: false, enabled, staleTime: CATALOG_STALE_MS, select: (page) => page.data },
  );
}

/** How many people there are and how many hold each flag. */
export function useStats(enabled = true): UseQueryResult<Stats, ApiError> {
  return useApiQuery<Stats, CursorPageMeta, Stats, ApiError>(
    permissionsKeys.stats(),
    async ({ signal }) => ({ data: await fetchStats(signal) }),
    { persist: false, enabled, select: (page) => page.data },
  );
}

/** The people list, page by page. The filters are the second part of the key, so each filter set has its own pages. */
export function usePeople(filters: PeopleFilters, enabled = true): UseInfiniteQueryResult<ApiInfiniteData<Person, PeopleMeta>, ApiError> {
  return useApiInfiniteQuery<Person, PeopleMeta, ApiError>(
    permissionsKeys.list(filters),
    ({ cursor, signal }) => fetchPeoplePage(filters, cursor, signal),
    { persist: false, enabled, placeholderData: keepPreviousData },
  );
}

/** One person, from `GET users/{id}`: the person screen never reads the list, so it opens from an employee profile too. */
export function usePerson(id: DetailId | null, enabled = true): UseQueryResult<Person, ApiError> {
  return useApiQuery<Person, CursorPageMeta, Person, ApiError>(
    permissionsKeys.user(id ?? 'none'),
    async ({ signal }) => ({ data: await fetchPerson(id as DetailId, signal) }),
    { persist: false, enabled: enabled && id !== null, select: (page) => page.data },
  );
}

/** The newest 50 changes of one person. */
export function useHistory(id: DetailId | null, enabled = true): UseQueryResult<HistoryEntry[], ApiError> {
  return useApiQuery<HistoryEntry[], CursorPageMeta, HistoryEntry[], ApiError>(
    permissionsKeys.log(id ?? 'none'),
    async ({ signal }) => ({ data: await fetchHistory(id as DetailId, signal) }),
    { persist: false, enabled: enabled && id !== null, select: (page) => page.data },
  );
}

export function useTemplates(enabled = true): UseQueryResult<Template[], ApiError> {
  return useApiQuery<Template[], CursorPageMeta, Template[], ApiError>(
    permissionsKeys.templates(),
    async ({ signal }) => ({ data: await fetchTemplates(signal) }),
    { persist: false, enabled, select: (page) => page.data },
  );
}

/**
 * How many people a department or role filter reaches. It is a POST that changes nothing, asked again each time the screen
 * needs it (never kept: the count can change between two visits) and never written to disk.
 */
export function useFilterPreview(type: FilterType, value: string): UseQueryResult<FilterPreview, ApiError> {
  return useQuery<FilterPreview, ApiError>({
    queryKey: permissionsKeys.filterPreview(type, value),
    queryFn: ({ signal }) => previewFilter(type, value, signal),
    enabled: value !== '',
    gcTime: 0,
    staleTime: 0,
    retry: false,
    meta: { persist: false },
  });
}

/** What applying one template to the picked people would do (people, grants, removals). Asked again each time. */
export function useTemplatePreview(templateId: number | null, ids: readonly number[]): UseQueryResult<TemplatePreview, ApiError> {
  return useQuery<TemplatePreview, ApiError>({
    queryKey: permissionsKeys.templatePreview(templateId ?? 0, ids),
    queryFn: ({ signal }) => previewTemplate(templateId as number, ids, signal),
    enabled: templateId !== null && ids.length > 0,
    gcTime: 0,
    staleTime: 0,
    retry: false,
    meta: { persist: false },
  });
}

/**
 * After a write: the list, the stats, the cached people and the cached histories become stale, and the ones on screen
 * refetch at once. Returns a function that settles when that has finished.
 */
export function refreshPermissions(client: QueryClient): Promise<void> {
  return invalidateForNotice(client, afterWriteKeys());
}

/**
 * After a change to one person: the list, the stats and the histories are stale, but the person is not refetched (the answer
 * of the write has just been put into the cache by `patchPersonCache`).
 */
export function refreshAfterPersonWrite(client: QueryClient): Promise<void> {
  return invalidateForNotice(client, [permissionsKeys.lists(), permissionsKeys.stats(), permissionsKeys.logs()]);
}

/**
 * Changes the cached person of the person screen in place, so the switches show what the server answered without asking
 * again. Only the part the write was about is replaced, so two answers that arrive in the other order cannot undo each other.
 */
export function patchPersonCache(client: QueryClient, id: DetailId, patch: (person: Person) => Person): void {
  client.setQueryData<ApiPage<Person, CursorPageMeta>>(permissionsKeys.user(id), (old) => (old ? { ...old, data: patch(old.data) } : old));
}

export function useRefreshPermissions(): () => Promise<void> {
  const client = useQueryClient();
  return useCallback(() => refreshPermissions(client), [client]);
}

/** The value, but only after it has stopped changing for `ms` milliseconds (the search waits 300 ms). */
export function useDebouncedValue<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (Object.is(settled, value)) return undefined;
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms, settled]);
  return settled;
}

/** True when the server refused the person (403), which a screen shows as "You don't have access". */
export function isForbidden(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as ErrorLike;
  return status === 403 || code === 'forbidden';
}

/** True for a 404: the person (or template) is not there. */
export function isNotFound(error: unknown): boolean {
  return isApiError(error) && (error.status === 404 || error.code === 'not_found');
}
