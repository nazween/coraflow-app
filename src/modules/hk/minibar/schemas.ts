/**
 * What the Minibar endpoints answer, checked with zod before a screen sees them (portal `api-v1/hk-minibar.md`, wave C plan section 4,
 * parity rows HK-07 to HK-11, HK-19 and HK-20).
 *
 * The answers are read tolerantly, like the rest of the module: a saved row, an event or a progress that makes no sense is left out
 * instead of failing the whole board; a missing quantity is 0 and one outside 0 to 20 is brought back; an outcome the app does not
 * know reads as `open` (the portal refuses a save over a locked card, so nothing is ever saved over one).
 *
 * Nothing of the website's `d M Y H:i` strings arrives here: every time is ISO 8601 at the resort's offset.
 */
import { z } from 'zod';

/** The outcomes a save can store. A refill is the standard fill; the four others are saved without quantities. */
export const SAVE_OUTCOMES = ['refill', 'already', 'dnd', 'doublelock', 'refused'] as const;
export type SaveOutcome = (typeof SAVE_OUTCOMES)[number];
/** What a saved row holds: an outcome, or `open` for a card an admin cleared. */
export type CardOutcome = SaveOutcome | 'open';

/** What a button event can be: the six the website logs, and the three the service writes itself. */
export const EVENT_ACTIONS = ['outcome', 'step', 'input', 'reset', 'save', 'toggle', 'clear', 'second_open', 'refill2'] as const;
export type EventAction = (typeof EVENT_ACTIONS)[number];
/** What the app logs from a card (the website's page logs the same). It has no box to type a quantity into, so it never sends `input`. */
export type ButtonAction = 'outcome' | 'step' | 'reset' | 'toggle';

/** The most of one item, on a sheet and in a draft. */
export const MAX_QUANTITY = 20;

/** The most a note holds: the portal's own limit. */
export const NOTES_MAX_LENGTH = 1000;

/** The three things the auto-save can carry. */
export const PROGRESS_FIELDS = ['items', 'second_items', 'notes'] as const;
export type ProgressField = (typeof PROGRESS_FIELDS)[number];

const text = z.string().catch('');
const optionalText = z.string().nullable().catch(null);

/** A person as `PersonRef` sends them: never a real one in a test. */
const personSchema = z
  .object({
    id: z.coerce.number().int().catch(0),
    staff_id: text,
    name: text,
    avatar_url: optionalText,
    department: optionalText,
  })
  .nullable()
  .catch(null);
export type Person = z.infer<typeof personSchema>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A whole number from 0 to 20 (a digit string counts too, as on the website); anything else is 0. */
export function quantityOf(value: unknown): number {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof number === 'number' && Number.isFinite(number) ? Math.max(0, Math.min(MAX_QUANTITY, Math.floor(number))) : 0;
}

/** `{<item key>: 0..20}` from what the portal sent: unknown keys are kept as they are, broken values are 0. */
function quantitiesOf(value: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isRecord(value)) return out;
  for (const [key, raw] of Object.entries(value)) out[key] = quantityOf(raw);
  return out;
}

const quantitiesSchema = z.unknown().transform(quantitiesOf);
/** `{<item key>: 0..20}` or null (nothing above 0). */
const optionalQuantitiesSchema = z
  .unknown()
  .transform((value): Record<string, number> | null => (isRecord(value) ? quantitiesOf(value) : null));

const NO_SECOND = { open: false, saved: false, items: null, total: 0, opened_by: null, opened_at: null, saved_by: null, saved_at: null } as const;

/** The second refill of a card: only a refill can have one. */
const secondSchema = z
  .object({
    open: z.boolean().catch(false),
    saved: z.boolean().catch(false),
    items: optionalQuantitiesSchema,
    total: z.number().catch(0),
    opened_by: personSchema,
    opened_at: optionalText,
    saved_by: personSchema,
    saved_at: optionalText,
  })
  .catch({ ...NO_SECOND });

/**
 * A saved card of the service day. `id` and `version` must be there: a row without them is not a row the app can save over, so the
 * whole row is left out.
 */
const entrySchema = z.object({
  id: z.number().int(),
  card: text,
  room_no: text,
  area: text,
  area_label: optionalText,
  outcome: z.enum(['refill', 'already', 'dnd', 'doublelock', 'refused', 'open']).catch('open'),
  /** The website's own word ("DND", "Double Lock", "Ready"). The app writes its own (see board.ts). */
  outcome_label: text,
  locked: z.boolean().catch(false),
  version: z.number().int(),
  /** The standard fill: every item of the list; all 0 for an outcome. */
  items: quantitiesSchema,
  total: z.number().catch(0),
  second: secondSchema,
  /** The last change of the card: a save, an opening, a second fill or a clear. */
  updated_at: optionalText,
  updated_by: personSchema,
});
export type MinibarEntry = z.infer<typeof entrySchema>;
export type SecondRefill = MinibarEntry['second'];

/** One button event of a card. */
const eventSchema = z.object({
  id: z.number().int(),
  /** The website's `action`. */
  type: z.string().catch(''),
  item_key: optionalText,
  quantity: z.number().nullable().catch(null),
  outcome: z.enum(SAVE_OUTCOMES).nullable().catch(null),
  at: optionalText,
  by: personSchema,
});
export type MinibarEvent = z.infer<typeof eventSchema>;

/** What is typed but not saved yet, and the card's note (the note stays when an admin clears the card). */
const progressSchema = z
  .object({
    items: optionalQuantitiesSchema,
    second_items: optionalQuantitiesSchema,
    notes: optionalText,
    notes_by: personSchema,
    notes_at: optionalText,
    updated_at: optionalText,
  })
  .catch({ items: null, second_items: null, notes: null, notes_by: null, notes_at: null, updated_at: null });
export type MinibarProgress = z.infer<typeof progressSchema>;

/** One of the fifteen items of the list. */
export interface MinibarItem {
  key: string;
  label: string;
}

/** A card of the board: a room with one Minibar, or one area of a room with two. */
export interface MinibarCard {
  /** The room number, or the room number and the area with dashes (`111-master-bedroom`). It is the `{card}` of every route. */
  id: string;
  room_no: string;
  /** `main`, `master_bedroom`, `kids`, `living_room` or `upstairs`. */
  area: string;
  /** Null for `main`, else "Master Bedroom", "Kids", "Living Room" or "Upstairs". */
  area_label: string | null;
  /** The page's heading ("Room 101", "Room 111 · Kids"). */
  label: string;
}

/** `GET /housekeeping/minibar`. */
export interface MinibarBoard {
  /** The service day, YYYY-MM-DD. */
  date: string;
  /** In the page's order: rooms by number, with 888 between 230 and 231. */
  cards: MinibarCard[];
  items: MinibarItem[];
  /** Only the cards that have a row today, by card id. */
  saved: Record<string, MinibarEntry>;
  /** The newest button event of each card today, by card id. */
  latest_events: Record<string, MinibarEvent>;
  /** By card id. */
  progress: Record<string, MinibarProgress>;
  /**
   * The phone's own, not the portal's: when the board was asked for (this phone's clock, ms), set by `fetchBoard`. What this phone
   * typed and the portal kept after that moment is newer than the board's progress (`DraftBook.adopt`). Absent on a board that was
   * not read through `fetchBoard`.
   */
  readAt?: number;
}

/** The answer of a save, of the second refill and of the two admin routes. */
export interface SaveAnswer {
  entry: MinibarEntry | null;
  /** The entry's version. */
  version: number | null;
  last_saved_at: string | null;
  last_action_at: string | null;
}

/** The answer of `POST .../events`. */
export interface EventAnswer {
  event: MinibarEvent | null;
  last_action_at: string | null;
}

/** The answer of the auto-save: what was kept, what the card dropped, and the resort time of the save (HH:MM). */
export interface ProgressAnswer {
  saved: ProgressField[];
  ignored: ProgressField[];
  at: string | null;
}

// ---------------------------------------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------------------------------------

function read<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> | null {
  const result = schema.safeParse(value);
  return result.success ? (result.data as z.infer<T>) : null;
}

/** `{<card id>: row}`: only the values that are objects get through, each read on its own; a row that makes no sense is left out. */
function recordOf<T>(value: unknown, rowOf: (row: Record<string, unknown>) => T | null): Record<string, T> {
  const out: Record<string, T> = {};
  if (!isRecord(value)) return out;
  for (const [key, raw] of Object.entries(value)) {
    if (!isRecord(raw)) continue;
    const row = rowOf(raw);
    if (row !== null) out[key] = row;
  }
  return out;
}

function textOf(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

/** The heading of a card as the page writes it, for a board that sends none. */
function labelOf(card: { room_no: string; area_label: string | null }): string {
  return card.area_label === null ? `Room ${card.room_no}` : `Room ${card.room_no} · ${card.area_label}`;
}

/** `GET /housekeeping/minibar`. */
export function parseBoard(data: unknown): MinibarBoard {
  const raw = isRecord(data) ? data : {};
  const items: MinibarItem[] = Array.isArray(raw.items)
    ? raw.items.flatMap((value) => {
        if (!isRecord(value) || typeof value.key !== 'string' || value.key === '') return [];
        return [{ key: value.key, label: typeof value.label === 'string' ? value.label : value.key }];
      })
    : [];
  const cards: MinibarCard[] = Array.isArray(raw.cards)
    ? raw.cards.flatMap((value) => {
        if (!isRecord(value) || typeof value.id !== 'string' || value.id === '') return [];
        const card: MinibarCard = {
          id: value.id,
          room_no: typeof value.room_no === 'string' && value.room_no !== '' ? value.room_no : value.id,
          area: typeof value.area === 'string' ? value.area : 'main',
          area_label: typeof value.area_label === 'string' && value.area_label !== '' ? value.area_label : null,
          label: typeof value.label === 'string' && value.label.trim() !== '' ? value.label : '',
        };
        card.label = card.label || labelOf(card);
        return [card];
      })
    : [];
  return {
    date: typeof raw.date === 'string' ? raw.date : '',
    cards,
    items,
    saved: recordOf(raw.saved, (row) => read(entrySchema, row)),
    latest_events: recordOf(raw.latest_events, (row) => read(eventSchema, row)),
    progress: recordOf(raw.progress, (row) => read(progressSchema, row)),
  };
}

/** The entry of an answer, or of the `details` of a refusal that says the card is locked. Null when there is none. */
export function parseEntry(data: unknown): MinibarEntry | null {
  return isRecord(data) ? read(entrySchema, data) : null;
}

function versionOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) ? value : null;
}

export function parseSaveAnswer(data: unknown): SaveAnswer {
  const raw = isRecord(data) ? data : {};
  return {
    entry: parseEntry(raw.entry),
    version: versionOf(raw.version),
    last_saved_at: textOf(raw.last_saved_at),
    last_action_at: textOf(raw.last_action_at),
  };
}

export function parseEventAnswer(data: unknown): EventAnswer {
  const raw = isRecord(data) ? data : {};
  return { event: isRecord(raw.event) ? read(eventSchema, raw.event) : null, last_action_at: textOf(raw.last_action_at) };
}

function fieldsOf(value: unknown): ProgressField[] {
  return Array.isArray(value) ? value.filter((field): field is ProgressField => (PROGRESS_FIELDS as readonly unknown[]).includes(field)) : [];
}

export function parseProgressAnswer(data: unknown): ProgressAnswer {
  const raw = isRecord(data) ? data : {};
  return { saved: fieldsOf(raw.saved), ignored: fieldsOf(raw.ignored), at: textOf(raw.at) };
}
