/**
 * What part 2 says in words: the sentences of refusals, the summary of a people file, and the roll call's counts. Pure
 * functions, so the screens, the outbox handlers and the tests all say the same thing.
 */
import { refusalSentence } from '../format';
import type { ImportSummary, Rejection, RollMode } from './types';

export const EXISTED_SENTENCE = 'That trip already exists. No duplicate was created.';
export const CREATED_SENTENCE = 'Your trip was created.';
export const UPDATED_SENTENCE = 'Your changes were saved.';
export const DELETED_SENTENCE = 'The trip was deleted.';
export const FULL_SENTENCE = 'This trip is full.';
export const OFFLINE_IMPORT_SENTENCE = 'Importing a file needs a connection. Connect and try again.';
export const QUEUED_SENTENCE = 'Saved on this phone. It will be sent when you are back online.';
export const REFUSED_FALLBACK = "That didn't go through. Try again.";
export const NOT_SAVED_MESSAGE = "We couldn't save that on this phone. Try again.";

/**
 * The sentence for a refusal of the server: the part 1 words for `full`, `departed` and `closed`, our own for a duplicate, and
 * the server's own sentence for any other reason.
 */
export function manageSentence(rejection: Pick<Rejection, 'reason' | 'message'>): string {
  if (rejection.reason === 'duplicate') return 'Another trip already has this name, time and place.';
  return refusalSentence(rejection.reason) ?? (rejection.message.trim() !== '' ? rejection.message.trim() : REFUSED_FALLBACK);
}

function plural(n: number, one: string, many: string): string {
  return n === 1 ? `${n} ${one}` : `${n} ${many}`;
}

/** The summary of a people file as one line: "5 added, 1 already there, 2 not found, 1 skipped because the trip is full." */
export function summaryLine(summary: ImportSummary): string {
  const parts: string[] = [`${summary.added} added`];
  if (summary.duplicates > 0) parts.push(`${summary.duplicates} already there`);
  if (summary.unmatched > 0) parts.push(`${summary.unmatched} not found`);
  if (summary.skipped_full > 0) parts.push(`${summary.skipped_full} skipped because the trip is full`);
  return `${parts.join(', ')}.`;
}

/** What a file with nothing in it says. */
export function isEmptySummary(summary: ImportSummary): boolean {
  return summary.total_rows === 0;
}

/** "3 of 12 present". */
export function presentLine(present: number, total: number): string {
  return `${present} of ${total} present`;
}

/** "12 people" or "1 person". */
export function peopleCount(total: number): string {
  return plural(total, 'person', 'people');
}

export const MODE_LABEL: Record<RollMode, string> = { depart: 'Leaving', return: 'Returning' };

/** The button that marks the trip after the roll call: "Mark as left" or "Mark as returned". */
export const MARK_LABEL: Record<RollMode, string> = { depart: 'Mark as left', return: 'Mark as returned' };
export const MARKED_LABEL: Record<RollMode, string> = { depart: 'Marked as left', return: 'Marked as returned' };

export function markConfirm(mode: RollMode, present: number, total: number): { title: string; message: string; confirmLabel: string } {
  const counted = `${presentLine(present, total)} on this roll call.`;
  return mode === 'depart'
    ? { title: 'Mark this trip as left?', message: `${counted} Everyone will see that the trip has left.`, confirmLabel: MARK_LABEL.depart }
    : { title: 'Mark this trip as returned?', message: `${counted} Everyone will see that the trip is back.`, confirmLabel: MARK_LABEL.return };
}
