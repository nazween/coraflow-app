/**
 * What is typed on a Minibar card and not saved yet: the auto-save of progress (wave C plan section 4, HK-10).
 *
 * The portal keeps what is typed (the quantities of the standard fill and of the second refill, and the note) and gives it back with
 * the board. This file keeps the same on the phone, so that three things hold:
 *
 *   - reopening a card shows at once what was typed, whether or not the portal has it already;
 *   - a change the portal could not take (no signal) is not lost: it waits here and goes out with the next change, or when the
 *     connection comes back (the open sheet sends its own card; the board sends the rest, sheet or no sheet);
 *   - the board's rows follow what is typed while it is typed (the refill total, the note flag).
 *
 * A field is "waiting" (dirty) from the change until the portal says it kept exactly that change. A change made while its save is on
 * its way stays waiting and goes with the next one. The auto-save never goes through the outbox and never tells the person it failed:
 * it is sent again by the next change. Nothing here is written to disk: a draft lives as long as the app runs.
 */
import { useCallback, useEffect, useSyncExternalStore } from 'react';

import { useDebouncedCallback } from '@/features/opskit';

import { getNetMonitor, useIsOnline } from '@/lib/net';
import { registerWipeHook } from '@/lib/storage';

import { patchProgress, progressBody, sheetOf, type ProgressSender } from './api';
import { PROGRESS_FIELDS, type ProgressField, type SaveOutcome } from './schemas';

/** The wait after the last change of a card before its progress is sent. */
export const PROGRESS_DEBOUNCE_MS = 800;

/**
 * After an auto-save the portal did not take while the phone counted as online (a timeout, a busy portal), the waits before it is
 * tried again by itself, one try after each. After the last one it goes again with the next change or when the connection changes.
 */
export const PROGRESS_RETRY_MS: readonly number[] = [5000, 15000];

/**
 * How long the app waits. It is one object so that a test can make the wait longer and tap a card without the wait running out on a
 * loaded machine; the app never changes it.
 */
export const progressTiming = { debounceMs: PROGRESS_DEBOUNCE_MS };

export type { ProgressSender };

export type DraftStatus = 'clean' | 'saving' | 'saved' | 'unsaved';

/** The three things a card's sheets hold. */
export interface SheetValues {
  items: Record<string, number>;
  second_items: Record<string, number>;
  notes: string;
}

export interface CardDraft extends SheetValues {
  /** The service day the draft belongs to. A draft of another day is never shown. */
  date: string;
  /**
   * The outcome chosen on this phone and not saved. The portal's progress has no outcome, so it lives here only: nothing is sent
   * for it, and it is back at Refill when the card is saved or another day starts.
   */
  outcome: SaveOutcome;
  /** Bumped on every change of the field. */
  rev: Record<ProgressField, number>;
  /** Typed, and not known to be on the portal yet. */
  dirty: Record<ProgressField, boolean>;
  /**
   * When (this phone's clock, ms) the field was last changed here or last kept by the portal. A board read asked at or before that
   * moment may hold an older copy of the field, so it does not replace the draft's (see `adopt`).
   */
  keptAt: Record<ProgressField, number>;
  status: DraftStatus;
  /** The resort time of the last save the portal kept ("09:30"). */
  savedAt: string | null;
}

function noFlags(): Record<ProgressField, boolean> {
  return { items: false, second_items: false, notes: false };
}

function noRevs(): Record<ProgressField, number> {
  return { items: 0, second_items: 0, notes: 0 };
}

function noTimes(): Record<ProgressField, number> {
  return { items: 0, second_items: 0, notes: 0 };
}

function hasWaiting(dirty: Record<ProgressField, boolean>): boolean {
  return PROGRESS_FIELDS.some((field) => dirty[field]);
}

function sameQuantities(a: Record<string, number>, b: Record<string, number>): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

/** True when nothing is counted. */
function isEmpty(quantities: Record<string, number>): boolean {
  return Object.values(quantities).every((value) => value === 0);
}

/** What the portal takes off the two ends of a note: spaces, tabs and line breaks. */
const EDGE_BLANKS = ' \t\n\r';

function withoutBlanksAround(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && EDGE_BLANKS.includes(text[start])) start += 1;
  while (end > start && EDGE_BLANKS.includes(text[end - 1])) end -= 1;
  return text.slice(start, end);
}

/**
 * A note as the portal keeps it (`HousekeepingMinibarService::cleanNotes`): line breaks as single new lines, no control character
 * other than tab and new line, and nothing around it. The portal gives that copy back with the board, so it is how the app tells
 * the portal's copy of a note from another note.
 */
export function asPortalKeeps(notes: string): string {
  let text = '';
  for (const char of notes.replace(/\r\n?/g, '\n')) {
    const code = char.charCodeAt(0);
    if ((code < 0x20 && char !== '\t' && char !== '\n') || code === 0x7f) continue;
    text += char;
  }
  return withoutBlanksAround(text);
}

/** The progress the portal holds for a card, as a sheet starts from it. */
export function sheetOfProgress(progress: { items: Record<string, number> | null; second_items: Record<string, number> | null; notes: string | null } | null | undefined, itemKeys: readonly string[]): SheetValues {
  return {
    items: sheetOf(progress?.items, itemKeys),
    second_items: sheetOf(progress?.second_items, itemKeys),
    notes: progress?.notes ?? '',
  };
}

/**
 * The drafts of the cards this phone typed on, by card id. One instance is shared by the screens (`draftBook`); a test makes its own.
 */
export interface DraftBookOptions {
  /** Whether the phone counts as online now; a retry is only sent while it is. Default: always online. */
  isOnline?: () => boolean;
  /** The waits before a failed auto-save is tried again by itself. Default: none (a test's own book). */
  retryMs?: readonly number[];
}

export class DraftBook {
  private readonly drafts = new Map<string, CardDraft>();
  /** The cards whose failed auto-save is tried again by itself: the timer that waits, and how many tries were started. */
  private readonly retries = new Map<string, { timer: ReturnType<typeof setTimeout> | null; tries: number }>();
  private readonly isOnline: () => boolean;
  private readonly retryMs: readonly number[];
  /** The cards whose save is on its way, and whether it was asked again meanwhile. */
  private readonly sending = new Map<string, { again: boolean }>();
  private readonly listeners = new Set<(card: string) => void>();
  /** Bumped whenever every draft is forgotten, so the answer of a save that was on its way is dropped. */
  private generation = 0;

  constructor(options: DraftBookOptions = {}) {
    this.isOnline = options.isOnline ?? (() => true);
    this.retryMs = options.retryMs ?? [];
  }

  get(card: string): CardDraft | null {
    return this.drafts.get(card) ?? null;
  }

  /** Forgets every draft and everyone listening (a new test). */
  reset(): void {
    this.forgetAll();
    this.listeners.clear();
  }

  /**
   * Forgets every draft, whoever was typing: the app wipes what belongs to a person at sign-out and "End shift", so the next person
   * on a shared phone never sees what the last one typed. A save that is on its way is not stopped, but its answer is dropped.
   */
  forgetAll(): void {
    const cards = [...this.drafts.keys()];
    this.drafts.clear();
    this.sending.clear();
    for (const card of [...this.retries.keys()]) this.stopRetry(card);
    this.generation += 1;
    for (const card of cards) this.emit(card);
  }

  /** Makes sure the card has a draft for the service day, starting from what the portal holds. A draft of another day is dropped. */
  open(card: string, date: string, from: SheetValues): CardDraft {
    const existing = this.drafts.get(card);
    if (existing && existing.date === date) return existing;
    const draft: CardDraft = {
      date,
      items: { ...from.items },
      second_items: { ...from.second_items },
      notes: from.notes,
      outcome: 'refill',
      rev: noRevs(),
      dirty: noFlags(),
      keptAt: noTimes(),
      status: 'clean',
      savedAt: null,
    };
    this.put(card, draft);
    return draft;
  }

  /**
   * Takes what the portal holds for the card now, field by field, except where something typed is still waiting. A draft of another
   * day is dropped: nothing of yesterday carries over.
   *
   * `readAt` is when the board was asked for (this phone's clock). A field changed here or kept by the portal at or after that
   * moment keeps the draft's value: the portal may have read the board before the auto-save landed, so its copy can be older than
   * the draft's (a notice about this very tap reads the board while the auto-save is still on its way). Without `readAt` the
   * portal's copy counts as the newer one.
   */
  adopt(card: string, date: string, from: SheetValues, readAt?: number): void {
    const draft = this.drafts.get(card);
    if (!draft) return;
    if (draft.date !== date) {
      this.drafts.delete(card);
      this.emit(card);
      return;
    }
    // The portal keeps a note without the spaces and line breaks around it, and gives that copy back with the board. While nothing
    // of the note waits here, that copy is this phone's own text and does not replace it: the note box shows what the draft holds,
    // so replacing it would take a space from under the person's fingers and join the next word to the last one.
    const sameNote = from.notes === draft.notes || asPortalKeeps(draft.notes) === from.notes;
    const keep = (field: ProgressField): boolean => draft.dirty[field] || (readAt !== undefined && readAt <= draft.keptAt[field]);
    const next: CardDraft = {
      ...draft,
      items: keep('items') ? draft.items : { ...from.items },
      second_items: keep('second_items') ? draft.second_items : { ...from.second_items },
      notes: keep('notes') || sameNote ? draft.notes : from.notes,
    };
    if (!sameQuantities(next.items, draft.items) || !sameQuantities(next.second_items, draft.second_items) || next.notes !== draft.notes) {
      this.put(card, next);
    }
  }

  /** The outcome chosen on the card. Nothing waits for it and nothing is sent: the portal's progress has no outcome. */
  choose(card: string, outcome: SaveOutcome): void {
    const draft = this.drafts.get(card);
    if (!draft || draft.outcome === outcome) return;
    this.put(card, { ...draft, outcome });
  }

  /** The standard fill changed. */
  set(card: string, field: 'items', value: Record<string, number>): void;
  /** The second refill changed. */
  set(card: string, field: 'second_items', value: Record<string, number>): void;
  /** The note changed. */
  set(card: string, field: 'notes', value: string): void;
  set(card: string, field: ProgressField, value: Record<string, number> | string): void {
    const draft = this.drafts.get(card);
    if (!draft) return;
    // The new change is sent after its own wait: a retry of the last failed send is not needed any more.
    this.stopRetry(card);
    const marked = {
      ...draft,
      rev: { ...draft.rev, [field]: draft.rev[field] + 1 },
      dirty: { ...draft.dirty, [field]: true },
      keptAt: { ...draft.keptAt, [field]: Date.now() },
      status: (draft.status === 'saving' ? 'saving' : 'unsaved') as DraftStatus,
    };
    if (field === 'notes') this.put(card, { ...marked, notes: String(value) });
    else if (field === 'items') this.put(card, { ...marked, items: { ...(value as Record<string, number>) } });
    else this.put(card, { ...marked, second_items: { ...(value as Record<string, number>) } });
  }

  /**
   * Sends what is waiting on the card. Answers whether a save was started. While a save is on its way nothing else is sent for the
   * same card: the asking is remembered, and what is still waiting when it settles goes out at once.
   */
  flush(card: string, send: ProgressSender, itemKeys: readonly string[]): Promise<boolean> {
    if (this.sending.has(card)) {
      this.sending.get(card)!.again = true;
      return Promise.resolve(false);
    }
    return this.send(card, send, itemKeys);
  }

  private async send(card: string, send: ProgressSender, itemKeys: readonly string[]): Promise<boolean> {
    const draft = this.drafts.get(card);
    if (!draft || !hasWaiting(draft.dirty)) return false;
    const generation = this.generation;
    const flight = { again: false };
    this.sending.set(card, flight);
    this.put(card, { ...draft, status: 'saving' });
    const typed = {
      items: draft.dirty.items ? draft.items : undefined,
      second_items: draft.dirty.second_items ? draft.second_items : undefined,
      notes: draft.dirty.notes ? draft.notes : undefined,
    };
    const sentFields = PROGRESS_FIELDS.filter((field) => draft.dirty[field]);
    const savedAt = await send(card, progressBody(typed, draft.date, itemKeys));
    // Everything was forgotten while this save was on its way: its answer is for nobody (see `forgetAll`).
    if (generation !== this.generation) return false;
    this.sending.delete(card);
    this.settle(card, draft.rev, sentFields, savedAt);
    if (flight.again) await this.flush(card, send, itemKeys);
    else if (savedAt === null) this.retryLater(card, send, itemKeys);
    else this.stopRetry(card);
    return true;
  }

  /**
   * The portal did not take the auto-save. While the phone counts as online it is tried again by itself after each wait of
   * `retryMs`, one try per wait; offline, the connection coming back sends it (`useProgressAutosave`, `useFlushWaitingDrafts`).
   */
  private retryLater(card: string, send: ProgressSender, itemKeys: readonly string[]): void {
    const draft = this.drafts.get(card);
    if (!draft || !hasWaiting(draft.dirty)) return;
    const retry = this.retries.get(card) ?? { timer: null, tries: 0 };
    if (retry.timer !== null || retry.tries >= this.retryMs.length) return;
    const timer = setTimeout(() => {
      retry.timer = null;
      if (this.retries.get(card) !== retry || !this.isOnline()) return;
      void this.flush(card, send, itemKeys);
    }, this.retryMs[retry.tries]);
    // A waiting retry never keeps a test run alive by itself.
    (timer as { unref?: () => void }).unref?.();
    retry.timer = timer;
    retry.tries += 1;
    this.retries.set(card, retry);
  }

  private stopRetry(card: string): void {
    const retry = this.retries.get(card);
    if (!retry) return;
    if (retry.timer !== null) clearTimeout(retry.timer);
    this.retries.delete(card);
  }

  /**
   * Sends what is waiting on every card of the service day. The sheet sends only its own card (`useProgressAutosave`), so this is
   * what sends the rest when the connection comes back and the sheets are closed, and when the screen opens with something still
   * waiting. A draft of another day is left alone: the portal refuses it. Answers whether a save was started.
   */
  async flushWaiting(send: ProgressSender, itemKeys: readonly string[], date: string): Promise<boolean> {
    const waiting = [...this.drafts].filter(([, draft]) => draft.date === date && hasWaiting(draft.dirty)).map(([card]) => card);
    const started = await Promise.all(waiting.map((card) => this.flush(card, send, itemKeys)));
    return started.some(Boolean);
  }

  /**
   * A save came back: what was sent and did not change since is on the portal now; the rest still waits. Each field the portal kept
   * is stamped, so a board read asked before this moment does not put its older copy back (see `adopt`).
   */
  private settle(card: string, sent: Record<ProgressField, number>, sentFields: readonly ProgressField[], savedAt: string | null): void {
    const draft = this.drafts.get(card);
    if (!draft) return;
    if (savedAt === null) {
      this.put(card, { ...draft, status: this.resting(card, draft.dirty, draft.savedAt) });
      return;
    }
    const dirty = {
      items: draft.dirty.items && draft.rev.items !== sent.items,
      second_items: draft.dirty.second_items && draft.rev.second_items !== sent.second_items,
      notes: draft.dirty.notes && draft.rev.notes !== sent.notes,
    };
    const now = Date.now();
    const keptAt = { ...draft.keptAt };
    for (const field of sentFields) keptAt[field] = Math.max(keptAt[field], now);
    this.put(card, { ...draft, dirty, keptAt, status: this.resting(card, dirty, savedAt), savedAt });
  }

  /**
   * The status of a card once a field stopped waiting (a failed save, or a field a save made the card's own): a save still on its
   * way keeps it "saving" and a field that still waits keeps "unsaved", but with nothing left the card is not "unsaved": it is as
   * the portal has it, saved at the time of the last save the portal kept, or clean when nothing was saved from this phone.
   */
  private resting(card: string, dirty: Record<ProgressField, boolean>, savedAt: string | null): DraftStatus {
    if (this.sending.has(card)) return 'saving';
    if (hasWaiting(dirty)) return 'unsaved';
    return savedAt === null ? 'clean' : 'saved';
  }

  /**
   * The standard fill was saved (or locked by someone else): what was typed is the card's own now, and the outcome chosen on this
   * phone went with the sheet it belonged to. The note stays.
   */
  dropItems(card: string, itemKeys: readonly string[]): void {
    const draft = this.drafts.get(card);
    if (!draft || (draft.dirty.items !== true && isEmpty(draft.items) && draft.outcome === 'refill')) return;
    const dirty = { ...draft.dirty, items: false };
    this.put(card, { ...draft, items: sheetOf({}, itemKeys), outcome: 'refill', dirty, status: this.resting(card, dirty, draft.savedAt) });
  }

  /**
   * The second refill was saved, or is no longer open (the card was cleared): what was typed for it is dropped. While it is open and
   * unfilled the typed quantities stay, even though the card itself is saved.
   */
  dropSecond(card: string, itemKeys: readonly string[]): void {
    const draft = this.drafts.get(card);
    if (!draft || (draft.dirty.second_items !== true && isEmpty(draft.second_items))) return;
    const dirty = { ...draft.dirty, second_items: false };
    this.put(card, { ...draft, second_items: sheetOf({}, itemKeys), dirty, status: this.resting(card, dirty, draft.savedAt) });
  }

  /** Forgets the card's draft. */
  forget(card: string): void {
    this.stopRetry(card);
    if (!this.drafts.delete(card)) return;
    this.emit(card);
  }

  /** Tells the listener after every change of a draft, with the card's id. Answers what stops it. */
  subscribe(listener: (card: string) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private put(card: string, draft: CardDraft): void {
    this.drafts.set(card, draft);
    this.emit(card);
  }

  private emit(card: string): void {
    for (const listener of [...this.listeners]) listener(card);
  }
}

/** The drafts of the cards this phone typed on. */
export const draftBook = new DraftBook({ isOnline: () => getNetMonitor().isOnline(), retryMs: PROGRESS_RETRY_MS });

/** Empties the drafts (the module's tests). */
export function resetDraftBook(): void {
  draftBook.reset();
}

// What one person typed must not reach the next person on a shared phone, as with the module's refusals.
registerWipeHook('hk.minibar.drafts', () => {
  draftBook.forgetAll();
});

function subscribeAll(listener: () => void): () => void {
  return draftBook.subscribe(() => listener());
}

/** The draft of a card as it is now, following its changes; null while the card was not opened on this phone. */
export function useCardDraft(card: string | null): CardDraft | null {
  return useSyncExternalStore(
    subscribeAll,
    () => (card === null ? null : draftBook.get(card)),
    () => null,
  );
}

/** The sentence under the note, as the website has it: what the portal has and what it does not. */
export function progressLine(draft: CardDraft, online: boolean): string {
  switch (draft.status) {
    case 'saving':
      return 'Saving…';
    case 'saved':
      return draft.savedAt ? `Saved ${draft.savedAt}` : 'Saved';
    case 'unsaved':
      return online ? 'Not saved yet. It goes again with your next change.' : 'Not saved yet. It sends when you are back online.';
    default:
      return 'Notes and quantities save as you type';
  }
}

export interface ProgressAutosave extends SheetValues {
  /** The draft as it is now. */
  draft: CardDraft;
  /** The standard fill changed. */
  setItems(items: Record<string, number>): void;
  /** The second refill changed. */
  setSecondItems(items: Record<string, number>): void;
  /** The note changed. */
  setNotes(notes: string): void;
  /** Sends what is waiting now, instead of after the wait. A save calls it first: once the card is saved, the portal drops the draft. */
  flush(): Promise<boolean>;
}

export interface ProgressAutosaveInput {
  card: string;
  /** The service day of the board. */
  date: string;
  itemKeys: readonly string[];
  /** What the portal holds for the card, to start from when this phone holds nothing. */
  from: SheetValues;
}

/**
 * The draft of the open card and the three ways to change it. A change is sent `PROGRESS_DEBOUNCE_MS` after the last one; a change
 * still waiting when the card closes is sent as it closes. Back online, or opened with something still waiting, it is sent at once.
 */
export function useProgressAutosave({ card, date, itemKeys, from }: ProgressAutosaveInput): ProgressAutosave {
  const online = useIsOnline();
  const draft = useCardDraft(card);

  // The card was not opened through its row (a sheet that outlived its board): it starts from what the portal holds.
  useEffect(() => {
    draftBook.open(card, date, from);
    // `from` changes with every board answer; opening is needed once per card and day.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card, date]);

  const sendNow = useCallback((): Promise<boolean> => draftBook.flush(card, patchProgress, itemKeys), [card, itemKeys]);
  const schedule = useDebouncedCallback(() => {
    void sendNow();
  }, progressTiming.debounceMs, { flushOnUnmount: true });
  const mark = useCallback(() => {
    schedule();
  }, [schedule]);

  // Back online, or opened with something still waiting: send it.
  useEffect(() => {
    if (online) void sendNow();
  }, [online, sendNow]);

  const setItems = useCallback(
    (items: Record<string, number>) => {
      draftBook.set(card, 'items', items);
      mark();
    },
    [card, mark],
  );
  const setSecondItems = useCallback(
    (items: Record<string, number>) => {
      draftBook.set(card, 'second_items', items);
      mark();
    },
    [card, mark],
  );
  const setNotes = useCallback(
    (notes: string) => {
      draftBook.set(card, 'notes', notes);
      mark();
    },
    [card, mark],
  );
  const flush = useCallback(async (): Promise<boolean> => {
    schedule.cancel();
    return sendNow();
  }, [schedule, sendNow]);

  const shown = draft ?? { ...from, date, outcome: 'refill' as const, rev: noRevs(), dirty: noFlags(), keptAt: noTimes(), status: 'clean' as const, savedAt: null };
  return { draft: shown, items: shown.items, second_items: shown.second_items, notes: shown.notes, setItems, setSecondItems, setNotes, flush };
}
