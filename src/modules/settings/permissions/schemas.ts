/**
 * Shapes of the Permissions screens (wave D section 5.8, rows SET-12 to SET-19; the server side is
 * `docs/coraflow-native/api-v1/admin_permissions.md` in the portal repo).
 *
 * What the server sends is read through zod, so a screen only ever sees the shapes declared here. A list drops the entries it
 * cannot read instead of failing the whole page. Writes are built here too: the permission values in a body are always real
 * booleans (the server refuses the string "false"), and the people in a bulk body are at most 200.
 *
 * Personal data: nothing here logs a person, a name or a flag.
 */
import { z } from 'zod';

/** The most people one bulk or template change may name (the server answers 422 for 201). */
export const MAX_BULK_PEOPLE = 200;

/** How many people one page of the list holds (the server's own number; the answer's `meta.per_page` wins). */
export const PEOPLE_PER_PAGE = 24;

/** What the history says for a change of the two roles. They are not flags: the log row's `permission` is the field name. */
export const AUDIT_ROLE_FIELD = 'audit_role';
export const HOUSEKEEPING_ROLE_FIELD = 'housekeeping_role';

const text = z.string().nullable().catch(null);
const count = z.coerce.number().catch(0);
const flagMap = z.record(z.string(), z.boolean().catch(false)).catch({});

/** Keeps the entries that parsed. */
function listOf<T extends z.ZodType>(item: T) {
  return z.array(item.nullable().catch(null)).catch([]).transform((entries) => entries.filter((entry): entry is NonNullable<typeof entry> => entry !== null));
}

// ---------------------------------------------------------------------------------------------------------
// What the server sends
// ---------------------------------------------------------------------------------------------------------

export const flagInfoSchema = z.object({
  key: z.string().min(1),
  label: z.string().catch(''),
  description: z.string().catch(''),
});
export type FlagInfo = z.infer<typeof flagInfoSchema>;

export const catalogSchema = z.object({
  flags: listOf(flagInfoSchema),
  departments: z.array(z.string()).catch([]),
  roles: z.array(z.string()).catch([]),
  audit_roles: z.array(z.string()).catch([]),
  housekeeping_roles: z.array(z.string()).catch([]),
});
export type Catalog = z.infer<typeof catalogSchema>;

export const personSchema = z.object({
  id: z.coerce.number().int(),
  staff_id: z.string().catch(''),
  name: z.string().catch(''),
  department: text,
  role: text,
  position: text,
  avatar_url: text,
  flags: flagMap,
  audit_role: text,
  housekeeping_role: text,
});
export type Person = z.infer<typeof personSchema>;

export const statsSchema = z.object({
  total: count,
  by_flag: z.record(z.string(), count).catch({}),
});
export type Stats = z.infer<typeof statsSchema>;

export const templateSchema = z.object({
  id: z.coerce.number().int(),
  name: z.string().catch(''),
  description: text,
  flags: flagMap,
  flag_count: count,
});
export type Template = z.infer<typeof templateSchema>;

export const templatePreviewSchema = z.object({ users: count, grants: count, removals: count });
export type TemplatePreview = z.infer<typeof templatePreviewSchema>;

export const filterPreviewSchema = z.object({ count });
export type FilterPreview = z.infer<typeof filterPreviewSchema>;

export const writeAnswerSchema = z.object({ updated: count });
export type WriteAnswer = z.infer<typeof writeAnswerSchema>;

export const HISTORY_SOURCES = ['single', 'bulk', 'filter', 'template'] as const;
export type HistorySource = (typeof HISTORY_SOURCES)[number];

export const historyEntrySchema = z.object({
  id: z.coerce.number().int(),
  changed_by: z
    .object({ id: z.coerce.number().catch(0), name: z.string().catch('') })
    .nullable()
    .catch(null),
  permission: z.string().catch(''),
  permission_label: z.string().catch(''),
  old_value: z.boolean().catch(false),
  new_value: z.boolean().catch(false),
  source: z.string().catch('single'),
  source_detail: text,
  created_at: z.string().catch(''),
});
export type HistoryEntry = z.infer<typeof historyEntrySchema>;

function safeList<T extends z.ZodType>(schema: T, raw: unknown): z.infer<T>[] {
  if (!Array.isArray(raw)) return [];
  const out: z.infer<T>[] = [];
  for (const entry of raw) {
    const parsed = schema.safeParse(entry);
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

/** The catalog. Throws when the answer is not an object, which a screen shows as "Couldn't load". */
export function parseCatalog(raw: unknown): Catalog {
  return catalogSchema.parse(raw);
}

/** One person. Throws when the answer has no usable id. */
export function parsePerson(raw: unknown): Person {
  return personSchema.parse(raw);
}

/** A page of people: entries that cannot be read are left out. */
export function parsePeople(raw: unknown): Person[] {
  return safeList(personSchema, raw);
}

export function parseStats(raw: unknown): Stats {
  return statsSchema.parse(raw ?? {});
}

export function parseTemplates(raw: unknown): Template[] {
  return safeList(templateSchema, raw);
}

export function parseTemplatePreview(raw: unknown): TemplatePreview {
  return templatePreviewSchema.parse(raw ?? {});
}

export function parseFilterPreview(raw: unknown): FilterPreview {
  return filterPreviewSchema.parse(raw ?? {});
}

export function parseWriteAnswer(raw: unknown): WriteAnswer {
  return writeAnswerSchema.parse(raw ?? {});
}

export function parseHistory(raw: unknown): HistoryEntry[] {
  return safeList(historyEntrySchema, raw);
}

// ---------------------------------------------------------------------------------------------------------
// What the screens ask
// ---------------------------------------------------------------------------------------------------------

/** The filters of the people list, as the screen holds them. An empty string means "no filter". */
export interface PeopleFilters {
  /** Name, staff ID or email: at most 100 characters (the server refuses more). */
  search: string;
  department: string;
  role: string;
  /** One flag key: only people who hold it. */
  hasPermission: string;
}

export const NO_FILTERS: PeopleFilters = { search: '', department: '', role: '', hasPermission: '' };

export const SEARCH_LIMIT = 100;

export function hasFilters(filters: PeopleFilters): boolean {
  return filters.search.trim() !== '' || filters.department !== '' || filters.role !== '' || filters.hasPermission !== '';
}

/** The `?query` of a list call, named as in the web form. An empty filter is left out. */
export function peopleQuery(filters: PeopleFilters, page: number) {
  const search = filters.search.trim().slice(0, SEARCH_LIMIT);
  return {
    department: filters.department === '' ? undefined : filters.department,
    role: filters.role === '' ? undefined : filters.role,
    search: search === '' ? undefined : search,
    has_permission: filters.hasPermission === '' ? undefined : filters.hasPermission,
    page,
  };
}

/** What a flag in the picker does to the people: leave it alone, switch it on, or switch it off. */
export type FlagChoice = 'on' | 'off';

/**
 * The `permissions` object of a bulk, by-filter or template write: `{flag: boolean}`, only for the flags that were chosen,
 * and always a real boolean. A flag that is not named in `known` is left out rather than sent (the server answers 422).
 */
export function buildPermissions(choices: Readonly<Record<string, FlagChoice | undefined>>, known?: readonly string[]): Record<string, boolean> {
  const body: Record<string, boolean> = {};
  for (const [key, choice] of Object.entries(choices)) {
    if (choice !== 'on' && choice !== 'off') continue;
    if (known && !known.includes(key)) continue;
    body[key] = choice === 'on';
  }
  return body;
}

/** The sorted, de-duplicated whole numbers of a selection: what `user_ids` carries. */
export function cleanIds(ids: Iterable<number>): number[] {
  const seen = new Set<number>();
  for (const id of ids) {
    if (Number.isInteger(id) && id >= 1) seen.add(id);
  }
  return [...seen].sort((a, b) => a - b);
}

// ---------------------------------------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------------------------------------

/** How many flags a person holds. */
export function flagsOn(person: Pick<Person, 'flags'>): number {
  return Object.values(person.flags).filter((value) => value === true).length;
}

/** "Employee · Kitchen": the role and the department, whichever the person has. */
export function workLine(person: Pick<Person, 'role' | 'department'>): string {
  return [person.role, person.department].filter((part): part is string => typeof part === 'string' && part.trim() !== '').join(' · ');
}

/** "None" for no role; otherwise the stored word in sentence case ("viewer" is "Viewer"). */
export function roleLabel(value: string | null | undefined): string {
  if (value === null || value === undefined || value.trim() === '') return 'None';
  const words = value.trim().replace(/[_-]+/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export interface TopFlag {
  key: string;
  label: string;
  count: number;
}

/**
 * The flags that most people hold, most first (ties keep the catalog's order). A flag nobody holds is not listed, and a key
 * the catalog does not know is skipped, so the header never shows a raw key.
 */
export function topFlags(stats: Pick<Stats, 'by_flag'> | undefined, flags: readonly FlagInfo[], limit = 3): TopFlag[] {
  if (!stats) return [];
  return flags
    .map((flag, index) => ({ key: flag.key, label: flag.label || flag.key, count: stats.by_flag[flag.key] ?? 0, index }))
    .filter((entry) => entry.count > 0)
    .sort((a, b) => b.count - a.count || a.index - b.index)
    .slice(0, limit)
    .map(({ key, label, count }) => ({ key, label, count }));
}

export const SOURCE_LABELS: Record<HistorySource, string> = {
  single: 'One person',
  bulk: 'Several people',
  filter: 'By filter',
  template: 'Template',
};

/** "By filter · department: Kitchen". A source the app does not know is shown as it came. */
export function sourceLabel(entry: Pick<HistoryEntry, 'source' | 'source_detail'>): string {
  const base = (SOURCE_LABELS as Record<string, string>)[entry.source] ?? roleLabel(entry.source);
  const detail = entry.source_detail?.trim() ?? '';
  // A role change keeps "none → viewer" in its detail: that is the change, not where it came from.
  if (detail === '' || /→/.test(detail)) return base;
  return `${base} · ${detail}`;
}

function onOff(value: boolean): string {
  return value ? 'On' : 'Off';
}

/** "Off → On" for a flag; "None → Viewer" for a role (its detail holds the two words). */
export function changeText(entry: Pick<HistoryEntry, 'permission' | 'old_value' | 'new_value' | 'source_detail'>): string {
  if (entry.permission === AUDIT_ROLE_FIELD || entry.permission === HOUSEKEEPING_ROLE_FIELD) {
    const parts = (entry.source_detail ?? '').split('→').map((part) => part.trim());
    if (parts.length === 2 && parts[0] !== '' && parts[1] !== '') return `${roleLabel(parts[0] === 'none' ? null : parts[0])} → ${roleLabel(parts[1] === 'none' ? null : parts[1])}`;
  }
  return `${onOff(entry.old_value)} → ${onOff(entry.new_value)}`;
}

/** "3 people" or "1 person". */
export function peopleCount(n: number): string {
  return n === 1 ? '1 person' : `${n} people`;
}

/** A permission is "a permission" and the plural is "permissions". */
export function permissionsCount(n: number): string {
  return n === 1 ? '1 permission' : `${n} permissions`;
}

function joinWords(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/**
 * What a `{flag: boolean}` change does, in a sentence: "Turn on Feed posting and Gate pass approval. Turn off Buggy requests."
 * A flag the catalog has no label for is named by its key. Nothing is said for an empty change.
 */
export function describePermissions(permissions: Readonly<Record<string, boolean>>, flags: readonly FlagInfo[]): string {
  const label = (key: string) => flags.find((flag) => flag.key === key)?.label || key;
  const on = Object.keys(permissions).filter((key) => permissions[key] === true).map(label);
  const off = Object.keys(permissions).filter((key) => permissions[key] === false).map(label);
  const parts: string[] = [];
  if (on.length > 0) parts.push(`Turn on ${joinWords(on)}.`);
  if (off.length > 0) parts.push(`Turn off ${joinWords(off)}.`);
  return parts.join(' ');
}

/** "Change 3 people?" and "Change 1 person?": the title of the question every bulk change asks first. */
export function changeQuestion(n: number): string {
  return `Change ${peopleCount(n)}?`;
}
