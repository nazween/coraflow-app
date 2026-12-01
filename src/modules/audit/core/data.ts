/**
 * The reads and writes of the audit home, the inspections list, the New inspection sheet and the search, on top of the gateway client.
 * Every answer is checked with a schema of `../schemas` before a screen sees it. Reads go straight to the client; the two writes of
 * this task (start an inspection, delete one) are online only and are sent from the screen, not through the outbox.
 */
import type { ApiFetched, CursorPageMeta } from '@/lib/query';

import { auditRead, auditWrite, type AuditMeta } from '../api';
import {
  parseCreatedInspection,
  parseDashboard,
  parseInspectionSummaries,
  parseLocations,
  parseSearchResults,
  parseTemplateSummaries,
  parseUpcoming,
  type AuditLocation,
  type CreatedInspection,
  type Dashboard,
  type InspectionStatus,
  type InspectionSummary,
  type SearchResult,
  type TemplateSummary,
  type UpcomingInspection,
  type VillaSelection,
} from '../schemas';

/** How many inspections one page asks for. */
export const PAGE_SIZE = 25;

/** How many days ahead the dashboard looks for schedules that are due. */
export const UPCOMING_DAYS = 7;

/** The shortest search the screen sends. */
export const MIN_SEARCH_LENGTH = 2;

const UNREADABLE = "We couldn't read that answer. Try again.";

function field(data: unknown, name: string): unknown {
  return typeof data === 'object' && data !== null ? (data as Record<string, unknown>)[name] : undefined;
}

export interface InspectionFilters {
  status?: InspectionStatus;
  /** The template's name, as the website filters (`template_name`). */
  template_name?: string;
}

export async function fetchDashboard(signal: AbortSignal): Promise<ApiFetched<Dashboard, AuditMeta>> {
  const { data, meta } = await auditRead<unknown>('dashboard_stats', undefined, { signal });
  if (typeof data !== 'object' || data === null) throw new Error(UNREADABLE);
  return { data: parseDashboard(data), meta };
}

/**
 * One page of the inspections list. The gateway pages by `limit` and `offset`; the list component pages by cursor, so the offset of the
 * next page is the cursor. More pages exist while the server filled the whole page.
 */
export async function fetchInspectionsPage(
  filters: InspectionFilters,
  cursor: string | undefined,
  signal: AbortSignal,
): Promise<ApiFetched<InspectionSummary[], CursorPageMeta>> {
  const offset = cursor !== undefined && /^\d+$/.test(cursor) ? Number(cursor) : 0;
  const { data, meta } = await auditRead<unknown>(
    'get_inspections',
    { status: filters.status, template_name: filters.template_name, limit: PAGE_SIZE, offset },
    { signal },
  );
  const rows = field(data, 'inspections');
  if (!Array.isArray(rows)) throw new Error(UNREADABLE);
  const more = rows.length >= PAGE_SIZE;
  return { data: parseInspectionSummaries(rows), meta: { ...meta, next_cursor: more ? String(offset + PAGE_SIZE) : null, has_more: more } };
}

export async function fetchUpcoming(signal: AbortSignal): Promise<ApiFetched<UpcomingInspection[], AuditMeta>> {
  const { data, meta } = await auditRead<unknown>('get_upcoming_inspections', { days: UPCOMING_DAYS }, { signal });
  const rows = field(data, 'upcoming');
  if (!Array.isArray(rows)) throw new Error(UNREADABLE);
  return { data: parseUpcoming(rows), meta };
}

/** The templates. `publishedOnly` is what the New inspection sheet asks for: a draft cannot be started. */
export async function fetchTemplates(publishedOnly: boolean, signal: AbortSignal): Promise<ApiFetched<TemplateSummary[], AuditMeta>> {
  const { data, meta } = await auditRead<unknown>('get_templates', publishedOnly ? { published_only: true } : undefined, { signal });
  const rows = field(data, 'templates');
  if (!Array.isArray(rows)) throw new Error(UNREADABLE);
  return { data: parseTemplateSummaries(rows), meta };
}

export async function fetchLocations(signal: AbortSignal): Promise<ApiFetched<AuditLocation[], AuditMeta>> {
  const { data, meta } = await auditRead<unknown>('get_locations', undefined, { signal });
  const rows = field(data, 'locations');
  if (!Array.isArray(rows)) throw new Error(UNREADABLE);
  return { data: parseLocations(rows), meta };
}

/** The search is `query` on the website's dispatcher. Up to five templates, inspections and actions each. */
export async function fetchSearch(query: string, signal: AbortSignal): Promise<ApiFetched<SearchResult[], AuditMeta>> {
  const { data, meta } = await auditRead<unknown>('search', { query: query.trim() }, { signal });
  const rows = field(data, 'results');
  if (!Array.isArray(rows)) throw new Error(UNREADABLE);
  return { data: parseSearchResults(rows), meta };
}

export interface StartInspectionInput {
  templateId: number;
  /** The place, or none. */
  locationId?: number | null;
  /** Asked of the Snagging template only; the server ignores it for the others. */
  villa?: VillaSelection | null;
}

/**
 * Starts an inspection (needs `audit.inspections`; online only). Answers the inspection to open: the new one, or the person's own one
 * of the same template that is already in progress. `idempotencyKey` stays the same while a person presses Start again after a lost answer.
 */
export async function startInspection(input: StartInspectionInput, idempotencyKey?: string): Promise<CreatedInspection> {
  const body: Record<string, unknown> = { template_id: input.templateId };
  if (input.locationId) body.location_id = input.locationId;
  if (input.villa) body.villa_selection = input.villa;
  const { data } = await auditWrite<unknown>('create_inspection', body, { idempotencyKey });
  const created = parseCreatedInspection(data);
  if (created === null) throw new Error(UNREADABLE);
  return created;
}

/** Deletes an inspection with its answers, photos, signatures and linked actions (needs `audit.all`; online only). */
export async function deleteInspection(inspectionId: number): Promise<void> {
  await auditWrite('delete_inspection', { id: inspectionId });
}
