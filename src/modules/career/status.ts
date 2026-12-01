/**
 * An applicant's status: the one write of this module that goes through the outbox (plan section 9.5), because it is an
 * optimistic change that is safe to retry (the status is a target, never a toggle).
 *
 *   1. The new status shows at once, in every cached applicants list of that job. A list that is filtered to another
 *      status loses the row.
 *   2. The write is queued (`career.applicant_status`, PATCH `/hr/careers/<jobId>/applicants/<id>`, body `{status}`).
 *      The outbox sends it when the phone is online, with the entry's id as the Idempotency-Key, so a lost answer
 *      never repeats it.
 *   3. The server's answer comes back through the manifest's outbox handler. When it accepted, the applicant lists, the
 *      job's counts per status and the job list's applicant counts are made stale. When it refused for good (422, 403,
 *      404, a conflict), the rows are put back and the server's own sentence is shown in a toast.
 *
 * The handler knows no screen: it uses the query client of the screen that made the change (set by
 * `requestApplicantStatus`). After a restart there is no cache to put back, and the next list that opens loads fresh data.
 * Nothing here keeps or logs an applicant's name, e-mail or phone: only ids and the status word are held.
 */
import type { QueryClient, QueryKey } from '@tanstack/react-query';

import { getOutbox, type OutboxEntry, type OutboxError, type OutboxHandler } from '@/lib/outbox';
import { invalidateForNotice } from '@/lib/query';
import { toast } from '@/ui';

import { applicantStatusPath } from './api';
import { CAREER_MODULE, careerApplicantsRoot, careerKeys } from './keys';
import type { ApplicantStatus } from './schemas';

/** The outbox kind of a status change, registered in the manifest. */
export const APPLICANT_STATUS_KIND = 'career.applicant_status';

export const NOT_SAVED_MESSAGE = "We couldn't save that. Try again.";
export const REJECTED_FALLBACK = "That status change wasn't accepted.";

interface Saved {
  queryKey: QueryKey;
  data: unknown;
}

interface Pending {
  jobId: string;
  saved: Saved[];
}

let boundClient: QueryClient | null = null;
const pending = new Map<string, Pending>();

/** Forgets the bound client and every saved state. Tests call it between cases. */
export function resetStatusStateForTests(): void {
  boundClient = null;
  pending.clear();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function sameId(a: unknown, b: number | string): boolean {
  return String(a) === String(b);
}

/** Which applicants a list shows, judged from its key: `all` shows everyone, any other value is one status. */
function listFilter(queryKey: QueryKey): string {
  const filter = queryKey[3];
  return typeof filter === 'string' ? filter : 'all';
}

/** The rows of one page after the change. A list filtered to another status loses the row; the others show the new status. */
function patchRows(rows: unknown[], applicationId: number | string, target: ApplicantStatus, filter: string): unknown[] {
  const isTarget = (row: unknown) => isRecord(row) && sameId(row.id, applicationId);
  if (filter !== 'all' && filter !== target) return rows.filter((row) => !isTarget(row));
  return rows.map((row) => (isTarget(row) ? { ...(row as Record<string, unknown>), status: target } : row));
}

function patchPage(page: unknown, applicationId: number | string, target: ApplicantStatus, filter: string): unknown {
  if (!isRecord(page) || !Array.isArray(page.data)) return page;
  const rows = patchRows(page.data, applicationId, target, filter);
  const unchanged = rows.length === page.data.length && rows.every((row, index) => row === (page.data as unknown[])[index]);
  return unchanged ? page : { ...page, data: rows };
}

/**
 * Shows the new status in every cached applicants query of the job. Answers what it changed, so that a refusal can put it
 * back. The data of a query is the infinite query's `{pages, pageParams}`.
 */
export function applyOptimisticStatus(
  client: QueryClient,
  jobId: number | string,
  applicationId: number | string,
  target: ApplicantStatus,
): Saved[] {
  const saved: Saved[] = [];
  for (const query of client.getQueryCache().findAll({ queryKey: careerApplicantsRoot(jobId) })) {
    const data = query.state.data;
    if (!isRecord(data) || !Array.isArray(data.pages)) continue;
    const filter = listFilter(query.queryKey);
    let changed = false;
    const pages = data.pages.map((page) => {
      const next = patchPage(page, applicationId, target, filter);
      if (next !== page) changed = true;
      return next;
    });
    if (changed) {
      saved.push({ queryKey: query.queryKey, data });
      client.setQueryData(query.queryKey, { ...data, pages });
    }
  }
  return saved;
}

function restore(client: QueryClient, saved: Saved[]): void {
  for (const { queryKey, data } of saved) client.setQueryData(queryKey, data);
}

/** The caches to refresh once the server has answered, whichever way: the applicants, the job's counts, the list's counts. */
function refresh(client: QueryClient, jobId: string): void {
  void invalidateForNotice(client, [careerApplicantsRoot(jobId), careerKeys.detail(jobId), careerKeys.list()]);
}

export interface StatusChangeInput {
  /** The screen's query client. It is kept for the outbox handler. */
  client: QueryClient;
  jobId: number | string;
  applicationId: number | string;
  target: ApplicantStatus;
}

/**
 * Starts a status change. Answers the outbox entry's id, or null when nothing could be saved (the screen is left as it
 * was). Never rejects.
 */
export async function requestApplicantStatus({ client, jobId, applicationId, target }: StatusChangeInput): Promise<string | null> {
  boundClient = client;
  const outbox = getOutbox();
  if (!outbox) {
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return null;
  }

  // A read of the list that is already on its way would paint the old status back over the new one; stop it first.
  await client.cancelQueries({ queryKey: careerApplicantsRoot(jobId) });
  const saved = applyOptimisticStatus(client, jobId, applicationId, target);
  let entryId: string;
  try {
    entryId = await outbox.enqueue({
      module: CAREER_MODULE,
      kind: APPLICANT_STATUS_KIND,
      method: 'PATCH',
      path: applicantStatusPath(jobId, applicationId),
      body: { status: target },
    });
  } catch {
    restore(client, saved);
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return null;
  }
  pending.set(entryId, { jobId: String(jobId), saved });
  return entryId;
}

/** The job id of an entry: from what was kept, else from its path (`/hr/careers/<jobId>/applicants/<id>`). */
function jobIdOf(entry: OutboxEntry): string | null {
  const kept = pending.get(entry.id);
  if (kept) return kept.jobId;
  const match = /^\/hr\/careers\/([^/]+)\/applicants\//.exec(entry.path);
  return match ? decodeURIComponent(match[1]) : null;
}

/** The manifest's handler for the kind `career.applicant_status`: the server accepted it, or refused it for good. */
export const applicantStatusHandler: OutboxHandler = {
  onDone(entry: OutboxEntry) {
    const jobId = jobIdOf(entry);
    pending.delete(entry.id);
    if (boundClient && jobId !== null) refresh(boundClient, jobId);
  },
  onRejected(entry: OutboxEntry, error: OutboxError) {
    const jobId = jobIdOf(entry);
    const kept = pending.get(entry.id);
    pending.delete(entry.id);
    if (boundClient) {
      if (kept) restore(boundClient, kept.saved);
      if (jobId !== null) refresh(boundClient, jobId);
    }
    toast({ message: error.message?.trim() || REJECTED_FALLBACK, tone: 'danger' });
  },
};
