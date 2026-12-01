/**
 * The words the settings screens write the server's data in, and the shapes they lay it out in: counts under a row's title, the
 * names of limit keys and groups, the units of the limits, how the limits are laid out in rows, which kitchen forms belong to the
 * same group, which forms a person can be given, and the fields of the times screen. Pure functions, unit tested, with nothing of
 * React in them.
 */
import type { FormDef, FsmsBootstrap } from '../schemas';
import { FREQUENCY_LABELS, limitField, type CheckFrequency, type FsmsSettings, type LimitField, type Limits, type NamedField } from './schemas';

/** "2 outlets", "1 outlet". */
export function pluralText(count: number, noun: string): string {
  return `${count} ${count === 1 ? noun : `${noun}s`}`;
}

/** "2 outlets · 1 switched off"; nothing is said about the ones that are off when they all are on. */
export function countText(total: number, switchedOff: number, noun: string): string {
  return switchedOff > 0 ? `${pluralText(total, noun)} · ${switchedOff} switched off` : pluralText(total, noun);
}

/** A server word turned into a label, as the website shows it: `dry_store` becomes "Dry store". */
export function humanize(word: string): string {
  const text = word.replace(/_/g, ' ').trim();
  return text === '' ? word : text.charAt(0).toUpperCase() + text.slice(1);
}

export function frequencyLabel(frequency: string): string {
  return FREQUENCY_LABELS[frequency as CheckFrequency] ?? humanize(frequency);
}

/** The services an outlet runs: "Breakfast, Lunch, Dinner", or "no services". */
export function servicesText(services: readonly string[], labels: Record<string, string>): string {
  const names = services.map((service) => labels[service] ?? humanize(service));
  return names.length ? names.join(', ') : 'no services';
}

/** The check times of a piece of equipment: the times, or "the form's check times" when it has none of its own. */
export function checkTimesText(times: readonly string[]): string {
  return times.length ? times.join(', ') : "the form's check times";
}

// ---------------------------------------------------------------------------------------------------------
// The limits
// ---------------------------------------------------------------------------------------------------------

/**
 * The unit of a limit, read from how `FsmsForms::evaluate()` compares each one (temperatures in °C, humidity in %, sanitizer in
 * ppm, pH, and time in days, hours or minutes). A limit that is not listed here has no unit rather than a wrong one: the server
 * sends none.
 */
const LIMIT_UNITS: Record<string, Record<string, string>> = {
  dry_store: { temp_min: '°C', temp_max: '°C', temp_op: '°C', rh_max: '%', rh_op: '%' },
  sanitizer: { ppm_min: 'ppm', ppm_max: 'ppm' },
  veg_sanitising: { veg_ppm: 'ppm', egg_ppm: 'ppm', afvt_min: '', afvt_max: '' },
  sushi: { target: 'pH', cl: 'pH' },
  ph_meter: { tolerance: 'pH' },
  thawing: { min: '°C', max: '°C', use_days: 'days' },
  cooling: { start_min: '°C', two_hour_max: '°C', end_max: '°C', total_hours: 'hours' },
  blast: { start_min: '°C', end_max: '°C', minutes: 'minutes' },
};
const CELSIUS_GROUPS = new Set(['chiller', 'freezer', 'dishwasher', 'cooking', 'buffet_cold', 'buffet_hot', 'thermometer']);

export function limitUnit(group: string, key: string): string {
  if (LIMIT_UNITS[group] && key in LIMIT_UNITS[group]) return LIMIT_UNITS[group][key];
  return CELSIUS_GROUPS.has(group) ? '°C' : '';
}

/** One row of the limits table: a single limit, or a minimum and a maximum side by side. */
export interface LimitRow {
  key: string;
  title: string;
  unit: string;
  fields: LimitField[];
}

export interface LimitGroup {
  group: string;
  title: string;
  rows: LimitRow[];
}

/**
 * The limits as rows, in the order the server lists the groups and their keys. A `min` and `max` (or `<name>_min` and
 * `<name>_max`) share a row with two numeric fields; every other limit is a row of its own.
 */
export function limitGroups(limits: Limits, defaults: Limits): LimitGroup[] {
  return Object.entries(limits).map(([group, values]) => {
    const fallback = defaults[group] ?? {};
    const keys = Object.keys(values);
    const placed = new Set<string>();
    const rows: LimitRow[] = [];
    const field = (key: string, label: string, unit: string): LimitField => ({
      field: limitField(group, key),
      group,
      key,
      label,
      unit,
      value: values[key],
      defaultValue: fallback[key] ?? values[key],
    });
    const pair = (minKey: string, maxKey: string, title: string): void => {
      const unit = limitUnit(group, minKey);
      rows.push({ key: limitField(group, title), title, unit, fields: [field(minKey, 'Minimum', unit), field(maxKey, 'Maximum', unit)] });
      placed.add(minKey);
      placed.add(maxKey);
    };

    if (values.min !== undefined && values.max !== undefined) pair('min', 'max', humanize(group));
    for (const key of keys) {
      const stem = key.endsWith('_min') ? key.slice(0, -4) : '';
      if (stem !== '' && !placed.has(key) && values[`${stem}_max`] !== undefined) pair(key, `${stem}_max`, humanize(stem));
    }
    for (const key of keys) {
      if (!placed.has(key)) {
        const unit = limitUnit(group, key);
        rows.push({ key: limitField(group, key), title: humanize(key), unit, fields: [field(key, '', unit)] });
      }
    }
    return { group, title: humanize(group), rows };
  });
}

/** What the Limits row of the settings list says: "5 groups · 2 limits changed from the defaults". */
export function limitsText(settings: Pick<FsmsSettings, 'limits' | 'limit_defaults'>): string {
  const groups = Object.keys(settings.limits);
  let changed = 0;
  for (const [group, values] of Object.entries(settings.limits)) {
    for (const [key, value] of Object.entries(values)) {
      if (settings.limit_defaults[group]?.[key] !== value) changed += 1;
    }
  }
  return `${pluralText(groups.length, 'group')} · ${pluralText(changed, 'limit')} changed from the defaults`;
}

/** "3 pieces of equipment", "1 piece of equipment · 1 switched off": equipment has no plural of its own. */
export function equipmentText(total: number, switchedOff: number): string {
  const count = `${total} ${total === 1 ? 'piece' : 'pieces'} of equipment`;
  return switchedOff > 0 ? `${count} · ${switchedOff} switched off` : count;
}

/** Whether two lists hold the same values, whatever their order. */
export function sameValues(a: readonly string[], b: readonly string[]): boolean {
  const left = [...a].sort();
  const right = [...b].sort();
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function groupForms(formDefs: Record<string, FormDef>, keep: (form: FormDef) => boolean): { group: string; forms: FormDef[] }[] {
  const groups: { group: string; forms: FormDef[] }[] = [];
  for (const form of Object.values(formDefs)) {
    if (!keep(form)) continue;
    const found = groups.find((entry) => entry.group === form.group);
    if (found) found.forms.push(form);
    else groups.push({ group: form.group, forms: [form] });
  }
  return groups;
}

/**
 * Every form the server defines, by the group the board shows them in, in the order the server lists them: kitchen forms and
 * equipment forms both, because `access_save` takes any of them (`FsmsForms::all()`), as the website's person sheet lists them.
 */
export function formsByGroup(formDefs: Record<string, FormDef>): { group: string; forms: FormDef[] }[] {
  return groupForms(formDefs, () => true);
}

/** The kitchen forms only (scope "outlet"), by the same groups: the ones an outlet picks under Forms per outlet. */
export function outletFormsByGroup(formDefs: Record<string, FormDef>): { group: string; forms: FormDef[] }[] {
  return groupForms(formDefs, (form) => form.scope === 'outlet');
}

/** The fields of the times screen, by the keys the server uses, with the words of the bootstrap for labels. */
export function timesFields(settings: FsmsSettings, defs: FsmsBootstrap | null): { services: NamedField[]; forms: NamedField[] } {
  return {
    services: Object.keys(settings.service_times).map((key) => ({ key, label: defs?.services[key] ?? humanize(key) })),
    forms: Object.keys(settings.form_times).map((key) => ({ key, label: defs?.forms[key]?.label ?? key })),
  };
}
