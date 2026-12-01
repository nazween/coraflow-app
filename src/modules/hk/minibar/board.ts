/**
 * How the app reads a Minibar card off the board: its state (the pill on the board and in the sheet), what its sheets hold, the
 * words of the last action, the cards grouped by room, and the sentence under the status. Pure functions: no React.
 *
 * The app writes its own words. The website's are short ("DND", "Double Lock", "Ready"); the board here says "Do not disturb",
 * "Double lock" and "Open", each with an icon, because a status is never colour alone.
 */
import { formatTime } from '@/lib/format';
import type { IconName, PillTone } from '@/ui';

import {
  quantityOf,
  type MinibarBoard,
  type MinibarCard,
  type MinibarEntry,
  type MinibarEvent,
  type MinibarItem,
  type Person,
  type SaveOutcome,
} from './schemas';

// ---------------------------------------------------------------------------------------------------------
// The state of a card
// ---------------------------------------------------------------------------------------------------------

export type CardState = 'open' | 'refilled' | 'already' | 'dnd' | 'double_lock' | 'refused' | 'second_open';

export interface StateLook {
  label: string;
  icon: IconName;
  tone: PillTone;
}

/**
 * The seven states of a card on the board:
 *   Open                 grey    circle-dash   nobody saved it yet, or an admin cleared it
 *   Refilled             teal    check         the standard fill is saved
 *   Items already there  teal    check-circle  no refill was needed
 *   Do not disturb       coral   moon          an outcome
 *   Double lock          coral   lock          an outcome
 *   Refused              danger  slash         an outcome
 *   Second refill open   sky     plus          a refill whose second refill an admin opened and nobody filled yet
 */
export const CARD_STATES: Record<CardState, StateLook> = {
  open: { label: 'Open', icon: 'circle-dash', tone: 'grey' },
  refilled: { label: 'Refilled', icon: 'check', tone: 'teal' },
  already: { label: 'Items already there', icon: 'check-circle', tone: 'teal' },
  dnd: { label: 'Do not disturb', icon: 'moon', tone: 'coral' },
  double_lock: { label: 'Double lock', icon: 'lock', tone: 'coral' },
  refused: { label: 'Refused', icon: 'slash', tone: 'danger' },
  second_open: { label: 'Second refill open', icon: 'plus', tone: 'sky' },
};

/** The state of a saved row. `null` is a card nobody saved. */
export function stateOf(entry: Pick<MinibarEntry, 'outcome' | 'second'> | null): CardState {
  if (!entry || entry.outcome === 'open') return 'open';
  if (entry.outcome === 'refill') return entry.second.open && !entry.second.saved ? 'second_open' : 'refilled';
  if (entry.outcome === 'doublelock') return 'double_lock';
  return entry.outcome;
}

// ---------------------------------------------------------------------------------------------------------
// The outcome chips
// ---------------------------------------------------------------------------------------------------------

export interface ChipLook {
  key: SaveOutcome;
  label: string;
  icon: IconName;
}

/** The outcome chips of a card: Refill is the standard fill, the other four save without quantities. */
export const OUTCOME_CHIPS: readonly ChipLook[] = [
  { key: 'refill', label: 'Refill', icon: 'bottle' },
  { key: 'already', label: 'Items already there', icon: 'check-circle' },
  { key: 'dnd', label: 'Do not disturb', icon: 'moon' },
  { key: 'doublelock', label: 'Double lock', icon: 'lock' },
  { key: 'refused', label: 'Refused', icon: 'slash' },
];

/** The words of an outcome in a sentence ("Saved: Do not disturb"). */
export const OUTCOME_WORDS: Record<SaveOutcome, string> = {
  refill: 'the refill',
  already: 'Items already there',
  dnd: 'Do not disturb',
  doublelock: 'Double lock',
  refused: 'Refused',
};

// ---------------------------------------------------------------------------------------------------------
// A card of the board
// ---------------------------------------------------------------------------------------------------------

/** What is typed on this phone: the draft of the card (see progress.ts). */
export interface TypedSheet {
  items: Record<string, number>;
  second_items: Record<string, number>;
  notes: string;
}

export interface SecondView {
  /** An admin opened the second refill. */
  open: boolean;
  /** The attendant filled it: the second sheet is locked too. */
  saved: boolean;
  /** What the second sheet holds: the saved quantities, else what is typed so far. Every item of the board's list. */
  items: Record<string, number>;
  /** The saved total (0 while the second refill is still open). */
  total: number;
  opened_by: Person | null;
  opened_at: string | null;
  saved_by: Person | null;
  saved_at: string | null;
}

export interface CardView {
  card: MinibarCard;
  entry: MinibarEntry | null;
  state: CardState;
  look: StateLook;
  /** The standard fill is saved: nobody changes it until an admin clears it. */
  locked: boolean;
  /** What the standard sheet holds: the saved quantities of a locked card, else what is typed so far. Every item of the board's list. */
  items: Record<string, number>;
  total: number;
  second: SecondView;
  secondTotal: number;
  /** The card's note: what is typed on this phone, else what the portal kept. */
  notes: string;
  hasNote: boolean;
  /** The version to send with the next save; null while the card has no row. */
  version: number | null;
  /** The newest button event of the day. */
  lastAction: MinibarEvent | null;
  /** Item key to label, for the words of an event. */
  labels: Record<string, string>;
}

/** A card of the board that is not on it any more (the day changed while its sheet was open): enough to draw it. */
function cardOfId(id: string): MinibarCard {
  return { id, room_no: id, area: 'main', area_label: null, label: `Room ${id}` };
}

export function itemLabels(items: readonly MinibarItem[]): Record<string, string> {
  return Object.fromEntries(items.map((item) => [item.key, item.label]));
}

function everyItem(itemKeys: readonly string[], quantities: Record<string, number> | null | undefined): Record<string, number> {
  return Object.fromEntries(itemKeys.map((key) => [key, quantityOf(quantities?.[key])]));
}

function totalOf(quantities: Record<string, number>): number {
  return Object.values(quantities).reduce((sum, value) => sum + value, 0);
}

/**
 * The card as the screens show it. `typed` is the draft this phone holds for the card (nothing while the card was not opened here):
 * on an open card its quantities stand in for the portal's progress, and its note over the portal's. On a locked card the saved
 * quantities are the card's own, whoever typed what since.
 */
export function cardView(board: MinibarBoard, cardOrId: MinibarCard | string, typed?: TypedSheet | null): CardView {
  const card = typeof cardOrId === 'string' ? (board.cards.find((candidate) => candidate.id === cardOrId) ?? cardOfId(cardOrId)) : cardOrId;
  const itemKeys = board.items.map((item) => item.key);
  const entry = board.saved[card.id] ?? null;
  const progress = board.progress[card.id] ?? null;
  const locked = entry !== null && entry.outcome !== 'open';
  const secondOpen = entry?.second.open === true;
  const secondSaved = entry?.second.saved === true;
  const state = stateOf(entry);

  const items = locked
    ? everyItem(itemKeys, entry?.items)
    : everyItem(itemKeys, typed ? typed.items : progress?.items);
  const secondItems = secondSaved ? everyItem(itemKeys, entry?.second.items) : everyItem(itemKeys, typed ? typed.second_items : progress?.second_items);
  const secondTotal = secondSaved ? totalOf(secondItems) : 0;

  return {
    card,
    entry,
    state,
    look: CARD_STATES[state],
    locked,
    items,
    total: totalOf(items),
    second: {
      open: secondOpen,
      saved: secondSaved,
      items: secondItems,
      total: secondTotal,
      opened_by: secondOpen ? (entry?.second.opened_by ?? null) : null,
      opened_at: secondOpen ? (entry?.second.opened_at ?? null) : null,
      saved_by: secondSaved ? (entry?.second.saved_by ?? null) : null,
      saved_at: secondSaved ? (entry?.second.saved_at ?? null) : null,
    },
    secondTotal,
    notes: typed ? typed.notes : (progress?.notes ?? ''),
    hasNote: (typed ? typed.notes : (progress?.notes ?? '')).trim() !== '',
    version: entry && Number.isInteger(entry.version) ? entry.version : null,
    lastAction: board.latest_events[card.id] ?? null,
    labels: itemLabels(board.items),
  };
}

/** "5 refill", "5 refill + 3 = 8" once the second refill is saved, or "No refill" for Items already there. */
export function refillText(view: CardView): string {
  // The four outcomes are saved without quantities: nothing was refilled.
  if (view.locked && view.entry !== null && view.entry.outcome !== 'refill') return 'No refill';
  return view.secondTotal > 0 ? `${view.total} refill + ${view.secondTotal} = ${view.total + view.secondTotal}` : `${view.total} refill`;
}

/** The outcome a saved card holds, for its chips: a card an admin cleared reads as Refill. */
export function savedOutcome(entry: MinibarEntry | null): SaveOutcome {
  return !entry || entry.outcome === 'open' ? 'refill' : entry.outcome;
}

/** What an admin may do with the card: reopen one that is saved, and open a second refill on a refill that has none. */
export function canReopen(view: CardView): boolean {
  return view.locked;
}

export function canOpenSecond(view: CardView): boolean {
  return view.entry?.outcome === 'refill' && !view.entry.second.open;
}

// ---------------------------------------------------------------------------------------------------------
// The board by room
// ---------------------------------------------------------------------------------------------------------

export interface RoomGroup {
  roomNo: string;
  /** One card, or two for a room with two Minibars. */
  cards: CardView[];
}

/** The cards of the board grouped by room, in the board's order (rooms by number, with 888 between 230 and 231). */
export function groupRooms(views: readonly CardView[]): RoomGroup[] {
  const groups: RoomGroup[] = [];
  for (const view of views) {
    const last = groups[groups.length - 1];
    if (last && last.roomNo === view.card.room_no) last.cards.push(view);
    else groups.push({ roomNo: view.card.room_no, cards: [view] });
  }
  return groups;
}

/** A card's name from its id: "Room 101", or "Room 111, Master Bedroom" for one area of a room. */
export function cardTitle(cardId: string): string {
  const dash = cardId.indexOf('-');
  if (dash < 0) return `Room ${cardId}`;
  const area = cardId.slice(dash + 1).split('-').map((word) => (word ? word[0].toUpperCase() + word.slice(1) : word)).join(' ');
  return `Room ${cardId.slice(0, dash)}, ${area}`;
}

/** The kind of villa, as the website names it from the room number. */
export function villaType(roomNo: string): string {
  if (roomNo === '888') return 'Two-Bedroom Residence';
  return roomNo.startsWith('1') ? 'Beach Villa' : 'Lagoon Villa';
}

// ---------------------------------------------------------------------------------------------------------
// The words
// ---------------------------------------------------------------------------------------------------------

/** What one button event was, without who or when. */
export function eventText(event: MinibarEvent, labels: Record<string, string>): string {
  const name = event.item_key ? (labels[event.item_key] ?? '') : '';
  switch (event.type) {
    case 'toggle':
      return event.quantity === 1 ? 'Opened the card' : 'Closed the card';
    case 'step':
      return name ? `Counted ${name}: ${event.quantity ?? 0}` : `Counted ${event.quantity ?? 0}`;
    case 'input':
      return name ? `Set ${name}: ${event.quantity ?? 0}` : `Set ${event.quantity ?? 0}`;
    case 'reset':
      return 'Reset to 0';
    case 'outcome':
      return `Chose ${event.outcome ? OUTCOME_WORDS[event.outcome] : 'an outcome'}`;
    case 'save':
      // A refill is the normal save; the four outcomes say which one was saved.
      if (event.outcome === undefined || event.outcome === null || event.outcome === 'refill') return 'Saved the refill';
      return `Saved: ${OUTCOME_WORDS[event.outcome]}`;
    case 'clear':
      return 'Reopened the card';
    case 'second_open':
      return 'Opened the second refill';
    case 'refill2':
      return 'Saved the second refill';
    default:
      return 'Did something';
  }
}

/** "Saved by Test Employee at 09:00": who did a thing, and when. Either may be missing. */
export function whoDid(verb: string, person: Person | null, at: string | null): string {
  const by = person?.name ? ` by ${person.name}` : '';
  const time = at ? ` at ${formatTime(at)}` : '';
  return `${verb}${by}${time}`;
}

/** The last action of a card: what, by whom and when, or that there was none today. */
export function lastActionText(view: CardView): string {
  const event = view.lastAction;
  if (!event) return 'No action yet';
  return whoDid(eventText(event, view.labels), event.by, event.at);
}

/** Who saved the card and when; empty for a card that is not saved. */
export function savedLine(view: CardView): string {
  const entry = view.entry;
  if (!entry || entry.outcome === 'open') return '';
  return whoDid('Saved', entry.updated_by, entry.updated_at);
}

/** Who filled the second refill and when; empty unless it is saved. */
export function secondSavedLine(view: CardView): string {
  if (!view.second.saved) return '';
  return whoDid('Second refill saved', view.second.saved_by, view.second.saved_at);
}

/** The sentence under the status of a sheet: what the state means for the person looking at it. */
export function noticeFor(view: CardView, options: { admin: boolean }): string {
  const hint = options.admin ? 'Use Reopen card to start again.' : 'A housekeeping admin can reopen it.';
  switch (view.state) {
    case 'open':
      return 'Counters start at 0. If no refill is needed, choose Items already there.';
    case 'refilled':
    case 'second_open':
      if (view.second.saved) return `Refilled, and the second refill is saved. Refill quantities are locked. ${hint}`;
      if (view.state === 'second_open') return 'Refilled. The second refill is open below. Refill quantities are locked.';
      return `Refilled. The standard fill is once a day, so refill quantities are locked. ${
        options.admin ? 'Use Open second refill, or Reopen card to do it again.' : 'A housekeeping admin can open a second refill.'
      }`;
    case 'already':
      return `Items already there: the earlier fill was left untouched. No refill is needed and refill quantities are locked. ${hint}`;
    default:
      return `${view.look.label} saved. Refill quantities are locked. ${hint}`;
  }
}
