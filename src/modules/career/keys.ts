import type { QueryKey } from '@tanstack/react-query';

import { canonicalId, keys } from '@/lib/query';

import type { JobFilter } from './schemas';

/**
 * Query keys of the Careers module. Every key starts with `career` (master plan section 9.4):
 *   ['career', 'list', {status, department}]                     the job list (one query per filter set; no filter is just 'list')
 *   ['career', 'detail', id]                                      one job, with the applicant counts per status
 *   ['career', 'options']                                         the pick lists of the form and the list filter
 *                                                                 (the Departments module makes this one stale by key, never by import)
 *   ['career', 'applicants', jobId, status]                       one job's applicants (`all` or one status)
 *
 * A job id is a number in the key whatever the route gave (a change notice carries a number), so one invalidation
 * reaches what the screen asked for.
 */
export const careerKeys = keys('career');

export const CAREER_MODULE = 'career';

/** The pick lists. This exact key is the one the Departments module names when a department is added or renamed. */
export function careerOptionsKey() {
  return careerKeys.custom('options');
}

/** The root of every applicants query, or of one job's when `jobId` is given. */
export function careerApplicantsRoot(jobId?: string | number): QueryKey {
  return jobId === undefined ? [CAREER_MODULE, 'applicants'] : [CAREER_MODULE, 'applicants', canonicalId(jobId)];
}

/** One job's applicants for one status filter (`all` for no filter). */
export function careerApplicantsKey(jobId: string | number, status: string = 'all') {
  return careerKeys.custom('applicants', canonicalId(jobId), status);
}

/** The filters of the job list as the key holds them: `all` and an empty department are left out. */
export function careerListKey(filters: { status: JobFilter; department: string }) {
  return careerKeys.list({
    status: filters.status === 'all' ? undefined : filters.status,
    department: filters.department === '' ? undefined : filters.department,
  });
}
