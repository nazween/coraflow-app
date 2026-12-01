/**
 * A stand-in for the admin side of food safety (task C-APP-FSMS-02), for tests only: the `report`, `settings_get` and `access_list`
 * reads, the `settings_save` and `access_save` writes, and the staff search of the events module that the access screen's picker
 * uses. It answers as the gateway does (the website's JSON without `status`, `meta: {tz, datetime_format}`, a refusal as 422 or 403
 * with the website's sentence, a write only with an Idempotency-Key) and it keeps to the website's rules for a save, so that a test
 * can follow a change from the press of Save to the answer. The data is in fixtures.ts.
 */
import { apiError, ok, type FakeReply, type FakeRequest, type FakeServer } from '@/testing';

import { FORMS, META, type Raw } from '../../board/testing/fixtures';
import { parseAccess } from '../schemas';
import { LIMIT_DEFAULTS, PEOPLE, STAFF_SEARCH, rawReport, rawSettings } from './fixtures';

export * from './fixtures';

// ---------------------------------------------------------------------------------------------------------
// The portal
// ---------------------------------------------------------------------------------------------------------

/** A refusal: the website's sentence and its status (422 unless it says 403). */
export interface Refusal {
  status?: number;
  message: string;
}

export interface AdminPortal {
  settings: Raw;
  /** The report of any outlet and month; a function answers per outlet and month. */
  report: Raw | ((outletId: number, month: string) => Raw);
  people: Raw[];
  staffSearch: Raw[];
  /** Refusals of the three reads. Null: the read answers. */
  refuseReport: Refusal | null;
  refuseSettings: Refusal | null;
  refuseAccess: Refusal | null;
  /** Refusals of the two writes: a fixed one, or one worked out from the body (null: the write is applied). */
  refuseSave: {
    settings_save?: Refusal | ((body: Raw) => Refusal | null);
    access_save?: Refusal | ((body: Raw) => Refusal | null);
  };
  /** The writes the server applied: `{action, body}`. */
  writes: { action: string; body: Raw }[];
  /** How many times each read was asked. */
  reads: Record<string, number>;
  /** The query of each read, as the server saw it. */
  queries: Record<string, Record<string, string | string[]>[]>;
}

const OUTLET_FORMS = Object.keys(FORMS).filter((key) => FORMS[key].scope === 'outlet');
const TIMED_FORMS = Object.keys(FORMS).filter((key) => Array.isArray(FORMS[key].schedule?.times));
const SERVICES = ['breakfast', 'lunch', 'dinner'];
const SERVICE_LABELS: Record<string, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner' };
const UNIT_TYPES = ['chiller', 'freezer', 'dishwasher'];

const one = (value: string | string[] | undefined): string => (Array.isArray(value) ? (value[0] ?? '') : (value ?? ''));
const validTime = (value: unknown): value is string => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const numeric = (value: unknown): value is number | string =>
  (typeof value === 'number' && Number.isFinite(value)) || (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)));
const times = (list: unknown): string[] | string => {
  const out: string[] = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const time = String(raw).trim();
    if (time === '') continue;
    if (!validTime(time)) return `${time} is not a time like 06:00`;
    out.push(time);
  }
  return [...new Set(out)].sort();
};
const nextId = (rows: Raw[]): number => rows.reduce((largest, row) => Math.max(largest, Number(row.id) || 0), 0) + 1;

/** What the website does with one `settings_save`: it changes the portal's settings, or it answers the sentence it refuses with. */
function applySettings(settings: Raw, body: Raw): Refusal | null {
  const section = String(body.section ?? '');
  const item: Raw = body.item ?? {};
  switch (section) {
    case 'outlet': {
      const name = String(item.name ?? '').trim();
      if (name === '') return { message: 'Outlet name is required' };
      const row = { name: name.slice(0, 120), sort_order: Number(item.sort_order ?? 0), is_active: !!item.is_active };
      let outlet = settings.outlets.find((candidate: Raw) => candidate.id === Number(item.id));
      if (!outlet) {
        outlet = { id: nextId(settings.outlets), forms: [], services: [...SERVICES] };
        settings.outlets.push(outlet);
      }
      Object.assign(outlet, row);
      if (item.forms !== undefined) outlet.forms = (Array.isArray(item.forms) ? item.forms : []).filter((form: unknown) => OUTLET_FORMS.includes(String(form)));
      if (item.services !== undefined) outlet.services = (Array.isArray(item.services) ? item.services : []).filter((s: unknown) => SERVICES.includes(String(s)));
      return null;
    }
    case 'unit': {
      const name = String(item.name ?? '').trim();
      const type = String(item.type ?? '');
      const outletId = Number(item.outlet_id ?? 0);
      if (name === '') return { message: 'Equipment name is required' };
      if (!UNIT_TYPES.includes(type)) return { message: 'Choose the kind of equipment' };
      if (!settings.outlets.some((candidate: Raw) => candidate.id === outletId)) return { message: 'Choose an outlet' };
      const checkTimes = times(item.check_times ?? []);
      if (typeof checkTimes === 'string') return { message: checkTimes };
      const row = {
        outlet_id: outletId,
        name: name.slice(0, 120),
        type,
        has_display: !!item.has_display,
        check_times: checkTimes,
        is_active: !!item.is_active,
      };
      const unit = settings.units.find((candidate: Raw) => candidate.id === Number(item.id));
      if (unit) Object.assign(unit, row);
      else settings.units.push({ id: nextId(settings.units), ...row });
      return null;
    }
    case 'check_item':
    case 'staff': {
      const list: Raw[] = section === 'check_item' ? settings.check_items : settings.staff;
      const name = String(item.name ?? '').trim();
      const outletId = Number(item.outlet_id ?? 0);
      if (name === '') return { message: section === 'check_item' ? 'Area name is required' : 'Name is required' };
      if (section === 'check_item' && !['D', 'W', 'M'].includes(String(item.frequency ?? ''))) return { message: 'Choose daily, weekly or monthly' };
      if (!settings.outlets.some((candidate: Raw) => candidate.id === outletId)) return { message: 'Choose an outlet' };
      const row: Raw = { outlet_id: outletId, name: name.slice(0, 160), is_active: !!item.is_active };
      if (section === 'check_item') {
        row.frequency = item.frequency;
        row.sort_order = Number(item.sort_order ?? 0);
      }
      const found = list.find((candidate: Raw) => candidate.id === Number(item.id));
      if (found) Object.assign(found, row);
      else list.push({ id: nextId(list), ...row, is_active: row.is_active ? 1 : 0 });
      // The website lists the areas of an outlet by their place, then by name.
      if (section === 'check_item') list.sort((a: Raw, b: Raw) => a.outlet_id - b.outlet_id || a.sort_order - b.sort_order || String(a.name).localeCompare(String(b.name)));
      return null;
    }
    case 'limits': {
      const clean: Raw = {};
      for (const [group, values] of Object.entries(body.limits ?? {})) {
        if (!(group in LIMIT_DEFAULTS)) continue;
        for (const [key, value] of Object.entries(values as Raw)) {
          if (!(key in LIMIT_DEFAULTS[group])) continue;
          if (!numeric(value) || Number(value) < -60 || Number(value) > 1000) return { message: `${group} / ${key} must be a number` };
          (clean[group] ??= {})[key] = Number(value);
        }
      }
      settings.limits = Object.fromEntries(
        Object.entries(LIMIT_DEFAULTS).map(([group, defaults]) => [group, { ...(defaults as Raw), ...(clean[group] ?? {}) }]),
      );
      return null;
    }
    case 'times': {
      const serviceTimes: Raw = {};
      for (const service of SERVICES) {
        const time = String(body.service_times?.[service] ?? '');
        if (!validTime(time)) return { message: `${SERVICE_LABELS[service]} start must be a time like 06:30` };
        serviceTimes[service] = time;
      }
      const formTimes: Raw = {};
      for (const [form, list] of Object.entries(body.form_times ?? {})) {
        if (!TIMED_FORMS.includes(form)) continue;
        const parsed = times(list);
        if (typeof parsed === 'string') return { message: parsed };
        if (parsed.length === 0) return { message: `${FORMS[form].label}: give at least one time` };
        formTimes[form] = parsed;
      }
      settings.service_times = serviceTimes;
      settings.form_times = formTimes;
      return null;
    }
    default:
      return { message: 'Unknown settings section' };
  }
}

/** What the website does with one `access_save`. */
function applyAccess(people: Raw[], body: Raw): Refusal | null {
  const person = people.find((candidate: Raw) => candidate.id === Number(body.user_id ?? 0));
  if (!person || !person.has_access) return { message: 'This person does not have FSMS access in the portal' };
  const role = body.fsms_role ?? 'user';
  if (!['admin', 'user'].includes(String(role))) return { message: 'Choose admin or user' };
  person.fsms_role = role;
  person.forms = Array.isArray(body.forms) ? body.forms.filter((form: unknown) => String(form) in FORMS) : [];
  person.outlets = Array.isArray(body.outlets) ? body.outlets.map(Number) : [];
  person.can_verify = !!body.can_verify;
  return null;
}

/** Adds the admin routes to a fake server and answers the portal state they read and change. */
export function installAdminRoutes(server: FakeServer, overrides: Partial<AdminPortal> = {}): AdminPortal {
  const portal: AdminPortal = {
    // A copy of its own: a save changes the portal of this server only, never the fixtures another test starts from.
    settings: copySettings(),
    report: rawReport(),
    people: PEOPLE.map((person) => ({ ...person, forms: [...person.forms], outlets: [...person.outlets] })),
    staffSearch: STAFF_SEARCH,
    refuseReport: null,
    refuseSettings: null,
    refuseAccess: null,
    refuseSave: {},
    writes: [],
    reads: {},
    queries: {},
    ...overrides,
  };

  const read = (name: string, request: FakeRequest) => {
    portal.reads[name] = (portal.reads[name] ?? 0) + 1;
    (portal.queries[name] ??= []).push(request.query);
  };
  const refusal = (refused: Refusal): FakeReply =>
    apiError(refused.status === 403 ? 'forbidden' : 'validation_failed', refused.message, refused.status ?? 422);
  const outlets = (): Raw[] => portal.settings.outlets;

  server.get('/fsms/read/report', (request) => {
    read('report', request);
    if (portal.refuseReport) return refusal(portal.refuseReport);
    const outletId = Number(one(request.query.outlet_id));
    if (!outlets().some((outlet) => outlet.id === outletId)) return apiError('forbidden', 'You do not work in this outlet', 403);
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(one(request.query.month)) ? one(request.query.month) : '';
    const report = typeof portal.report === 'function' ? portal.report(outletId, month) : portal.report;
    return ok({ report }, META);
  });

  server.get('/fsms/read/settings_get', (request) => {
    read('settings_get', request);
    if (portal.refuseSettings) return refusal(portal.refuseSettings);
    return ok(portal.settings, META);
  });

  server.get('/fsms/read/access_list', (request) => {
    read('access_list', request);
    if (portal.refuseAccess) return refusal(portal.refuseAccess);
    return ok({ people: portal.people }, META);
  });

  const write = (action: 'settings_save' | 'access_save', apply: (body: Raw) => Refusal | null, answer: () => unknown) => {
    server.post(
      `/fsms/write/${action}`,
      (request) => {
        const body = (request.body ?? {}) as Raw;
        const rule = portal.refuseSave[action];
        const refused = typeof rule === 'function' ? rule(body) : rule;
        if (refused) return refusal(refused);
        const failure = apply(body);
        if (failure) return refusal(failure);
        portal.writes.push({ action, body });
        return ok(answer(), META);
      },
      { idempotency: 'required' },
    );
  };

  write('settings_save', (body) => applySettings(portal.settings, body), () => portal.settings);
  write('access_save', (body) => applyAccess(portal.people, body), () => ({ people: portal.people }));

  server.get('/events/staff-search', (request) => {
    const text = one(request.query.q).trim().toLowerCase();
    const found = text === '' ? portal.staffSearch : portal.staffSearch.filter((person) => `${person.name} ${person.staff_id}`.toLowerCase().includes(text));
    return ok(found.slice(0, Number(one(request.query.limit)) || 20));
  });

  return portal;
}

/** A deep copy of the made-up settings, for a test that must not share them with another. */
export function copySettings(): Raw {
  return JSON.parse(JSON.stringify(rawSettings()));
}

/** The made-up people as the app reads them. Null when the fixture stopped being an access list. */
export function parsePeople(): NonNullable<ReturnType<typeof parseAccess>> {
  const people = parseAccess({ people: PEOPLE });
  if (!people) throw new Error('the people did not parse');
  return people;
}
