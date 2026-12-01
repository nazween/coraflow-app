/**
 * The live sub-lines of the top list: one short sentence per row, worked out from `GET /admin/settings`. Pure functions, so
 * a test can read every sentence without a screen. Plain English; no row says "nobody" about a list the portal fills with
 * its own default approvers.
 */
import type { Overview } from './schemas';

export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function generalSubtitle(overview: Overview): string {
  return plural(overview.general.departments, 'department', 'departments');
}

export function calendarSubtitle(overview: Overview): string {
  const { shown, total } = overview.calendar;
  return `${shown} of ${total} calendar items shown`;
}

export function brandingSubtitle(overview: Overview): string {
  const { default_pagination, city_ledger_credit_limit } = overview.branding;
  return `${default_pagination} per page · ledger credit limit ${city_ledger_credit_limit}`;
}

/** "Email and WhatsApp on · SMS off". SMS has no gateway in the app's world, so it is always off. */
export function notificationsSubtitle(overview: Overview): string {
  const { email_enabled, whatsapp_enabled } = overview.notifications;
  if (email_enabled && whatsapp_enabled) return 'Email and WhatsApp on · SMS off';
  if (!email_enabled && !whatsapp_enabled) return 'Email and WhatsApp off · SMS off';
  return email_enabled ? 'Email on · WhatsApp off · SMS off' : 'WhatsApp on · Email off · SMS off';
}

/** "smtp.example.test · TLS", or "Not set up" while no host is stored. */
export function emailAuthSubtitle(overview: Overview): string {
  const { host, encryption } = overview.email_authentication;
  if (!host) return 'Not set up';
  const how = encryption && encryption.toLowerCase() !== 'none' ? encryption.toUpperCase() : null;
  return how ? `${host} · ${how}` : host;
}

const SOURCE_LABELS: Record<string, string> = {
  tripadvisor: 'TripAdvisor',
  plyx: 'Plyx',
  booking: 'Booking.com',
  google: 'Google',
  google_places: 'Google',
  agoda: 'Agoda',
  holidaycheck: 'HolidayCheck',
  instagram: 'Instagram',
};

/** A review source's name: the known spelling, or its id in words. */
export function sourceLabel(id: string): string {
  const known = SOURCE_LABELS[id.toLowerCase()];
  if (known) return known;
  const words = id.replace(/[_-]+/g, ' ').trim();
  return words === '' ? id : words.charAt(0).toUpperCase() + words.slice(1);
}

/** "TripAdvisor, Booking.com, Google", or "No sources on". A name is listed once even when two ids share it. */
export function feedSubtitle(overview: Overview): string {
  const names = [...new Set(overview.feed.enabled_sources.map(sourceLabel))];
  return names.length === 0 ? 'No sources on' : names.join(', ');
}

export function scraperSubtitle(overview: Overview): string {
  const { sources_enabled } = overview.scraper;
  return `${sources_enabled} review ${sources_enabled === 1 ? 'source' : 'sources'} on`;
}

export function permissionsSubtitle(overview: Overview): string {
  return plural(overview.permissions.people, 'person', 'people');
}

export function securitySubtitle(overview: Overview): string {
  const { session_timeout, otp_expiry_minutes } = overview.security;
  return `Session ${session_timeout} min · code expires in ${otp_expiry_minutes} min`;
}

/** "Purchasing: 3 approvers · Finance: default approvers" (an empty list means the portal's own default approvers). */
export function gatePassSubtitle(overview: Overview): string {
  const part = (label: string, count: number, usesDefault: boolean) =>
    `${label}: ${usesDefault ? 'default approvers' : plural(count, 'approver', 'approvers')}`;
  const { purchasing, finance, purchasing_uses_default, finance_uses_default } = overview.gate_pass;
  return `${part('Purchasing', purchasing, purchasing_uses_default)} · ${part('Finance', finance, finance_uses_default)}`;
}

export function mobileMenuSubtitle(overview: Overview): string {
  const { shown, total } = overview.mobile_menu;
  return `${shown} of ${total} apps shown`;
}
