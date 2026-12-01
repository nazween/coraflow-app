/**
 * The bodies the settings screens send to `settings_save` and `access_save`, exactly in the shape the website sends them
 * (`fsms.js`): one section or one item a call, and a part of it the screen did not open sent as it was loaded, so the server
 * saves it unchanged. Every function returns a copy: the object that was loaded is never changed by making a body.
 */
import type { Person } from '@/features/opskit';

import {
  parseClockList,
  type AccessPerson,
  type AccessRole,
  type AreaFormValues,
  type CheckItem,
  type Limits,
  type OutletFormValues,
  type RosterFormValues,
  type RosterMember,
  type SettingsOutlet,
  type SettingsUnit,
  type UnitFormValues,
} from './schemas';

// ---------------------------------------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------------------------------------

/** An outlet as `settings_save` takes it (`section: "outlet"`). `forms` and `services` are sent when they were looked at. */
export interface OutletItem {
  id?: number;
  name: string;
  sort_order?: number;
  is_active: boolean;
  forms?: string[];
  services?: string[];
}

/** A piece of equipment (`section: "unit"`). */
export interface UnitItem {
  id?: number;
  outlet_id: number;
  name: string;
  type: string;
  has_display: boolean;
  /** `HH:MM` each; empty means the form's own check times. */
  check_times: string[];
  is_active: boolean;
}

/** A cleaning area (`section: "check_item"`). */
export interface CheckItemBody {
  id?: number;
  outlet_id: number;
  name: string;
  /** `D`, `W` or `M`. */
  frequency: string;
  sort_order?: number;
  is_active: boolean;
}

/** A team member of the hygiene roster (`section: "staff"`). */
export interface RosterItem {
  id?: number;
  outlet_id: number;
  name: string;
  is_active: boolean;
}

export type SettingsSaveBody =
  | { section: 'outlet'; item: OutletItem }
  | { section: 'unit'; item: UnitItem }
  | { section: 'check_item'; item: CheckItemBody }
  | { section: 'staff'; item: RosterItem }
  | { section: 'limits'; limits: Limits }
  | { section: 'times'; service_times: Record<string, string>; form_times: Record<string, string[]> };

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** The whole of the limits, as loaded with the changes made to a copy of them. The server keeps only what this holds. */
export function limitsPayload(limits: Limits): Extract<SettingsSaveBody, { section: 'limits' }> {
  return { section: 'limits', limits: copy(limits) };
}

/** The number a limit field holds (the schema has made sure it is one the server takes). */
export const limitValue = (text: string): number => Number(text.trim());

/** The three service starts and the check times of every timed record form: the server replaces both with what this holds. */
export function timesPayload(
  serviceTimes: Record<string, string>,
  formTimes: Record<string, string[]>,
): Extract<SettingsSaveBody, { section: 'times' }> {
  return { section: 'times', service_times: { ...serviceTimes }, form_times: copy(formTimes) };
}

/** The whole item of an outlet, with the parts this screen changed. */
export function outletItem(
  outlet: SettingsOutlet,
  patch: Partial<Pick<SettingsOutlet, 'name' | 'sort_order' | 'is_active' | 'forms' | 'services'>> = {},
): OutletItem {
  return {
    id: outlet.id,
    name: (patch.name ?? outlet.name).trim(),
    sort_order: patch.sort_order ?? outlet.sort_order,
    is_active: patch.is_active ?? outlet.is_active,
    services: [...(patch.services ?? outlet.services)],
    forms: [...(patch.forms ?? outlet.forms)],
  };
}

/** A new outlet: the website asks for its name only. It starts active. */
export function newOutletItem(name: string): OutletItem {
  return { name: name.trim(), is_active: true };
}

/** The form values of a new outlet, for when its order is typed too. */
export function outletOrder(values: OutletFormValues): number {
  return Number(values.order.trim() || 0);
}

/** The whole item of a piece of equipment. `times` is the text of the check times field. */
export function unitItem(unit: SettingsUnit, patch: Partial<Omit<SettingsUnit, 'check_times'>> & { times?: string } = {}): UnitItem {
  const { times, ...rest } = patch;
  return {
    id: unit.id,
    outlet_id: rest.outlet_id ?? unit.outlet_id,
    name: (rest.name ?? unit.name).trim(),
    type: rest.type ?? unit.type,
    has_display: rest.has_display ?? unit.has_display,
    check_times: times === undefined ? [...unit.check_times] : parseClockList(times),
    is_active: rest.is_active ?? unit.is_active,
  };
}

export function newUnitItem(values: UnitFormValues): UnitItem {
  return {
    outlet_id: values.outlet_id,
    name: values.name.trim(),
    type: values.type,
    has_display: values.display,
    check_times: parseClockList(values.times),
    is_active: values.active,
  };
}

/** Everything the website sends for one cleaning area (it sends all of it to switch one on or off). */
export function checkItemBody(item: CheckItem, patch: Partial<CheckItem> = {}): CheckItemBody {
  return {
    id: item.id,
    outlet_id: patch.outlet_id ?? item.outlet_id,
    name: (patch.name ?? item.name).trim(),
    frequency: patch.frequency ?? item.frequency,
    sort_order: patch.sort_order ?? item.sort_order,
    is_active: patch.is_active ?? item.is_active,
  };
}

export function newAreaBody(values: AreaFormValues): CheckItemBody {
  return { outlet_id: values.outlet_id, name: values.name.trim(), frequency: values.frequency, is_active: true };
}

export function rosterBody(member: RosterMember, patch: Partial<RosterMember> = {}): RosterItem {
  return {
    id: member.id,
    outlet_id: patch.outlet_id ?? member.outlet_id,
    name: (patch.name ?? member.name).trim(),
    is_active: patch.is_active ?? member.is_active,
  };
}

export function newRosterBody(values: RosterFormValues): RosterItem {
  return { outlet_id: values.outlet_id, name: values.name.trim(), is_active: true };
}

/**
 * The list with `id` moved one place up (`-1`) or down (`1`) among the rows of its own outlet. A list is grouped by outlet,
 * so those are its neighbours; nothing moves at either end of the group, or for an id that is not on the list.
 */
export function moveItem<T extends { id: number; outlet_id: number }>(items: readonly T[], id: number, direction: -1 | 1): T[] {
  const next = [...items];
  const from = next.findIndex((item) => item.id === id);
  if (from < 0) return next;
  const outletId = next[from].outlet_id;
  const to = direction === -1 ? from - 1 : from + 1;
  if (to < 0 || to >= next.length || next[to].outlet_id !== outletId) return next;
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

/**
 * The whole list with the rows of one outlet replaced by `next` (that outlet's rows as the screen shows them now), in their new
 * order. The rows of every other outlet stay where they are: a list is edited one outlet at a time.
 */
export function replaceOutletRows<T extends { outlet_id: number }>(items: readonly T[], outletId: number, next: readonly T[]): T[] {
  const others = items.filter((item) => item.outlet_id !== outletId);
  const firstAt = items.findIndex((item) => item.outlet_id === outletId);
  if (firstAt < 0) return [...items, ...next];
  // The outlet's rows go back in at the place of its first row, so the other outlets keep their order around them.
  const before = items.slice(0, firstAt).filter((item) => item.outlet_id !== outletId);
  return [...before, ...next, ...others.slice(before.length)];
}

/**
 * A draft that is being changed, brought up to date with what the server holds now: a row the server no longer lists is
 * dropped, a row it has that the draft does not know (added meanwhile) is taken in at the end, and every other row keeps the
 * change made to it here.
 */
export function mergeLoaded<T extends { id: number }>(draft: readonly T[], loaded: readonly T[]): T[] {
  const there = new Set(loaded.map((item) => item.id));
  const known = new Set(draft.map((item) => item.id));
  return [...draft.filter((item) => there.has(item.id)), ...loaded.filter((item) => !known.has(item.id))];
}

/** Each place of a checklist is ten apart, so an area can later be put between two others. */
export const ORDER_STEP = 10;

/**
 * The saves of a new order of one outlet's cleaning areas. `order` is the ids of the areas as the screen lists them now. Nothing
 * is sent when that is the order already saved, or when `order` is not exactly the areas of the outlet.
 */
export type CheckItemSave = { section: 'check_item'; item: CheckItemBody };

export function reorderBodies(items: readonly CheckItem[], outletId: number, order: readonly number[]): CheckItemSave[] {
  const ofOutlet = items.filter((item) => item.outlet_id === outletId);
  if (ofOutlet.length !== order.length) return [];
  const same = ofOutlet.every((item, index) => item.id === order[index]);
  if (same) return [];
  const bodies: CheckItemSave[] = [];
  order.forEach((id, index) => {
    const item = ofOutlet.find((candidate) => candidate.id === id);
    const place = (index + 1) * ORDER_STEP;
    if (item && item.sort_order !== place) bodies.push({ section: 'check_item', item: checkItemBody(item, { sort_order: place }) });
  });
  return bodies;
}

/**
 * The saves of a cleaning checklist the admin changed: every area switched on or off, and every area of an outlet whose order
 * changed (one save for an area that is both, holding both changes). `draft` is the loaded list as the screen shows it now: its
 * order is the new order.
 */
export function checklistBodies(loaded: readonly CheckItem[], draft: readonly CheckItem[]): SettingsSaveBody[] {
  const bodies: SettingsSaveBody[] = [];
  const saved = new Set<number>();
  for (const outletId of new Set(draft.map((item) => item.outlet_id))) {
    // The order on screen now, judged against the order that was saved.
    const order = draft.filter((item) => item.outlet_id === outletId).map((item) => item.id);
    for (const moved of reorderBodies(loaded, outletId, order)) {
      const id = moved.item.id;
      if (id === undefined) continue;
      saved.add(id);
      // The area as it is on screen now (its tick may have changed too), with its new place.
      const current = draft.find((item) => item.id === id);
      bodies.push({ section: 'check_item', item: checkItemBody(current ?? (moved.item as CheckItem), { sort_order: moved.item.sort_order }) });
    }
  }
  for (const item of draft) {
    if (saved.has(item.id)) continue;
    const before = loaded.find((candidate) => candidate.id === item.id);
    if (before && before.is_active !== item.is_active) bodies.push({ section: 'check_item', item: checkItemBody(item) });
  }
  return bodies;
}

// ---------------------------------------------------------------------------------------------------------
// Access
// ---------------------------------------------------------------------------------------------------------

export interface AccessDraft {
  role: AccessRole;
  verify: boolean;
  forms: string[];
  outlets: number[];
}

/** A type, not an interface: the core of the module takes the body of every write as a record of unknown values, which only a type is. */
export type AccessSaveBody = {
  /** `users.id` of the person. */
  user_id: number;
  fsms_role: AccessRole;
  can_verify: boolean;
  forms: string[];
  /** Empty means every outlet. */
  outlets: number[];
};

/** Whether the person is an FSMS admin: a portal admin always is, whatever the FSMS role says (`FsmsService::isAdmin`). */
export function isAdminPerson(person: Pick<AccessPerson, 'portal_admin' | 'fsms_role'>): boolean {
  return person.portal_admin || person.fsms_role === 'admin';
}

/** What the server has for the person, as the sheet starts. */
export function accessDraftOf(person: Pick<AccessPerson, 'portal_admin' | 'fsms_role' | 'can_verify' | 'forms' | 'outlets'>): AccessDraft {
  return { role: isAdminPerson(person) ? 'admin' : 'user', verify: person.can_verify, forms: [...person.forms], outlets: [...person.outlets] };
}

export function accessBody(userId: number, draft: AccessDraft): AccessSaveBody {
  return { user_id: userId, fsms_role: draft.role, can_verify: draft.verify, forms: [...draft.forms], outlets: [...draft.outlets] };
}

/** The one line under a person's name, as the website writes it. */
export function accessSummary(
  person: Pick<AccessPerson, 'portal_admin' | 'fsms_role' | 'can_verify' | 'forms' | 'outlets'>,
  outlets: readonly { id: number; name: string }[],
): string {
  if (isAdminPerson(person)) return 'Admin: every form, every outlet, verifies, settings';
  const forms = person.forms.length ? `${person.forms.length} ${person.forms.length === 1 ? 'form' : 'forms'}` : 'No forms yet';
  const names = person.outlets.map((id) => outlets.find((outlet) => outlet.id === id)?.name ?? '').filter((name) => name !== '');
  const where = names.length ? names.join(', ') : 'every outlet';
  return [forms, where, person.can_verify ? 'verifies' : ''].filter((part) => part !== '').join(' · ');
}

/** Whether the search field's words are in the person's name, department, position or staff number. An empty search matches all. */
export function matches(person: Pick<AccessPerson, 'name' | 'department' | 'position' | 'employee_no'>, query: string): boolean {
  const wanted = query.trim().toLowerCase();
  if (wanted === '') return true;
  const text = [person.name, person.department ?? '', person.position ?? '', person.employee_no ?? ''].join(' ').toLowerCase();
  return text.includes(wanted);
}

/**
 * A person the staff picker found, as their sheet starts: nobody's forms and no outlet, and not someone who may open food safety,
 * until the server says otherwise (it refuses them with its own sentence if they cannot).
 */
export type SheetPerson = Omit<AccessPerson, 'id'> & { id: number | null };

export function pickedPerson(person: Person): SheetPerson {
  return {
    id: person.id,
    name: person.name,
    employee_no: person.staff_id,
    department: person.department ?? null,
    position: person.position ?? null,
    status: null,
    portal_admin: false,
    has_access: false,
    fsms_role: null,
    can_verify: false,
    forms: [],
    outlets: [],
  };
}
