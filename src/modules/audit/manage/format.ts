/**
 * Words and status pills for schedules, assets and training. A status is an icon and a word.
 * There is no pause, play or trash icon in the set: paused uses `slash`, delete uses `x`.
 */
import type { IconName, PillTone } from '@/ui';

import { auditDateTime, auditDay, type LegacyZone } from '../dates';

import type { Asset, AssetCategory, AssetStatus, Frequency, ProgramCategory, Session, SessionStatus } from './schemas';

export interface StatusPill {
  label: string;
  icon: IconName;
  tone: PillTone;
}

const MALDIVES_OFFSET_MS = 5 * 60 * 60 * 1000;

/** The calendar day in Maldives (UTC+5, no daylight saving) of an instant. */
export function maldivesYmd(ms: number): string {
  const shifted = new Date(ms + MALDIVES_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Adds calendar days to a `YYYY-MM-DD` text. */
export function addCalendarDays(ymd: string, days: number): string {
  const [year, month, day] = ymd.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function ymdOf(value: string | null | undefined): string | null {
  if (!value) return null;
  const day = value.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}

/** "HH:MM" from the website's time text, or "". A leading space (the gap in "Y-m-d H:i:s") is ignored. */
export function clock(value: string | null | undefined): string {
  if (!value) return '';
  const match = /^(\d{2}):(\d{2})/.exec(value.trim());
  return match ? `${match[1]}:${match[2]}` : '';
}

export const WEEKDAYS = [
  { value: 0, label: 'Sunday' },
  { value: 1, label: 'Monday' },
  { value: 2, label: 'Tuesday' },
  { value: 3, label: 'Wednesday' },
  { value: 4, label: 'Thursday' },
  { value: 5, label: 'Friday' },
  { value: 6, label: 'Saturday' },
] as const;

export function weekdayLabel(day: number | null): string {
  return WEEKDAYS.find((item) => item.value === day)?.label ?? 'Day not set';
}

const FREQUENCY_PILLS: Record<Frequency, StatusPill> = {
  daily: { label: 'Daily', icon: 'clock', tone: 'teal' },
  weekly: { label: 'Weekly', icon: 'cal', tone: 'coral' },
  monthly: { label: 'Monthly', icon: 'calcheck', tone: 'sky' },
};

export function frequencyPill(frequency: Frequency): StatusPill {
  return FREQUENCY_PILLS[frequency];
}

export function activePill(active: boolean): StatusPill {
  return active ? { label: 'Active', icon: 'check', tone: 'teal' } : { label: 'Paused', icon: 'slash', tone: 'grey' };
}

export function scheduleTitle(title: string, templateName: string | null): string {
  const own = title.trim();
  return own !== '' ? own : templateName ?? 'Schedule';
}

export function scheduleDetail(input: {
  frequency: Frequency;
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  timeOfDay: string | null;
  templateName: string | null;
  locationName: string | null;
  assignedName: string | null;
  nextDue: string | null;
  zone?: LegacyZone;
}): string {
  const weekdayName = WEEKDAYS.some((item) => item.value === input.dayOfWeek) ? weekdayLabel(input.dayOfWeek) : undefined;
  const when = input.frequency === 'weekly' ? (weekdayName ? `Every ${weekdayName}` : 'Day not set') : input.frequency === 'monthly' ? `Day ${input.dayOfMonth ?? 1}` : 'Every day';
  const time = clock(input.timeOfDay);
  const next = input.nextDue ? auditDateTime(input.nextDue, input.zone) : '';
  return [input.templateName, input.locationName ?? 'No location', input.assignedName ?? 'Unassigned', when, time === '' ? null : `at ${time}`, next === '' ? null : `Next ${next}`]
    .filter((part): part is string => part !== null && part !== '')
    .join(' · ');
}

const CATEGORY_LABELS: Record<AssetCategory, string> = {
  equipment: 'Equipment',
  facility: 'Facility',
  vehicle: 'Vehicle',
  it: 'IT',
  other: 'Other',
};

export function assetCategoryLabel(category: AssetCategory): string {
  return CATEGORY_LABELS[category];
}

const ASSET_PILLS: Record<AssetStatus, StatusPill> = {
  active: { label: 'Active', icon: 'check', tone: 'teal' },
  maintenance: { label: 'Maintenance', icon: 'gear', tone: 'coral' },
  retired: { label: 'Retired', icon: 'slash', tone: 'grey' },
};

export function assetStatusPill(status: AssetStatus): StatusPill {
  return ASSET_PILLS[status];
}

/** The website treats a due day of today as overdue (`next_inspection_due <= today`). */
export function assetOverdue(due: string | null, now = Date.now()): boolean {
  const day = ymdOf(due);
  return day !== null && day <= maldivesYmd(now);
}

export const OVERDUE_PILL: StatusPill = { label: 'Overdue', icon: 'alert', tone: 'danger' };

export function assetDetail(asset: Asset, zone?: LegacyZone): string {
  const due = asset.next_inspection_due ? auditDay(asset.next_inspection_due, zone) : '';
  return [assetCategoryLabel(asset.category), asset.location_name ?? 'No location', asset.serial_number, due === '' ? null : `Next ${due}`]
    .filter((part): part is string => part !== null && part !== '')
    .join(' · ');
}

const PROGRAM_LABELS: Record<ProgramCategory, string> = {
  Safety: 'Safety',
  Compliance: 'Compliance',
  Operational: 'Operational',
  Onboarding: 'Onboarding',
  Service: 'Service excellence',
  Other: 'Other',
};

export function programCategoryLabel(category: ProgramCategory): string {
  return PROGRAM_LABELS[category];
}

export function programPill(category: ProgramCategory): StatusPill {
  return { label: programCategoryLabel(category), icon: 'book', tone: 'sky' };
}

export function mandatoryPill(): StatusPill {
  return { label: 'Mandatory', icon: 'alert', tone: 'coral' };
}

export function programDetail(input: { category: ProgramCategory; hours: number | null; sessions: number; mandatory: boolean }): string {
  const hours = input.hours === null ? null : input.hours === 1 ? '1 hour' : `${input.hours} hours`;
  const sessions = input.sessions === 1 ? '1 session' : `${input.sessions} sessions`;
  return [programCategoryLabel(input.category), hours, sessions, input.mandatory ? 'Mandatory' : 'Optional'].filter((part): part is string => part !== null).join(' · ');
}

const SESSION_PILLS: Record<SessionStatus, StatusPill> = {
  scheduled: { label: 'Scheduled', icon: 'clock', tone: 'sky' },
  completed: { label: 'Completed', icon: 'check', tone: 'teal' },
  cancelled: { label: 'Cancelled', icon: 'x', tone: 'danger' },
};

export function sessionStatusPill(status: SessionStatus): StatusPill {
  return SESSION_PILLS[status];
}

export function sessionTitle(session: Pick<Session, 'program_name'>): string {
  return session.program_name ?? 'Session';
}

export function sessionDetail(session: Session, zone?: LegacyZone): string {
  const when = session.scheduled_date ? auditDateTime(session.scheduled_date, zone) : '';
  const people = session.attendee_count === null ? null : session.attendee_count === 1 ? '1 person' : `${session.attendee_count} people`;
  return [session.instructor ?? 'No trainer', when === '' ? null : when, session.location ?? 'No location', people].filter((part): part is string => part !== null && part !== '').join(' · ');
}

/** The website's certification marks: none or a future day is Valid, today or earlier is Expired, within 30 days is Expiring. */
export function certMark(until: string | null, now = Date.now()): StatusPill {
  const day = ymdOf(until);
  if (day === null) return { label: 'Valid', icon: 'check', tone: 'teal' };
  const today = maldivesYmd(now);
  if (day <= today) return { label: 'Expired', icon: 'alert', tone: 'danger' };
  if (day <= addCalendarDays(today, 30)) return { label: 'Expiring', icon: 'clock', tone: 'coral' };
  return { label: 'Valid', icon: 'check', tone: 'teal' };
}

export function certDetail(input: { programName: string | null; score: number | null; until: string | null; zone?: LegacyZone }): string {
  const until = input.until ? auditDay(input.until, input.zone) : '';
  return [input.programName ?? 'Programme', input.score === null ? null : `Score ${input.score}%`, until === '' ? 'No expiry' : `Until ${until}`]
    .filter((part): part is string => part !== null)
    .join(' · ');
}

/** Splits a stored session date into the date field's day and the time field's clock. */
export function splitSessionWhen(value: string | null): { day: string; time: string } {
  if (!value) return { day: '', time: '09:00' };
  const day = ymdOf(value) ?? '';
  const time = clock(value.slice(10));
  return { day, time: time === '' ? '09:00' : time };
}
