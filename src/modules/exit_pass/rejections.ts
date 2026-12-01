/**
 * What the server said when it refused a write of this module, kept in memory by outbox entry id.
 *
 * The outbox keeps a refused entry (state `dead`) with its body, so the values of a pass are never lost; but its `lastError` holds
 * only the status and the code, never a sentence. The hub's error row and the form that reopens with the values need the
 * sentence, and a 422's field messages, so the handler records them here when the outbox reports the refusal. After the app has
 * been closed the memory is gone, and the row says the same thing in words made from the status and code.
 *
 * Nothing here is written to disk, and the store is emptied at sign-out and "End shift".
 */
import { useSyncExternalStore } from 'react';

import type { OutboxEntry, OutboxError } from '@/lib/outbox';
import { registerWipeHook } from '@/lib/storage';

export interface Rejection {
  /** One plain sentence for the person. */
  message: string;
  /** The messages of a 422, by the server's field name. */
  fields: Record<string, string[]>;
  status?: number;
  code?: string;
  reason?: string;
}

export const OPEN_PASS_SENTENCE = 'You already have a pass waiting for your HOD. You can change it instead.';
export const LOCKED_SENTENCE = 'Your head of department has already answered this pass, so it can no longer be changed.';
export const STALE_SENTENCE = 'That pass changed while you were working on it. Open it again to see where it is now.';
export const FORBIDDEN_SENTENCE = "You can't do that with this pass.";
export const NOT_FOUND_SENTENCE = "We couldn't find that pass. It may have been withdrawn.";
export const INVALID_SENTENCE = "The portal didn't accept these details. Check them and try again.";
export const GENERIC_SENTENCE = "That didn't go through. Try again.";

/** The words for a refusal that came without a usable sentence. */
export function sentenceFor(status: number | undefined, code: string | undefined, reason: string | undefined): string {
  if (reason === 'open_pass_exists') return OPEN_PASS_SENTENCE;
  if (reason === 'locked') return LOCKED_SENTENCE;
  if (code === 'stale') return STALE_SENTENCE;
  if (status === 403) return FORBIDDEN_SENTENCE;
  if (status === 404) return NOT_FOUND_SENTENCE;
  if (status === 422) return INVALID_SENTENCE;
  return GENERIC_SENTENCE;
}

function usable(message: unknown): string | null {
  return typeof message === 'string' && message.trim() !== '' ? message.trim() : null;
}

/** The refusal an outbox error stands for. The server's own sentence wins. */
export function rejectionFromError(error: OutboxError): Rejection {
  return {
    message: usable(error.message) ?? sentenceFor(error.status, error.code, error.reason),
    fields: error.fields ?? {},
    status: error.status,
    code: error.code,
    reason: error.reason,
  };
}

/** The refusal of a dead entry whose sentence is no longer in memory: its `lastError` is "<status> <code> <reason>". */
export function rejectionFromEntry(entry: Pick<OutboxEntry, 'lastError'>): Rejection {
  const parts = (entry.lastError ?? '').split(/\s+/).filter((part) => part !== '');
  const status = parts[0] && /^\d{3}$/.test(parts[0]) ? Number(parts[0]) : undefined;
  const rest = status === undefined ? parts : parts.slice(1);
  const [code, reason] = rest;
  return { message: sentenceFor(status, code, reason), fields: {}, status, code, reason };
}

// ---------------------------------------------------------------------------------------------------------
// The store
// ---------------------------------------------------------------------------------------------------------

const rejections = new Map<string, Rejection>();
const listeners = new Set<() => void>();
let version = 0;

function changed(): void {
  version += 1;
  for (const listener of [...listeners]) listener();
}

export function recordRejection(entryId: string, rejection: Rejection): void {
  rejections.set(entryId, rejection);
  changed();
}

export function forgetRejection(entryId: string): void {
  if (rejections.delete(entryId)) changed();
}

/** What the server said about an entry, or what its status and code mean when the memory of it is gone. */
export function rejectionOf(entry: Pick<OutboxEntry, 'id' | 'lastError'>): Rejection {
  return rejections.get(entry.id) ?? rejectionFromEntry(entry);
}

/** Re-renders a component whenever a refusal is recorded or forgotten. Read `rejectionOf` during the same render. */
export function useRejectionVersion(): number {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => version,
    () => version,
  );
}

export function resetRejections(): void {
  rejections.clear();
  changed();
}

// What one person was refused must not reach the next person on a shared phone.
registerWipeHook('exit_pass.rejections', () => {
  resetRejections();
});
