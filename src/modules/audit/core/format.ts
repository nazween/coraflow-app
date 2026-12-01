/**
 * The words and groupings of the audit home and the inspections list (task C-APP-AUD-01): pure functions, no React.
 */
import type { LegacyZone } from '../dates';
import { auditDateTime, auditDay, auditInstant, auditTime, isAuditPast, toAuditDateTime } from '../dates';
import type { ActivityRow, InspectionStatus, InspectionSummary, SearchResult, UpcomingInspection, VillaSelection } from '../schemas';

// ---------------------------------------------------------------------------------------------------------
// How fresh the numbers are
// ---------------------------------------------------------------------------------------------------------

/**
 * "09:41", the Maldives clock of the moment an answer was read (a query's `dataUpdatedAt`), for "as of 09:41" beside a heading.
 * Null for a moment that is not one (nothing was read yet): a heading then shows no time rather than a wrong one.
 */
export function asOfText(updatedAt: number | null | undefined): string | null {
  if (typeof updatedAt !== 'number' || !Number.isFinite(updatedAt) || updatedAt <= 0) return null;
  return auditTime(toAuditDateTime(updatedAt)) || null;
}

// ---------------------------------------------------------------------------------------------------------
// Template families (the dashboard's tabs, the list's template filter)
// ---------------------------------------------------------------------------------------------------------

export interface FamilyInfo {
  /** The full name, for a screen reader and a heading. */
  label: string;
  /** The tab's own word: short, as the tabs share the width. */
  short: string;
  /** The template name the website filters the inspections list by (`template_name`), or null when it is not known. */
  templateName: string | null;
}

/** The three families the dashboard answers with today. Their order is the website's: Manager on Duty, Snagging, Minibar. */
const KNOWN_FAMILIES: Record<string, FamilyInfo> = {
  mod: { label: 'Manager on Duty', short: 'MOD', templateName: 'Manager on Duty' },
  snagging: { label: 'Snagging', short: 'Snagging', templateName: 'Snagging' },
  minibar_checklist: { label: 'Minibar checklist', short: 'Minibar', templateName: 'Minibar Checklist' },
};

const FAMILY_ORDER = Object.keys(KNOWN_FAMILIES);

function humanize(key: string): string {
  const words = key.replace(/[_-]+/g, ' ').trim();
  return words === '' ? 'Other' : words.charAt(0).toUpperCase() + words.slice(1);
}

/** The words of a family key the server sent. A key the app does not know is written out: `deep_clean` is "Deep clean". */
export function familyInfo(key: string): FamilyInfo {
  const known = Object.prototype.hasOwnProperty.call(KNOWN_FAMILIES, key) ? KNOWN_FAMILIES[key] : undefined;
  if (known) return known;
  const label = humanize(key);
  return { label, short: label, templateName: null };
}

export interface DashboardTab {
  /** `all`, or the family key the server sent. */
  value: string;
  label: string;
  /** What a screen reader says for the tab. */
  accessibilityLabel: string;
  /** The template name to open the inspections list on, or null for all templates. */
  templateName: string | null;
  inspections: InspectionSummary[];
}

/** The most tabs the dashboard shows (a segmented control holds five): "All" and up to four families. */
export const MAX_DASHBOARD_TABS = 5;

/**
 * The tabs of "Recent inspections": "All" (the ten latest), then one tab per template family the server returns, in the website's
 * order and then the server's own. A family with nothing in it still gets its tab, so the person sees that nothing is there.
 */
export function dashboardTabs(recent: InspectionSummary[], byTemplate: Record<string, InspectionSummary[]>): DashboardTab[] {
  const keys = Object.keys(byTemplate);
  const ordered = [...FAMILY_ORDER.filter((key) => keys.includes(key)), ...keys.filter((key) => !FAMILY_ORDER.includes(key))];
  const tabs: DashboardTab[] = [{ value: 'all', label: 'All', accessibilityLabel: 'All inspections', templateName: null, inspections: recent }];
  for (const key of ordered.slice(0, MAX_DASHBOARD_TABS - 1)) {
    const info = familyInfo(key);
    tabs.push({ value: key, label: info.short, accessibilityLabel: `${info.label} inspections`, templateName: info.templateName, inspections: byTemplate[key] ?? [] });
  }
  return tabs;
}

// ---------------------------------------------------------------------------------------------------------
// One inspection
// ---------------------------------------------------------------------------------------------------------

const VILLA_LABELS: Record<VillaSelection, string> = { BV: 'Beach Villa', LV: 'Lagoon Villa', BOTH: 'Both villas' };

export function villaLabel(villa: VillaSelection | null | undefined): string {
  return villa ? VILLA_LABELS[villa] : '';
}

/** The score as a whole percentage, "92%", or "" when there is none (an inspection in progress). */
export function scoreText(score: number | null | undefined): string {
  return typeof score === 'number' && Number.isFinite(score) ? `${Math.round(score)}%` : '';
}

/** What an inspection is called: its title, or its template's name, or a plain word. */
export function inspectionTitle(inspection: Pick<InspectionSummary, 'title' | 'template_name'>): string {
  return inspection.title.trim() !== '' ? inspection.title : inspection.template_name ?? 'Inspection';
}

/** "Test Inspector · Main kitchen · Beach Villa · 12 items": who, where, which villa, how many snagging items. */
export function inspectionSubtitle(inspection: InspectionSummary): string {
  const parts: string[] = [];
  if (inspection.inspector_name) parts.push(inspection.inspector_name);
  if (inspection.location_name) parts.push(inspection.location_name);
  if (inspection.template_name === 'Snagging') {
    const villa = villaLabel(inspection.villa_selection);
    if (villa !== '') parts.push(villa);
    if (typeof inspection.snagging_item_count === 'number') {
      parts.push(`${inspection.snagging_item_count} ${inspection.snagging_item_count === 1 ? 'item' : 'items'}`);
    }
  }
  return parts.join(' · ');
}

/** The day an inspection is filed under: when it was completed, else when it was started. "Sun 22 Nov", or "". */
export function inspectionDay(inspection: InspectionSummary, zone?: LegacyZone): string {
  return auditDay(inspection.completed_at ?? inspection.started_at, zone);
}

export const STATUS_WORDS = { in_progress: 'In progress', completed: 'Completed' } as const;

/** The website writes a status as its own word with a capital first letter ("In_progress", "On_hold"); the app writes words. */
export function statusWords(subtitle: string): string {
  const cleaned = subtitle.replace(/_+/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned === '' ? '' : cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

/**
 * The status of a search hit that is an inspection, or null when it does not say. The website's sentence names it
 * ("In_progress", "Completed"); when it does not, its address does: an inspection in progress opens the runner, a completed one the report.
 */
export function searchHitStatus(hit: Pick<SearchResult, 'type' | 'subtitle' | 'url'>): InspectionStatus | null {
  if (hit.type !== 'inspection') return null;
  const word = hit.subtitle.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (word === 'in_progress') return 'in_progress';
  if (word === 'completed') return 'completed';
  const path = hit.url.trim();
  if (/\/run\/\d+\/?(?:[?#].*)?$/.test(path)) return 'in_progress';
  if (/\/report\/\d+\/?(?:[?#].*)?$/.test(path)) return 'completed';
  return null;
}

/**
 * The second line of a search hit, or null when it has nothing to add: a template hit's "Template" repeats its group heading, and an
 * inspection's status is a pill with an icon and a word.
 */
export function searchHitSubtitle(hit: Pick<SearchResult, 'type' | 'subtitle' | 'url'>): string | null {
  if (hit.type === 'template') return null;
  const words = statusWords(hit.subtitle);
  if (words === '') return null;
  if (searchHitStatus(hit) !== null) return null;
  return words;
}

/** One sentence for a screen reader: "Manager on Duty - 22 Nov 2026, In progress, started Sun 22 Nov, 14:05 by Test Inspector". */
export function inspectionSpoken(inspection: InspectionSummary, zone?: LegacyZone): string {
  const parts = [inspectionTitle(inspection), STATUS_WORDS[inspection.status]];
  const score = scoreText(inspection.score);
  if (score !== '') parts.push(`score ${score}`);
  const when = auditDateTime(inspection.completed_at ?? inspection.started_at, zone);
  if (when !== '') parts.push(`${inspection.status === 'completed' ? 'completed' : 'started'} ${when}`);
  const subtitle = inspectionSubtitle(inspection);
  if (subtitle !== '') parts.push(subtitle);
  return parts.join(', ');
}

// ---------------------------------------------------------------------------------------------------------
// Upcoming inspections
// ---------------------------------------------------------------------------------------------------------

/** What an upcoming inspection is called: the schedule's title, or its template's name. */
export function upcomingTitle(item: UpcomingInspection): string {
  return item.title ?? item.template_name ?? 'Inspection';
}

/** "Test Inspector · Due Sun 22 Nov, 14:05"; "Not assigned" when nobody is. */
export function upcomingSubtitle(item: UpcomingInspection, zone?: LegacyZone): string {
  const due = auditDateTime(item.next_due, zone);
  return [item.assigned_name ?? 'Not assigned', due === '' ? null : `Due ${due}`].filter((part): part is string => part !== null).join(' · ');
}

/** True when the schedule's due time has already passed. */
export function upcomingIsLate(item: UpcomingInspection, zone?: LegacyZone, now?: number): boolean {
  return isAuditPast(item.next_due, zone, now);
}

/** Soonest first; a schedule with no readable due time goes last. */
export function sortUpcoming(items: UpcomingInspection[], zone?: LegacyZone): UpcomingInspection[] {
  return [...items].sort((a, b) => (auditInstant(a.next_due, zone) ?? Infinity) - (auditInstant(b.next_due, zone) ?? Infinity));
}

// ---------------------------------------------------------------------------------------------------------
// Recent activity
// ---------------------------------------------------------------------------------------------------------

const ACTIVITY_VERBS: Record<string, string> = {
  inspection_started: 'started an inspection',
  inspection_completed: 'completed an inspection',
  inspection_deleted: 'deleted an inspection',
  action_saved: 'saved an action',
  action_status_changed: "changed an action's status",
  action_deleted: 'deleted an action',
  issue_saved: 'saved an issue',
  issue_resolved: 'resolved an issue',
  issue_deleted: 'deleted an issue',
  investigation_saved: 'saved an investigation',
  investigation_deleted: 'deleted an investigation',
  template_saved: 'saved a template',
  template_archived: 'archived a template',
  system_settings_saved: 'saved the system settings',
  email_settings_saved: 'saved the mail settings',
  audit_user_updated: 'updated an audit user',
};

/** "Test Inspector completed an inspection". An action the app has no words for is written out from its code. */
export function activityText(row: Pick<ActivityRow, 'user_name' | 'action'>): string {
  const known = Object.prototype.hasOwnProperty.call(ACTIVITY_VERBS, row.action) ? ACTIVITY_VERBS[row.action] : undefined;
  const verb = known ?? (row.action.replace(/_/g, ' ').trim().toLowerCase() || 'did something');
  return `${row.user_name ?? 'The system'} ${verb}`;
}
