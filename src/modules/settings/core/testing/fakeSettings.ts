/**
 * A stateful fake of the Settings endpoints for this module's tests. It answers like the portal's D-BE-09: every PUT answers
 * the fresh block of its tab, a partial switch set or a field out of range is a 422 that changes nothing, a gate-pass list
 * refuses an unknown staff ID, the mobile menu and the scraper write only what they are sent, and no answer ever holds a
 * secret. The Google API key it "stores" is kept in `secrets`, so a test can prove that one reached the server and that no
 * answer or screen gave it back. The overview is worked out from the state at every request, so it is always live.
 *
 * Only tests import this file. Everything in it is made up.
 */
import { ok, validationFailed, type FakeRequest, type FakeServer, type HandlerResult } from '@/testing';

export const BASE = '/admin/settings';
export const WHATSAPP_PATH = '/admin/notification-settings/whatsapp';

export interface Person {
  id: number;
  staff_id: string;
  name: string;
  department: string;
  position: string;
  avatar_url: string | null;
  status: 'Active' | 'Inactive';
}

/** The people the approver search can find. Staff IDs are made up. */
export const DIRECTORY: Person[] = [
  { id: 71, staff_id: 'TP9001', name: 'Test Buyer', department: 'Test Stores', position: 'Buyer', avatar_url: null, status: 'Active' },
  { id: 72, staff_id: 'TP9002', name: 'Test Cashier', department: 'Test Finance', position: 'Cashier', avatar_url: null, status: 'Active' },
  { id: 73, staff_id: 'TP9003', name: 'Test Controller', department: 'Test Finance', position: 'Controller', avatar_url: null, status: 'Active' },
  { id: 74, staff_id: 'TP9004', name: 'Test Storekeeper', department: 'Test Stores', position: 'Storekeeper', avatar_url: null, status: 'Active' },
  { id: 75, staff_id: 'TP9005', name: 'Test Gone', department: 'Test Stores', position: 'Buyer', avatar_url: null, status: 'Inactive' },
];

const MENU: [key: string, label: string, description: string, section: 'everyone' | 'managers' | 'admin', enabled: boolean][] = [
  ['profile', 'Profile', 'Profile page', 'everyone', true],
  ['service', 'Service $', 'Service charge balance', 'everyone', false],
  ['events', 'Events', 'Upcoming events', 'everyone', true],
  ['trips', 'Trips', 'Upcoming trips', 'everyone', true],
  ['activities', 'Activities', 'Activity calendar', 'everyone', true],
  ['calendar', 'Calendar', 'Resort calendar', 'everyone', true],
  ['noticeboard', 'Noticeboard', 'Staff notices', 'everyone', true],
  ['tasks', 'Tasks', 'Task management', 'everyone', true],
  ['attendance_sheets', 'Attendance', 'Monthly attendance sheets', 'everyone', true],
  ['score_predictor', 'National League', 'CCM National League 2026', 'everyone', true],
  ['my_passes', 'My passes', 'Exit pass history', 'everyone', true],
  ['password', 'Password', 'Change password', 'everyone', true],
  ['freedom_menu', 'Freedom Menu', 'Freedom shop menu', 'everyone', true],
  ['wifi', 'WiFi access', 'Staff WiFi codes', 'everyone', true],
  ['gate_pass', 'Gate pass', 'Gate pass management', 'everyone', true],
  ['service_charge', 'Service charge', 'Service charge details', 'everyone', true],
  ['city_ledger', 'City ledger', 'My city ledger charges', 'everyone', true],
  ['my_room', 'My room', 'My staff accommodation room', 'everyone', true],
  ['buggy', 'Buggy', 'Buggy maintenance requests', 'everyone', false],
  ['employees', 'Employees', 'Employee directory', 'managers', true],
  ['careers', 'Careers', 'Job postings and applicants', 'managers', true],
  ['reviews', 'Reviews', 'TripAdvisor mentions', 'managers', true],
  ['surveys', 'Surveys', 'HR staff surveys', 'managers', true],
  ['transport', 'Transport', 'Vehicle management', 'admin', false],
  ['city_ledger_admin', 'City ledger admin', 'Ledger administration', 'admin', true],
  ['audit', 'Audit', 'CoraAudit inspections', 'admin', true],
  ['fsms', 'Food safety', 'FSMS food safety records', 'admin', true],
  ['guestid', 'Guest ID', 'Guest identification', 'admin', true],
  ['guestid_devices', 'Guest ID devices', 'Device registration management', 'admin', false],
  ['housekeeping', 'Housekeeping', 'Room service and allocation', 'admin', true],
  ['accommodation', 'Accommodation', 'Staff rooms and allocation', 'admin', true],
];

export interface SettingsState {
  calendar: Record<string, boolean>;
  security: Record<string, number | boolean>;
  branding: Record<string, number | boolean | string>;
  gatePass: { purchasing: string[]; finance: string[] };
  menu: Record<string, boolean>;
  scraper: Record<string, { enabled: boolean; values: Record<string, string | null> }>;
  whatsapp: { enabled: boolean; connected: boolean; state: string; message: string };
  email: { visible: boolean; host: string | null; encryption: string | null };
  notifications: { email_enabled: boolean; whatsapp_enabled: boolean };
  feedSources: string[];
  departments: number;
  people: number;
  lastRun: string | null;
  /** The website page that has the Run now button. */
  runUrl: string | null;
}

export interface FakeSettings {
  state: SettingsState;
  /** The body GET /admin/settings answers right now (worked out from the state), for a test that holds the request. */
  overview(): Record<string, unknown>;
  /** The Google API key the portal "stored", by source. Never answered. */
  secrets: Record<string, string>;
  /**
   * While set, the form saves (PUT security, gate-pass, branding, scraper) wait for this promise before they do anything, so a
   * test can look at the screen while a save is out. Null by default.
   */
  gate: Promise<unknown> | null;
}

const SCRAPER_SOURCES = [
  { id: 'holidaycheck', label: 'HolidayCheck', kind: 'Web scraper', fields: [['hotel_id', 'Hotel ID', false]] },
  {
    id: 'booking',
    label: 'Booking.com',
    kind: 'Web scraper',
    fields: [
      ['hotel_pagename', 'Hotel page name', false],
      ['hotel_cc', 'Country code', false],
    ],
  },
  {
    id: 'agoda',
    label: 'Agoda',
    kind: 'Session scraper',
    fields: [
      ['property_id', 'Property ID', false],
      ['hotel_url', 'Hotel URL', false],
    ],
  },
  {
    id: 'google',
    label: 'Google Places',
    kind: 'API',
    fields: [
      ['api_key', 'API key', true],
      ['place_id', 'Place ID', false],
    ],
  },
] as const;

export function initialState(): SettingsState {
  return {
    calendar: { show_holidays: true, show_birthdays: true, show_trips: false, show_events: true, show_activities: true },
    security: {
      session_timeout: 120,
      otp_expiry_minutes: 5,
      otp_max_attempts: 3,
      max_job_applications_hour: 20,
      profile_photo_max_kb: 5120,
      cv_upload_max_kb: 5120,
      cache_ttl_seconds: 300,
      exitpass_lead_time_enabled: false,
      exitpass_lead_hours: 12,
    },
    branding: {
      default_pagination: 15,
      service_charge_months: 12,
      city_ledger_credit_limit: 500,
      city_ledger_tx_limit: 50,
      buggy_notes_max_length: 2000,
      calendar_items_per_page: 30,
      activity_title_max_length: 120,
      feed_youtube_url_max: 500,
      exitpass_whatsapp_poll: true,
      exitpass_exec_recipients: 'Test One, Test Two',
    },
    gatePass: { purchasing: ['TP9001'], finance: ['TP9002', 'TP9099'] },
    menu: Object.fromEntries(MENU.map(([key, , , , enabled]) => [key, enabled])),
    scraper: {
      holidaycheck: { enabled: true, values: { hotel_id: 'hotel-id-text' } },
      booking: { enabled: true, values: { hotel_pagename: null, hotel_cc: 'mv' } },
      agoda: { enabled: false, values: { property_id: '123456', hotel_url: 'https://agoda.example.test/hotel' } },
      google: { enabled: true, values: { api_key: 'stored', place_id: 'place-id-text' } },
    },
    whatsapp: { enabled: true, connected: false, state: 'close', message: 'WhatsApp is disconnected.' },
    email: { visible: true, host: 'smtp.example.test', encryption: 'tls' },
    notifications: { email_enabled: true, whatsapp_enabled: true },
    feedSources: ['tripadvisor', 'booking', 'google_places'],
    departments: 14,
    people: 268,
    lastRun: '2026-11-22T06:00:12+05:00',
    runUrl: 'https://portal.example.test/company/settings/page?tab=scraper',
  };
}

const bodyOf = (request: FakeRequest): Record<string, unknown> => (request.body ?? {}) as Record<string, unknown>;

const CALENDAR_KEYS = ['show_holidays', 'show_birthdays', 'show_trips', 'show_events', 'show_activities'];

const SECURITY_RULES: Record<string, [number, number]> = {
  session_timeout: [5, 1440],
  otp_expiry_minutes: [1, 60],
  otp_max_attempts: [1, 10],
  max_job_applications_hour: [1, 100],
  profile_photo_max_kb: [512, 20480],
  cv_upload_max_kb: [512, 20480],
  cache_ttl_seconds: [30, 3600],
  exitpass_lead_hours: [1, 72],
};

const BRANDING_RULES: Record<string, [number, number]> = {
  default_pagination: [5, 100],
  service_charge_months: [1, 36],
  city_ledger_credit_limit: [0, 50000],
  city_ledger_tx_limit: [10, 500],
  buggy_notes_max_length: [100, 10000],
  calendar_items_per_page: [10, 100],
  activity_title_max_length: [50, 500],
  feed_youtube_url_max: [100, 2000],
};

const isInt = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value);

function rangeErrors(body: Record<string, unknown>, rules: Record<string, [number, number]>): Record<string, string[]> {
  const fields: Record<string, string[]> = {};
  for (const [key, [min, max]] of Object.entries(rules)) {
    const value = body[key];
    if (!isInt(value) || value < min || value > max) fields[key] = [`The ${key} must be between ${min} and ${max}.`];
  }
  return fields;
}

function person(staffId: string) {
  return DIRECTORY.find((p) => p.staff_id.toLowerCase() === staffId.toLowerCase());
}

function approverRow(staffId: string) {
  const found = person(staffId);
  if (!found) return { id: null, staff_id: staffId, name: null, department: null, position: null, avatar_url: null, known: false };
  return {
    id: found.id,
    staff_id: found.staff_id,
    name: found.name,
    department: found.department,
    position: found.position,
    avatar_url: found.avatar_url,
    known: true,
  };
}

/** Adds the endpoints to `server` and answers the state they share. */
export function installSettings(server: FakeServer, initial: SettingsState = initialState()): FakeSettings {
  const fake: FakeSettings = { state: initial, secrets: {}, overview: () => ({}), gate: null };
  /** A form save that first waits for `fake.gate`, when a test has set one. */
  const gated =
    (handler: (request: FakeRequest) => HandlerResult) =>
    async (request: FakeRequest): Promise<HandlerResult> => {
      if (fake.gate) await fake.gate;
      return handler(request);
    };
  const s = () => fake.state;
  const idem = { idempotency: 'required' as const };

  const calendarAnswer = () => ({ ...s().calendar });
  const securityAnswer = () => ({ ...s().security });
  const brandingAnswer = () => ({ ...s().branding });
  const gateAnswer = () => ({
    purchasing_approvers: s().gatePass.purchasing.map(approverRow),
    finance_approvers: s().gatePass.finance.map(approverRow),
    purchasing_uses_default: s().gatePass.purchasing.length === 0,
    finance_uses_default: s().gatePass.finance.length === 0,
  });
  const menuAnswer = () => {
    const items = MENU.map(([key, label, description, section]) => ({ key, label, description, section, enabled: s().menu[key] }));
    return { items, shown: items.filter((item) => item.enabled).length, total: items.length };
  };
  const scraperAnswer = () => ({
    sources: SCRAPER_SOURCES.map((source) => ({
      id: source.id,
      label: source.label,
      kind: source.kind,
      enabled: s().scraper[source.id].enabled,
      fields: source.fields.map(([key, label, secret]) => ({
        key,
        label,
        secret,
        // A secret is never answered: only whether one is stored.
        value: secret ? null : s().scraper[source.id].values[key] ?? null,
        configured: s().scraper[source.id].values[key] != null,
      })),
    })),
    sources_enabled: Object.values(s().scraper).filter((source) => source.enabled).length,
    last_run: s().lastRun,
    last_result: { imported: 7, updated: 2, errors: 1, ran_at: s().lastRun },
    run_url: s().runUrl,
  });

  fake.overview = () => {
    const menu = menuAnswer();
    const gate = gateAnswer();
    return {
      general: { departments: s().departments },
      calendar: { shown: Object.values(s().calendar).filter(Boolean).length, total: 5 },
      branding: { default_pagination: s().branding.default_pagination, city_ledger_credit_limit: s().branding.city_ledger_credit_limit },
      notifications: s().notifications,
      email_authentication: s().email,
      feed: { enabled_sources: s().feedSources },
      scraper: { sources_enabled: scraperAnswer().sources_enabled, last_run: s().lastRun },
      permissions: { people: s().people },
      security: { session_timeout: s().security.session_timeout, otp_expiry_minutes: s().security.otp_expiry_minutes },
      gate_pass: {
        purchasing: gate.purchasing_approvers.length,
        finance: gate.finance_approvers.length,
        purchasing_uses_default: gate.purchasing_uses_default,
        finance_uses_default: gate.finance_uses_default,
      },
      mobile_menu: { shown: menu.shown, total: menu.total },
    };
  };
  server.get(BASE, () => ok(fake.overview()));

  server.get(WHATSAPP_PATH, () => ok({ ...s().whatsapp, checked_at: '2026-11-23T10:00:00+05:00' }));

  // --- calendar --------------------------------------------------------------------------------------------
  server.get(`${BASE}/calendar`, () => ok(calendarAnswer()));
  server.put(
    `${BASE}/calendar`,
    (request) => {
      const body = bodyOf(request);
      const fields: Record<string, string[]> = {};
      for (const key of CALENDAR_KEYS) if (typeof body[key] !== 'boolean') fields[key] = [`The ${key} field is required.`];
      if (Object.keys(fields).length > 0) return validationFailed(fields);
      for (const key of CALENDAR_KEYS) s().calendar[key] = body[key] as boolean;
      return ok(calendarAnswer());
    },
    idem,
  );
  server.post(
    `${BASE}/calendar/reset`,
    () => {
      for (const key of CALENDAR_KEYS) s().calendar[key] = true;
      return ok(calendarAnswer());
    },
    idem,
  );

  // --- security --------------------------------------------------------------------------------------------
  server.get(`${BASE}/security`, () => ok(securityAnswer()));
  server.put(
    `${BASE}/security`,
    gated((request) => {
      const body = bodyOf(request);
      const fields = rangeErrors(body, SECURITY_RULES);
      if (typeof body.exitpass_lead_time_enabled !== 'boolean') fields.exitpass_lead_time_enabled = ['The field is required.'];
      if (Object.keys(fields).length > 0) return validationFailed(fields);
      for (const key of [...Object.keys(SECURITY_RULES), 'exitpass_lead_time_enabled']) s().security[key] = body[key] as number | boolean;
      return ok(securityAnswer());
    }),
    idem,
  );

  // --- gate pass -------------------------------------------------------------------------------------------
  server.get(`${BASE}/gate-pass`, () => ok(gateAnswer()));
  server.get(`${BASE}/gate-pass/approver-search`, (request) => {
    const q = String(request.query.q ?? '').trim().toLowerCase();
    if (q.length < 2) return validationFailed({ q: ['The search needs at least 2 characters.'] });
    const found = DIRECTORY.filter(
      (p) =>
        p.status !== 'Inactive' &&
        (p.name.toLowerCase().includes(q) || p.staff_id.toLowerCase().includes(q) || p.department.toLowerCase().includes(q)),
    )
      .slice(0, 15)
      .map(({ id, staff_id, name, department, position, avatar_url }) => ({ id, staff_id, name, department, position, avatar_url }));
    return ok(found);
  });
  server.put(
    `${BASE}/gate-pass`,
    gated((request) => {
      const body = bodyOf(request);
      const fields: Record<string, string[]> = {};
      const clean: Record<string, string[]> = {};
      for (const list of ['purchasing_approvers', 'finance_approvers']) {
        const ids = body[list];
        if (!Array.isArray(ids)) {
          fields[list] = [`The ${list} field is required.`];
          continue;
        }
        clean[list] = [];
        ids.forEach((id, index) => {
          const found = typeof id === 'string' ? person(id) : undefined;
          if (!found) fields[`${list}.${index}`] = [`No employee has the staff ID ${String(id)}.`];
          else if (!clean[list].includes(found.staff_id)) clean[list].push(found.staff_id);
        });
      }
      if (Object.keys(fields).length > 0) return validationFailed(fields);
      s().gatePass = { purchasing: clean.purchasing_approvers, finance: clean.finance_approvers };
      return ok(gateAnswer());
    }),
    idem,
  );

  // --- branding --------------------------------------------------------------------------------------------
  server.get(`${BASE}/branding`, () => ok(brandingAnswer()));
  server.put(
    `${BASE}/branding`,
    gated((request) => {
      const body = bodyOf(request);
      const fields = rangeErrors(body, BRANDING_RULES);
      if (typeof body.exitpass_whatsapp_poll !== 'boolean') fields.exitpass_whatsapp_poll = ['The field is required.'];
      if (typeof body.exitpass_exec_recipients !== 'string' || body.exitpass_exec_recipients.trim() === '') {
        fields.exitpass_exec_recipients = ['The recipients are required.'];
      }
      if ('google_reviews_token' in body) fields.google_reviews_token = ['This field is not accepted here.'];
      if (Object.keys(fields).length > 0) return validationFailed(fields);
      for (const key of [...Object.keys(BRANDING_RULES), 'exitpass_whatsapp_poll', 'exitpass_exec_recipients']) {
        s().branding[key] = body[key] as number | boolean | string;
      }
      return ok(brandingAnswer());
    }),
    idem,
  );

  // --- mobile menu -----------------------------------------------------------------------------------------
  server.get(`${BASE}/mobile-menu`, () => ok(menuAnswer()));
  server.put(
    `${BASE}/mobile-menu`,
    (request) => {
      const items = bodyOf(request).items;
      if (typeof items !== 'object' || items === null || Object.keys(items).length === 0) {
        return validationFailed({ items: ['At least one item is required.'] });
      }
      const fields: Record<string, string[]> = {};
      for (const [key, value] of Object.entries(items as Record<string, unknown>)) {
        if (!(key in s().menu)) fields[`items.${key}`] = ['This item does not exist.'];
        else if (typeof value !== 'boolean') fields[`items.${key}`] = ['The value must be true or false.'];
      }
      if (Object.keys(fields).length > 0) return validationFailed(fields);
      for (const [key, value] of Object.entries(items as Record<string, boolean>)) s().menu[key] = value;
      return ok(menuAnswer());
    },
    idem,
  );

  // --- scraper ---------------------------------------------------------------------------------------------
  server.get(`${BASE}/scraper`, () => ok(scraperAnswer()));
  server.put(
    `${BASE}/scraper`,
    gated((request) => {
      const sources = bodyOf(request).sources as Record<string, Record<string, unknown>> | undefined;
      if (!sources || typeof sources !== 'object' || Object.keys(sources).length === 0) {
        return validationFailed({ sources: ['At least one source is required.'] });
      }
      const fields: Record<string, string[]> = {};
      for (const [id, changes] of Object.entries(sources)) {
        const known = SCRAPER_SOURCES.find((source) => source.id === id);
        if (!known) {
          fields[`sources.${id}`] = ['This source does not exist.'];
          continue;
        }
        for (const [key, value] of Object.entries(changes)) {
          if (key === 'enabled') continue;
          if (!known.fields.some(([name]) => name === key)) fields[`sources.${id}.${key}`] = ['This setting is not accepted.'];
          else if (typeof value !== 'string' || value.trim() === '') fields[`sources.${id}.${key}`] = ['A value is required.'];
          else if (key === 'hotel_cc' && !/^[A-Za-z]{2}$/.test(value)) fields[`sources.${id}.${key}`] = ['Use two letters.'];
        }
      }
      if (Object.keys(fields).length > 0) return validationFailed(fields);
      for (const [id, changes] of Object.entries(sources)) {
        for (const [key, value] of Object.entries(changes)) {
          if (key === 'enabled') s().scraper[id].enabled = value as boolean;
          else if (key === 'api_key') {
            fake.secrets[id] = String(value);
            s().scraper[id].values.api_key = 'stored';
          } else s().scraper[id].values[key] = String(value);
        }
      }
      return ok(scraperAnswer());
    }),
    idem,
  );

  return fake;
}
