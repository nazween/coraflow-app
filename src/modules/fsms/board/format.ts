/**
 * The words of the board: what a tile says about itself, the strip of counts above the tiles, the groups, a few helpers for lines and
 * slots, and what a line still on the phone holds. All of it is made from what the server sent or what the person typed; no limit,
 * flag or status is decided here.
 */
import { clock } from './dates';
import { fieldsFor } from './entryForm';
import { flagLook, isLocked } from './status';
import type { FormValues } from '../api';
import type { EntryValue, FieldDef, FormDef, FsmsBoard, FsmsEntry, FsmsSlot, FsmsTile, StaffMember } from '../schemas';

/** The sections of the board, in the order of the website. A group the server names that is not here follows them. */
export const GROUPS = ['Chillers and freezers', 'Stores and machines', 'Service', 'Kitchen daily', 'Weekly and monthly'] as const;

export interface TileGroup {
  title: string;
  tiles: FsmsTile[];
}

/** The tiles in their sections, in the website's order, each tile kept in the order the server sent it. */
export function groupTiles(tiles: readonly FsmsTile[]): TileGroup[] {
  const known: string[] = [...GROUPS];
  const extra = [...new Set(tiles.map((tile) => tile.group))].filter((group) => !known.includes(group));
  return [...known, ...extra]
    .map((title) => ({ title, tiles: tiles.filter((tile) => tile.group === title) }))
    .filter((group) => group.tiles.length > 0);
}

/** The first check that still has to be done: overdue or due now, else the next one to come. Null for a form with no checks. */
export function openSlotOf(tile: Pick<FsmsTile, 'slots'>): FsmsSlot | null {
  return (
    tile.slots.find((slot) => slot.status === 'overdue' || slot.status === 'due') ?? tile.slots.find((slot) => slot.status === 'upcoming') ?? null
  );
}

/** How many of a tile's expected checks have a line. */
export function checksDone(tile: Pick<FsmsTile, 'slots'>): number {
  return tile.slots.filter((slot) => slot.entry_id !== null).length;
}

export interface BoardCounts {
  /** Checks missed: overdue today, or in a past period. */
  missed: number;
  due: number;
  deviations: number;
  done: number;
  expected: number;
}

/** The numbers of the strip: missed, due now, deviations recorded, and checks done out of the checks expected. */
export function countBoard(tiles: readonly FsmsTile[]): BoardCounts {
  const counts: BoardCounts = { missed: 0, due: 0, deviations: 0, done: 0, expected: 0 };
  for (const tile of tiles) {
    for (const slot of tile.slots) {
      counts.expected += 1;
      if (slot.status === 'overdue' || slot.status === 'missed') counts.missed += 1;
      if (slot.status === 'due') counts.due += 1;
      if (slot.entry_id !== null) counts.done += 1;
    }
    for (const entry of tile.entries) if (entry.flag === 'deviation') counts.deviations += 1;
  }
  return counts;
}

/** The areas of the cleaning checklist that a line of today ticked. */
export function cleanedToday(tiles: readonly FsmsTile[]): Set<number> {
  const ids = new Set<number>();
  for (const tile of tiles) {
    if (tile.form !== 'cleaning_checklist') continue;
    for (const entry of tile.entries) {
      const items = entry.data.items;
      if (Array.isArray(items)) for (const item of items) if (typeof item === 'number') ids.add(item);
    }
  }
  return ids;
}

export interface TileText {
  /** The headline: what the last line said, or that there is none. */
  big: string;
  /** Whether `big` is a reading (a line exists) or an absence. */
  hasReading: boolean;
  /** Who and when, or what is expected first. */
  meta: string;
  /** "2 of 3 checks done", or how many lines a form with no schedule has. */
  progress: string | null;
  /** The check to log next, when there is one. */
  next: string | null;
}

function lastEntryOf(tile: Pick<FsmsTile, 'entries'>): FsmsEntry | null {
  return tile.entries.length > 0 ? tile.entries[tile.entries.length - 1] : null;
}

/** What the first check of a tile with none done yet is waiting for. */
function firstDue(tile: Pick<FsmsTile, 'slots' | 'service' | 'cadence' | 'as_needed'>, serviceTimes: Record<string, string>): string {
  if (tile.as_needed || tile.slots.length === 0) return 'Add a line for each batch';
  const first = tile.slots[0];
  if (first.time) return `First check due ${clock(first.time)}`;
  if (tile.service && serviceTimes[tile.service]) return `Due from ${clock(serviceTimes[tile.service])}`;
  if (tile.cadence === 'week') return 'Due this week';
  if (tile.cadence === 'month') return 'Due this month';
  return 'Due today';
}

/** The words of a tile (the website's `tileHTML`): the last reading, who took it, the progress through the checks, and the next check. */
export function tileText(tile: FsmsTile, serviceTimes: Record<string, string> = {}): TileText {
  const last = lastEntryOf(tile);
  const slotOfLast = last ? tile.slots.find((slot) => slot.entry_id === last.id) : undefined;
  const big = last ? last.summary || flagLook(last.flag).label : tile.as_needed ? 'Nothing recorded' : 'No reading yet';
  const meta = last
    ? [slotOfLast?.label, last.by, last.check_time ? `at ${clock(last.check_time)}` : null, last.is_late ? 'entered late' : null]
        .filter((part): part is string => typeof part === 'string' && part !== '')
        .join(' · ')
        .replace(' · at ', ' at ')
    : firstDue(tile, serviceTimes);

  let progress: string | null = null;
  if (tile.slots.length > 0) progress = `${checksDone(tile)} of ${tile.slots.length} checks done`;
  else if (tile.entries.length > 0) progress = `${tile.entries.length} ${tile.entries.length === 1 ? 'line' : 'lines'}`;

  const slot = openSlotOf(tile);
  const next = slot && !isLocked(tile.record?.status) ? `${slot.status === 'upcoming' ? 'Next' : 'Log'}: ${slot.label}${slot.time ? ` at ${clock(slot.time)}` : ''}` : null;

  return { big, hasReading: last !== null, meta, progress, next };
}

/** The board's "Staff on duty" names, in the order the server sent them. */
export function staffNames(board: Pick<FsmsBoard, 'staff'>): string[] {
  return board.staff.map((member) => member.name).filter((name) => name.trim() !== '');
}

/** The service times as rows: "Breakfast 06:30". `labels` is the bootstrap's key to label map. */
export function serviceTimeRows(times: Record<string, string>, labels: Record<string, string>): { key: string; label: string; time: string }[] {
  const order = ['breakfast', 'lunch', 'dinner'];
  const keys = [...order.filter((key) => key in times), ...Object.keys(times).filter((key) => !order.includes(key))];
  return keys.map((key) => ({ key, label: labels[key] ?? key.charAt(0).toUpperCase() + key.slice(1), time: clock(times[key]) }));
}

/** One value of a queued line as it can be read: the word of a choice or the name of a team member, a number with its unit, a time of day. */
function valueWords(field: FieldDef, value: EntryValue | undefined, staff: readonly StaffMember[]): string | null {
  if (value === undefined || value === null || value === '') return null;
  switch (field.type) {
    case 'bool':
      return value === true ? 'ticked' : null;
    case 'checklist': {
      const count = Array.isArray(value) ? value.length : 0;
      return count === 0 ? null : `${count} ${count === 1 ? 'area' : 'areas'}`;
    }
    case 'select':
      return field.options?.[String(value)] ?? String(value);
    case 'staff':
      return staff.find((member) => member.id === Number(value))?.name ?? String(value);
    case 'number':
      return field.unit ? `${String(value)} ${field.unit}` : String(value);
    case 'time':
      return clock(String(value));
    default:
      return String(value);
  }
}

/**
 * What a line still on the phone holds, in words: each field that has a value as "Label: value". The server has not judged such a
 * line yet, so it has no summary of its own; nothing is decided here about limits, only what was typed is said back.
 */
export function queuedLineWords(
  form: FormDef,
  tile: Pick<FsmsTile, 'has_display'>,
  data: Readonly<FormValues>,
  staff: readonly StaffMember[] = [],
): string[] {
  const words: string[] = [];
  for (const field of fieldsFor(form, tile)) {
    const shown = valueWords(field, data[field.name], staff);
    if (shown !== null) words.push(`${field.label}: ${shown}`);
  }
  return words;
}
