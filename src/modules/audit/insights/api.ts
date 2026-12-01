/**
 * Reads and writes for analytics, the activity log and settings (task C-APP-AUD-05), on the core gateway client.
 *
 * Every write is online only (wave-C.md section 5). Screens send them from `requireOnline()` and never through the
 * outbox. A write carries the Idempotency-Key the client makes, or the one the screen kept after a lost answer.
 */
import type { ApiFetched } from '@/lib/query';

import { auditRead, auditWrite, type AuditMeta, type AuditParams } from '../api';
import { fetchLocations, fetchTemplates } from '../core/data';
import { toId } from '../schemas';

import {
  emailTemplatePayload,
  locationPayload,
  notificationPayload,
  parseActivityPage,
  parseAnalyticsSummary,
  parseEmailTemplateAnswer,
  parseEmailTemplates,
  parseFlaggedItems,
  parseLocationPerformance,
  parseMostUsedItems,
  parsePortalUsers,
  parseRoles,
  parseScoreTrends,
  parseSectionPerformance,
  parseSettings,
  parseTemplatePerformance,
  settingsPayload,
  systemPayload,
  UNREADABLE,
  type ActivityFilters,
  type ActivityPage,
  type AnalyticsSummary,
  type EmailDraft,
  type EmailTemplate,
  type FlaggedSummary,
  type LocationDraft,
  type MostUsed,
  type NotificationName,
  type PerformanceRow,
  type RolesAnswer,
  type ScorePoint,
  type SectionPerformance,
  type SettingsMap,
} from './schemas';

export { fetchLocations, fetchTemplates };

function payload(data: unknown): Record<string, unknown> {
  if (typeof data !== 'object' || data === null) throw new Error(UNREADABLE);
  return data as Record<string, unknown>;
}

function idOf(data: unknown): number {
  const id = toId(payload(data).id);
  if (id === null) throw new Error(UNREADABLE);
  return id;
}

export function analyticsParams(days: number, templateId: number | null): AuditParams {
  return { days, template_id: templateId ?? undefined };
}

async function readAnalytics<T>(action: 'get_analytics_summary' | 'get_score_trends' | 'get_template_performance' | 'get_location_performance' | 'get_section_performance' | 'get_flagged_items_summary' | 'get_most_used_items', days: number, templateId: number | null, signal: AbortSignal, map: (data: unknown) => T): Promise<ApiFetched<T, AuditMeta>> {
  const { data, meta } = await auditRead<unknown>(action, analyticsParams(days, templateId), { signal });
  return { data: map(payload(data)), meta };
}

export function fetchAnalyticsSummary(days: number, templateId: number | null, signal: AbortSignal): Promise<ApiFetched<AnalyticsSummary, AuditMeta>> {
  return readAnalytics('get_analytics_summary', days, templateId, signal, parseAnalyticsSummary);
}

export function fetchScoreTrends(days: number, templateId: number | null, signal: AbortSignal): Promise<ApiFetched<ScorePoint[], AuditMeta>> {
  return readAnalytics('get_score_trends', days, templateId, signal, parseScoreTrends);
}

export function fetchTemplatePerformance(days: number, templateId: number | null, signal: AbortSignal): Promise<ApiFetched<PerformanceRow[], AuditMeta>> {
  return readAnalytics('get_template_performance', days, templateId, signal, parseTemplatePerformance);
}

export function fetchLocationPerformance(days: number, templateId: number | null, signal: AbortSignal): Promise<ApiFetched<PerformanceRow[], AuditMeta>> {
  return readAnalytics('get_location_performance', days, templateId, signal, parseLocationPerformance);
}

export function fetchSectionPerformance(days: number, templateId: number | null, signal: AbortSignal): Promise<ApiFetched<SectionPerformance[], AuditMeta>> {
  return readAnalytics('get_section_performance', days, templateId, signal, parseSectionPerformance);
}

export function fetchFlaggedItems(days: number, templateId: number | null, signal: AbortSignal): Promise<ApiFetched<FlaggedSummary, AuditMeta>> {
  return readAnalytics('get_flagged_items_summary', days, templateId, signal, parseFlaggedItems);
}

export function fetchMostUsedItems(days: number, templateId: number | null, signal: AbortSignal): Promise<ApiFetched<MostUsed, AuditMeta>> {
  return readAnalytics('get_most_used_items', days, templateId, signal, parseMostUsedItems);
}

export function activityParams(filters: ActivityFilters): AuditParams {
  return {
    user_id: filters.userId ?? undefined,
    action_type: filters.actionType || undefined,
    date_from: filters.dateFrom || undefined,
    date_to: filters.dateTo || undefined,
    page: filters.page,
  };
}

/** One page of `get_activity_log`. Dates are sent, as on the website, and the page is shown as the server returned it. */
export async function fetchActivity(filters: ActivityFilters, signal: AbortSignal): Promise<ApiFetched<ActivityPage, AuditMeta>> {
  const { data, meta } = await auditRead<unknown>('get_activity_log', activityParams(filters), { signal });
  return { data: parseActivityPage(payload(data)), meta };
}

export async function fetchSettings(signal: AbortSignal): Promise<ApiFetched<SettingsMap, AuditMeta>> {
  const { data, meta } = await auditRead<unknown>('get_settings', undefined, { signal });
  return { data: parseSettings(payload(data)), meta };
}

export async function fetchSystemSettings(signal: AbortSignal): Promise<ApiFetched<SettingsMap, AuditMeta>> {
  const { data, meta } = await auditRead<unknown>('get_system_settings', undefined, { signal });
  return { data: parseSettings(payload(data)), meta };
}

export async function fetchPortalUsers(signal: AbortSignal): Promise<ApiFetched<ReturnType<typeof parsePortalUsers>, AuditMeta>> {
  const { data, meta } = await auditRead<unknown>('get_portal_users', undefined, { signal });
  return { data: parsePortalUsers(payload(data)), meta };
}

export async function fetchRoles(signal: AbortSignal): Promise<ApiFetched<RolesAnswer, AuditMeta>> {
  const { data, meta } = await auditRead<unknown>('get_roles', undefined, { signal });
  return { data: parseRoles(payload(data)), meta };
}

export async function fetchEmailTemplates(signal: AbortSignal): Promise<ApiFetched<EmailTemplate[], AuditMeta>> {
  const { data, meta } = await auditRead<unknown>('get_email_templates', undefined, { signal });
  return { data: parseEmailTemplates(payload(data)), meta };
}

export async function fetchEmailTemplate(id: number, signal: AbortSignal): Promise<ApiFetched<EmailTemplate, AuditMeta>> {
  const { data, meta } = await auditRead<unknown>('get_email_template', { id }, { signal });
  const template = parseEmailTemplateAnswer(payload(data));
  if (template === null) throw new Error(UNREADABLE);
  return { data: template, meta };
}

export async function saveLocation(draft: LocationDraft, idempotencyKey?: string): Promise<number> {
  const { data } = await auditWrite('save_location', locationPayload(draft), { idempotencyKey });
  return idOf(data);
}

export async function deleteLocation(id: number, idempotencyKey?: string): Promise<void> {
  await auditWrite('delete_location', { id }, { idempotencyKey });
}

export async function saveAuditSettings(values: Record<string, string>, edits: Record<string, string>, idempotencyKey?: string): Promise<void> {
  await auditWrite('save_settings', settingsPayload(values, edits), { idempotencyKey });
}

export async function saveSystemSettings(values: { company_name: string; scoring_method: string }, idempotencyKey?: string): Promise<void> {
  await auditWrite('save_system_settings', systemPayload(values), { idempotencyKey });
}

export async function saveNotificationPrefs(prefs: Record<NotificationName, boolean>, idempotencyKey?: string): Promise<void> {
  await auditWrite('save_notification_prefs', notificationPayload(prefs), { idempotencyKey });
}

export async function saveEmailTemplate(draft: EmailDraft, id: number | null, idempotencyKey?: string): Promise<number> {
  const { data } = await auditWrite('save_email_template', emailTemplatePayload(draft, id), { idempotencyKey });
  return idOf(data);
}

export async function deleteEmailTemplate(id: number, idempotencyKey?: string): Promise<void> {
  await auditWrite('delete_email_template', { id }, { idempotencyKey });
}
