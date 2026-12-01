/**
 * The calls of the Minibar (wave C plan section 4, parity rows HK-07 to HK-11, HK-19 and HK-20). Paths are below `/api/v1`.
 *
 *   GET   /housekeeping/minibar                      the board of the service day
 *   POST  /housekeeping/minibar/{card}               save: the standard fill, or an outcome (outbox kind `minibar.save`)
 *   POST  /housekeeping/minibar/{card}/second        the second refill an admin opened (outbox kind `minibar.second`)
 *   POST  /housekeeping/minibar/{card}/events        one button event: sent live
 *   PATCH /housekeeping/minibar/{card}/progress      the auto-save of what is typed: sent live
 *   POST  /housekeeping/admin/minibar/{card}/clear   an admin reopens a saved card: online only
 *   POST  /housekeeping/admin/minibar/{card}/second  an admin opens the second refill: online only
 *
 * The two saves are never posted from here. A screen puts them in the outbox with the kinds the module's manifest declares, so they
 * wait on the phone while there is no signal and go out once, with a key. The functions below build their bodies, and send what is
 * sent live.
 */
import { api } from '@/lib/api';
import { keys, type ApiFetched, type ModuleQueryKey } from '@/lib/query';

import { HK_MODULE } from '../api';
import {
  NOTES_MAX_LENGTH,
  parseBoard,
  parseProgressAnswer,
  parseSaveAnswer,
  quantityOf,
  type ButtonAction,
  type MinibarBoard,
  type SaveAnswer,
  type SaveOutcome,
} from './schemas';

export const BASE = '/housekeeping';

/** The board: `['hk', 'minibar', 'board']`, under the Minibar root that the manifest and the outbox handlers make stale. */
export const boardKey: ModuleQueryKey = keys(HK_MODULE).custom('minibar', 'board');

export type CardRoute = 'save' | 'second' | 'events' | 'progress' | 'clear' | 'open-second';

/** The path of one route of one card. The card id is the board's (`101`, `111-master-bedroom`). */
export function cardPath(card: string, route: CardRoute): string {
  const id = encodeURIComponent(card);
  switch (route) {
    case 'save':
      return `${BASE}/minibar/${id}`;
    case 'second':
      return `${BASE}/minibar/${id}/second`;
    case 'events':
      return `${BASE}/minibar/${id}/events`;
    case 'progress':
      return `${BASE}/minibar/${id}/progress`;
    case 'clear':
      return `${BASE}/admin/minibar/${id}/clear`;
    case 'open-second':
      return `${BASE}/admin/minibar/${id}/second`;
  }
}

// ---------------------------------------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------------------------------------

/**
 * The board of the service day. It carries when it was asked for (`readAt`, stamped before the request goes out), so an answer that
 * the portal read before an auto-save landed does not put the older progress back over the draft (`DraftBook.adopt`).
 */
export async function fetchBoard(signal: AbortSignal): Promise<ApiFetched<MinibarBoard>> {
  const readAt = Date.now();
  const { data, meta } = await api.get<unknown>(`${BASE}/minibar`, { signal });
  return { data: { ...parseBoard(data), readAt }, meta };
}

// ---------------------------------------------------------------------------------------------------------
// The bodies of the writes
// ---------------------------------------------------------------------------------------------------------

/** A sheet as the portal reads it: every item of the list with its quantity (0 where there is none), each a whole number 0 to 20. */
export function sheetOf(quantities: Record<string, number> | null | undefined, itemKeys: readonly string[]): Record<string, number> {
  return Object.fromEntries(itemKeys.map((key) => [key, quantityOf(quantities?.[key])]));
}

export interface SaveInput {
  outcome: SaveOutcome;
  /** What is counted. Only read for a refill. */
  items: Record<string, number>;
  /** The service day of the board, YYYY-MM-DD. */
  date: string;
  /** The version the screen holds; null while the card has no row. */
  version: number | null;
  itemKeys: readonly string[];
}

/**
 * The body of a save. A refill names every item of the list ("Every Minibar item needs a quantity") with at least one above 0; any
 * other outcome needs none, so none is sent. A card that was never saved has no version, so none is sent.
 */
export function saveBody({ outcome, items, date, version, itemKeys }: SaveInput): Record<string, unknown> {
  const body: Record<string, unknown> = { outcome };
  if (outcome === 'refill') body.items = sheetOf(items, itemKeys);
  body.entry_date = date;
  if (version !== null) body.version = version;
  return body;
}

export interface SecondInput {
  items: Record<string, number>;
  date: string;
  /** The version the screen holds. Always sent. */
  version: number;
  itemKeys: readonly string[];
}

/** The body of the second refill: every item of the list, at least one above 0, and the version. */
export function secondBody({ items, date, version, itemKeys }: SecondInput): Record<string, unknown> {
  return { items: sheetOf(items, itemKeys), version, entry_date: date };
}

export interface EventInput {
  action: ButtonAction;
  /** Of `step`. */
  itemKey?: string;
  /** Of `step` (the new quantity) and of `toggle` (1 opened, 0 closed). */
  quantity?: number;
  /** Of `outcome`. */
  outcome?: SaveOutcome;
}

/** The body of one button event, as the website's page sends it: only what the action has. */
export function eventBody(event: EventInput, date: string): Record<string, unknown> {
  const body: Record<string, unknown> = { action: event.action };
  if (event.action === 'step') {
    body.item_key = event.itemKey;
    body.quantity = quantityOf(event.quantity);
  } else if (event.action === 'toggle') {
    body.quantity = event.quantity === 1 ? 1 : 0;
  } else if (event.action === 'outcome') {
    body.outcome = event.outcome;
  }
  body.entry_date = date;
  return body;
}

export interface ProgressInput {
  items?: Record<string, number>;
  second_items?: Record<string, number>;
  /** The note as it was typed (the portal trims it). An empty string clears it. */
  notes?: string;
}

/** What the auto-save sends. At least one of the three is needed, as on the portal. */
export function progressBody(typed: ProgressInput, date: string, itemKeys: readonly string[]): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (typed.items !== undefined) body.items = sheetOf(typed.items, itemKeys);
  if (typed.second_items !== undefined) body.second_items = sheetOf(typed.second_items, itemKeys);
  if (typed.notes !== undefined) body.notes = typed.notes.slice(0, NOTES_MAX_LENGTH);
  if (Object.keys(body).length === 0) throw new RangeError('The auto-save needs at least one of items, second_items and notes.');
  body.entry_date = date;
  return body;
}

/** The body of the two admin routes: the version the screen holds, and the service day. */
export function adminBody(version: number | null, date: string): Record<string, unknown> {
  return version === null ? { entry_date: date } : { version, entry_date: date };
}

// ---------------------------------------------------------------------------------------------------------
// What is sent live
// ---------------------------------------------------------------------------------------------------------

/**
 * Logs one button event. The route adds a row, so it needs a key and the client makes one. It never throws: an event is a log line,
 * not a change, and a phone that could not log one does not tell the person. Answers whether the portal took it.
 */
export async function postEvent(card: string, body: Record<string, unknown>): Promise<boolean> {
  try {
    await api.post<unknown>(cardPath(card, 'events'), body);
    return true;
  } catch {
    return false;
  }
}

/**
 * Sends the auto-save of one card. Answers the resort time of the save ("09:30"), or null when the portal did not take it. It never
 * throws: the auto-save is silent when it fails (the next change, or the connection coming back, sends it again).
 */
export type ProgressSender = (card: string, body: Record<string, unknown>) => Promise<string | null>;

export const patchProgress: ProgressSender = async (card, body) => {
  try {
    const { data } = await api.patch<unknown>(cardPath(card, 'progress'), body);
    return parseProgressAnswer(data).at;
  } catch {
    return null;
  }
};

/** An admin reopens a saved card (`{version, entry_date}`). Throws the portal's refusal. */
export async function adminClear(card: string, version: number | null, date: string): Promise<ApiFetched<SaveAnswer>> {
  const { data, meta } = await api.post<unknown>(cardPath(card, 'clear'), adminBody(version, date));
  return { data: parseSaveAnswer(data), meta };
}

/** An admin opens the second refill of a refilled card (`{version, entry_date}`). Throws the portal's refusal. */
export async function adminOpenSecond(card: string, version: number | null, date: string): Promise<ApiFetched<SaveAnswer>> {
  const { data, meta } = await api.post<unknown>(cardPath(card, 'open-second'), adminBody(version, date));
  return { data: parseSaveAnswer(data), meta };
}
