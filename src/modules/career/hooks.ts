import { useEffect, useMemo } from 'react';

import { useApiInfiniteQuery, useApiQuery, type CursorPageMeta } from '@/lib/query';

import {
  fetchApplicantPage,
  fetchJob,
  fetchJobOptions,
  fetchJobPage,
  type ApplicantListMeta,
  type JobListFilters,
  type JobListMeta,
} from './api';
import { careerApplicantsKey, careerKeys, careerListKey, careerOptionsKey } from './keys';
import type { Applicant, JobDetail, JobListItem, JobOptions } from './schemas';

/** The pick lists of the form and the list filter. They change rarely, so a fetch is reused for five minutes. */
export function useJobOptions(enabled = true) {
  return useApiQuery<JobOptions, CursorPageMeta, JobOptions>(
    careerOptionsKey(),
    async ({ signal }) => ({ data: await fetchJobOptions(signal) }),
    { enabled, staleTime: 5 * 60_000, select: (page) => page.data },
  );
}

export interface UseJobOptions {
  /**
   * Read the job from the server when the screen opens, even when the cached copy still counts as fresh. The edit form
   * uses it: it must start from what the server holds now, never from a copy kept on the phone.
   */
  alwaysRefetch?: boolean;
}

/** One job, by `add_jobs.id`, with its applicant counts per status. */
export function useJob(id: string | number, enabled = true, { alwaysRefetch = false }: UseJobOptions = {}) {
  return useApiQuery<JobDetail, CursorPageMeta, JobDetail>(
    careerKeys.detail(id),
    async ({ signal }) => ({ data: await fetchJob(id, signal) }),
    { enabled, select: (page) => page.data, ...(alwaysRefetch ? { refetchOnMount: 'always' as const } : {}) },
  );
}

/** The job list for a filter set, paged by number and read through the cursor hook (see `fetchJobPage`). */
export function useJobs(filters: JobListFilters, enabled = true) {
  return useApiInfiniteQuery<JobListItem, JobListMeta>(
    careerListKey(filters),
    ({ cursor, signal }) => fetchJobPage(filters, cursor, signal),
    { enabled },
  );
}

/**
 * One job's applicants, for `all` or one status. Applicants are members of the public: their names, e-mail addresses and
 * phone numbers are kept in memory only (`persist: false`), never written to the phone's disk.
 */
export function useApplicants(jobId: string | number, status: string, enabled = true) {
  return useApiInfiniteQuery<Applicant, ApplicantListMeta>(
    careerApplicantsKey(jobId, status),
    ({ cursor, signal }) => fetchApplicantPage(jobId, status, cursor, signal),
    { enabled, persist: false },
  );
}

/** The most pages the applicant screen reads to find one applicant (50 a page). */
export const MAX_LOOKUP_PAGES = 20;

/**
 * One applicant. The server has no call for a single applicant, so the screen reads the job's unfiltered list (the same
 * query as the list screen, so a list that was just open is already in the cache) and takes the row out of it. When the row is
 * not on the pages loaded so far, the next page is read, up to `MAX_LOOKUP_PAGES`.
 */
export function useApplicant(jobId: string | number, applicationId: string | number, enabled = true) {
  const list = useApplicants(jobId, 'all', enabled);
  const items = list.data?.items;
  const applicant = useMemo(() => items?.find((row) => String(row.id) === String(applicationId)), [items, applicationId]);
  const pageCount = list.data?.pages.length ?? 0;
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = list;
  const canGoOn = hasNextPage && pageCount < MAX_LOOKUP_PAGES && !isFetchNextPageError;

  useEffect(() => {
    if (!enabled || applicant !== undefined || !canGoOn || isFetchingNextPage) return;
    void fetchNextPage();
  }, [enabled, applicant, canGoOn, isFetchingNextPage, fetchNextPage]);

  const searching = applicant === undefined && list.data !== undefined && (isFetchingNextPage || canGoOn);
  return { applicant, list, searching };
}
