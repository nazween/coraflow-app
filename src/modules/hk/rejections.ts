/**
 * What the server refused about a housekeeping write, kept in memory so the screen can say so (wave C plan section 4).
 *
 * A write of My rooms is refused for good when the server answers 403 (the room is no longer yours, the service is closed, the visit
 * is locked), 422 (a queued change older than 12 hours: `reason: stale_action`; a note with a guest name), 404 or 409. The answer can
 * come at once (a live post) or much later (a write that waited on the phone), when the screen may not even be open, so the refusal is
 * recorded here and the screen reads the list when it mounts.
 *
 * Only the server's own sentence, the kind of write, the room number and (for a refused note) the words the person wrote are kept, so
 * that they can be shown again and edited. Nothing is written to disk, and the store is emptied at sign-out and "End shift", so one
 * person's refusal never reaches the next person on a shared phone.
 */
import { useMemo } from 'react';
import { create } from 'zustand';

import { registerWipeHook } from '@/lib/storage';

/** What an `ApiError` and an `OutboxError` have in common. */
export interface ErrorLike {
  status?: number;
  code?: string;
  message?: string;
  fields?: Record<string, string[]>;
  reason?: string | null;
}

export interface Rejection {
  id: string;
  /** The outbox kind: `visit.in`, `visit.out`, `visit.autosave`, `visit.save`, `note.add`, `minibar.save` or `minibar.second`. */
  kind: string;
  /** One plain sentence for the person: the server's own, or ours when it sent none. */
  message: string;
  reason: string | null;
  status: number | null;
  code: string | null;
  room_no: string | null;
  /** The Minibar card a minibar write was about. */
  card: string | null;
  /** The words of a refused note, so that the person can edit them. */
  text: string | null;
  /** Epoch milliseconds. */
  at: number;
}

export const STALE_SENTENCE = 'This change was made more than 12 hours ago and was not saved.';
export const NOT_ALLOCATED_SENTENCE = 'This room is not assigned to you.';
export const MORNING_CLOSED_SENTENCE = 'The morning service is closed. Ask a supervisor to change this visit.';
export const DAY_ENDED_SENTENCE = 'The service day has ended. Ask a supervisor to change this visit.';
export const NOT_EDITABLE_SENTENCE = 'You cannot edit this visit.';
export const FORBIDDEN_SENTENCE = "You can't change this room any more.";
export const NOT_FOUND_SENTENCE = "We couldn't find that room or visit.";
export const INVALID_SENTENCE = "The portal didn't accept that change.";
export const CONFLICT_SENTENCE = 'That change clashed with another one and was not saved.';
export const GENERIC_SENTENCE = "That didn't go through.";

/**
 * The outbox's own code for an entry that died because the entry it depends on died (`src/lib/outbox`): not a refusal of the portal, so
 * it is never shown as one of its own (see `refuse` in outbox.ts).
 */
export const DEPENDENCY_FAILED = 'dependency_failed';

/** The words for a refusal that came without a usable sentence. */
export function sentenceFor(status: number | undefined, code: string | undefined, reason: string | null | undefined): string {
  switch (reason) {
    case 'stale_action':
      return STALE_SENTENCE;
    case 'not_allocated':
      return NOT_ALLOCATED_SENTENCE;
    case 'morning_closed':
      return MORNING_CLOSED_SENTENCE;
    case 'service_day_ended':
      return DAY_ENDED_SENTENCE;
    case 'not_editable':
      return NOT_EDITABLE_SENTENCE;
    default:
      break;
  }
  if (status === 403) return FORBIDDEN_SENTENCE;
  if (status === 404) return NOT_FOUND_SENTENCE;
  if (status === 409) return CONFLICT_SENTENCE;
  if (status === 422 || code === 'validation_failed') return INVALID_SENTENCE;
  return GENERIC_SENTENCE;
}

function usable(message: unknown): string | null {
  return typeof message === 'string' && message.trim() !== '' ? message.trim() : null;
}

/** The sentence for a refusal: the server's own wins; a `stale_action` always says the 12 hour sentence. */
export function messageOf(error: ErrorLike): string {
  if (error.reason === 'stale_action') return usable(error.message) ?? STALE_SENTENCE;
  return usable(error.message) ?? sentenceFor(error.status, error.code, error.reason);
}

/** What the note field says for a refused note: the message of `fields.body` (the guest-name rule), else the server's sentence. */
export function noteFieldMessage(error: ErrorLike): string {
  return usable(error.fields?.body?.[0]) ?? messageOf(error);
}

export interface RejectionContext {
  room_no?: string | null;
  card?: string | null;
  text?: string | null;
}

/** A refusal record for an error. The note kinds take the sentence of the body field. */
export function rejectionFromError(kind: string, error: ErrorLike, context: RejectionContext = {}): Omit<Rejection, 'id' | 'at'> {
  return {
    kind,
    message: kind === 'note.add' ? noteFieldMessage(error) : messageOf(error),
    reason: error.reason ?? null,
    status: typeof error.status === 'number' ? error.status : null,
    code: error.code ?? null,
    room_no: context.room_no ?? null,
    card: context.card ?? null,
    text: context.text ?? null,
  };
}

// ---------------------------------------------------------------------------------------------------------
// The store
// ---------------------------------------------------------------------------------------------------------

interface RejectionState {
  items: Rejection[];
}

export const useRejectionStore = create<RejectionState>(() => ({ items: [] }));

let counter = 0;

/** Keeps a refusal and answers it. The newest is last. */
export function recordRejection(input: Omit<Rejection, 'id' | 'at'>): Rejection {
  counter += 1;
  const rejection: Rejection = { ...input, id: `hk-rejection-${counter}`, at: Date.now() };
  useRejectionStore.setState((state) => ({ items: [...state.items, rejection] }));
  return rejection;
}

export function dismissRejection(id: string): void {
  useRejectionStore.setState((state) => ({ items: state.items.filter((item) => item.id !== id) }));
}

export function getRejections(): Rejection[] {
  return useRejectionStore.getState().items;
}

export function clearRejections(): void {
  useRejectionStore.setState({ items: [] });
}

export interface RejectionFilter {
  room_no?: string;
  kinds?: readonly string[];
  /** Leave out these kinds. */
  except?: readonly string[];
}

export function matches(item: Rejection, filter: RejectionFilter): boolean {
  if (filter.room_no !== undefined && item.room_no !== filter.room_no) return false;
  if (filter.kinds && !filter.kinds.includes(item.kind)) return false;
  if (filter.except && filter.except.includes(item.kind)) return false;
  return true;
}

/** The refusals that match, oldest first. The list changes only when a refusal is recorded or dismissed. */
export function useRejections(filter: RejectionFilter = {}): Rejection[] {
  const items = useRejectionStore((state) => state.items);
  const { room_no, kinds, except } = filter;
  const kindsKey = kinds ? kinds.join('|') : '';
  const exceptKey = except ? except.join('|') : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the keys stand for the two lists
  return useMemo(() => items.filter((item) => matches(item, { room_no, kinds, except })), [items, room_no, kindsKey, exceptKey]);
}

// What one person was refused must not reach the next person on a shared phone.
registerWipeHook('hk.rejections', () => {
  clearRejections();
});
