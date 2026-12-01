/**
 * The calls of the Settings module's core tabs (wave-D.md section 5.8). Every answer is checked with a zod schema before a
 * screen sees it. All of them need `settings.access`; the server refuses anyone else with a 403.
 *
 *   GET  /admin/settings                              the top list: one small summary per tab
 *   GET|PUT /admin/settings/calendar                  five booleans, all required
 *   POST /admin/settings/calendar/reset               all five on
 *   GET|PUT /admin/settings/security                  nine fields with ranges
 *   GET|PUT /admin/settings/gate-pass                 {purchasing_approvers: staff_id[], finance_approvers: staff_id[]}
 *   GET  /admin/settings/gate-pass/approver-search?q= at least 2 characters, at most 15 people
 *   GET|PUT /admin/settings/branding                  ten fields
 *   GET|PUT /admin/settings/mobile-menu               PUT {items: {<key>: bool}}, only the keys sent are written
 *   GET|PUT /admin/settings/scraper                   PUT {sources: {<id>: {enabled?, <key>: text}}}, partial
 *   GET  /admin/notification-settings/whatsapp        the WhatsApp state; asked WITHOUT fresh=1 (the server's 30 s cache)
 *
 * Writes carry a new Idempotency-Key on every call (the client makes it). Nothing here runs a scraper (decision D19).
 */
import { api, type ApiMeta } from '@/lib/api';

import {
  approverSearchSchema,
  brandingSchema,
  calendarSchema,
  gatePassBody,
  gatePassSchema,
  mobileMenuSchema,
  overviewSchema,
  scraperSchema,
  securitySchema,
  whatsappStatusSchema,
  type Approver,
  type ApproverDraft,
  type Branding,
  type Calendar,
  type GatePass,
  type MobileMenu,
  type Overview,
  type Scraper,
  type Security,
  type WhatsAppStatus,
} from './schemas';

const BASE = '/admin/settings';

export interface Answer<T> {
  data: T;
  meta: ApiMeta;
}

async function read<T>(path: string, parse: (data: unknown) => T, signal?: AbortSignal, query?: Record<string, string>): Promise<Answer<T>> {
  const result = await api.get<unknown>(path, { signal, query });
  return { data: parse(result.data), meta: result.meta };
}

// --- reads -------------------------------------------------------------------------------------------------

export const fetchOverview = (signal?: AbortSignal) => read<Overview>(BASE, (d) => overviewSchema.parse(d), signal);
export const fetchCalendar = (signal?: AbortSignal) => read<Calendar>(`${BASE}/calendar`, (d) => calendarSchema.parse(d), signal);
export const fetchSecurity = (signal?: AbortSignal) => read<Security>(`${BASE}/security`, (d) => securitySchema.parse(d), signal);
export const fetchGatePass = (signal?: AbortSignal) => read<GatePass>(`${BASE}/gate-pass`, (d) => gatePassSchema.parse(d), signal);
export const fetchBranding = (signal?: AbortSignal) => read<Branding>(`${BASE}/branding`, (d) => brandingSchema.parse(d), signal);
export const fetchMobileMenu = (signal?: AbortSignal) =>
  read<MobileMenu>(`${BASE}/mobile-menu`, (d) => mobileMenuSchema.parse(d), signal);
export const fetchScraper = (signal?: AbortSignal) => read<Scraper>(`${BASE}/scraper`, (d) => scraperSchema.parse(d), signal);

/**
 * The WhatsApp state for the capsule on the Notifications row. It never sends `fresh=1`: the server answers from its
 * 30-second cache, so the top list cannot make the portal wait on the gateway at every open. ("Check status" on the
 * Notifications screen is the one place that asks for a fresh answer.)
 */
export const fetchWhatsAppStatus = (signal?: AbortSignal) =>
  read<WhatsAppStatus>('/admin/notification-settings/whatsapp', (d) => whatsappStatusSchema.parse(d), signal);

/** People whose name, staff ID or department contains `q` (at least 2 characters; the screen checks first). */
export async function searchApprovers(q: string, signal?: AbortSignal): Promise<Approver[]> {
  const result = await api.get<unknown>(`${BASE}/gate-pass/approver-search`, { signal, query: { q } });
  return approverSearchSchema.parse(result.data);
}

// --- writes ------------------------------------------------------------------------------------------------

/** Saves all five calendar switches and answers the fresh block. */
export async function saveCalendar(body: Calendar): Promise<Calendar> {
  const result = await api.put<unknown>(`${BASE}/calendar`, body);
  return calendarSchema.parse(result.data);
}

/** Switches all five on, and answers the fresh block. */
export async function resetCalendar(): Promise<Calendar> {
  const result = await api.post<unknown>(`${BASE}/calendar/reset`, {});
  return calendarSchema.parse(result.data);
}

export async function saveSecurity(body: Security): Promise<Security> {
  const result = await api.put<unknown>(`${BASE}/security`, body);
  return securitySchema.parse(result.data);
}

export async function saveBranding(body: Branding): Promise<Branding> {
  const result = await api.put<unknown>(`${BASE}/branding`, body);
  return brandingSchema.parse(result.data);
}

/** Saves both approver lists as staff IDs and answers the lists with the people behind them. */
export async function saveGatePass(draft: ApproverDraft): Promise<GatePass> {
  const result = await api.put<unknown>(`${BASE}/gate-pass`, gatePassBody(draft));
  return gatePassSchema.parse(result.data);
}

/** Flips one More-sheet switch. Only the key sent is written. */
export async function saveMobileMenuItem(key: string, enabled: boolean): Promise<MobileMenu> {
  const result = await api.put<unknown>(`${BASE}/mobile-menu`, { items: { [key]: enabled } });
  return mobileMenuSchema.parse(result.data);
}

/** What the scraper form sends: per source, the switch and/or the text keys that changed. Nothing else is touched. */
export type ScraperChanges = Record<string, { enabled?: boolean } & Record<string, string | boolean | undefined>>;

export async function saveScraper(sources: ScraperChanges): Promise<Scraper> {
  const result = await api.put<unknown>(`${BASE}/scraper`, { sources });
  return scraperSchema.parse(result.data);
}
