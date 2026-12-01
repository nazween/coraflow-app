/**
 * What the server refused about an inspection, kept in memory by inspection id (task C-APP-AUD-01).
 *
 * The runner sends answers, photos and the Complete through the outbox, so a refusal can arrive when the runner is not on screen (the
 * phone was offline, the app was closed). The two refusals the runner must act on are kept here, keyed by the inspection:
 *
 *   `inspection_locked`   409: the inspection was completed and this person may no longer change it. The runner turns its draft
 *                         read-only and offers the report.
 *   `inspection_missing`  404: the inspection is gone (it was deleted). The runner drops its draft and closes with the sentence.
 *
 * The runner reads `useInspectionRejection(id)` (or `getInspectionRejection(id)` once) when it mounts, so it reacts even to a refusal that
 * came while it was not there, and calls `clearInspectionRejection(id)` once it has dealt with it. Nothing is written to disk, and the
 * store is emptied at sign-out and "End shift" (the wipe hook below), so one person's refusal never reaches the next person on a shared
 * phone.
 *
 * Only ids, the kind of write and the server's own sentence are kept: never an answer, a note or a photo.
 */
import { create } from 'zustand';

import { registerWipeHook } from '@/lib/storage';

/** The two reasons the runner acts on. */
export type RejectionReason = 'inspection_locked' | 'inspection_missing';

export const REJECTION_REASONS: readonly RejectionReason[] = ['inspection_locked', 'inspection_missing'];

export function isRejectionReason(value: unknown): value is RejectionReason {
  return typeof value === 'string' && (REJECTION_REASONS as readonly string[]).includes(value);
}

export interface InspectionRejection {
  /** The outbox kind that was refused: `answers.save`, `photo.upload` or `inspection.complete`. */
  kind: string;
  inspection_id: number;
  reason: RejectionReason;
  /** One plain sentence for the person: the server's own, or ours when it sent none. */
  message: string;
}

export const LOCKED_SENTENCE = 'This inspection was completed and can no longer be changed. If something needs correcting, ask an audit administrator.';
export const MISSING_SENTENCE = 'This inspection no longer exists. It may have been deleted.';

/** The website's bare answers to a Complete of an inspection that is gone. They name nothing, so the app's own sentence is used. */
const BARE_MISSING = new Set(['not found', 'inspection not found']);

function isBareMissing(message: string): boolean {
  return BARE_MISSING.has(message.trim().replace(/[.!]+$/g, '').toLowerCase());
}

/**
 * One sentence for the person: the server's own when it sent one that says something, else the app's words for the reason. A bare
 * "Not found" says nothing about the inspection, so it is replaced too.
 */
export function sentenceFor(reason: RejectionReason, message?: unknown): string {
  if (typeof message === 'string' && message.trim() !== '' && !isBareMissing(message)) return message.trim();
  return reason === 'inspection_locked' ? LOCKED_SENTENCE : MISSING_SENTENCE;
}

interface RejectionState {
  byInspection: Record<number, InspectionRejection>;
}

const useRejectionStore = create<RejectionState>(() => ({ byInspection: {} }));

/** Keeps a refusal. A later one for the same inspection replaces the earlier one. */
export function recordInspectionRejection(rejection: InspectionRejection): void {
  useRejectionStore.setState((state) => ({ byInspection: { ...state.byInspection, [rejection.inspection_id]: rejection } }));
}

/** The refusal kept for an inspection, or null. */
export function getInspectionRejection(inspectionId: number): InspectionRejection | null {
  return useRejectionStore.getState().byInspection[inspectionId] ?? null;
}

/** Forgets the refusal of an inspection (the runner dealt with it). */
export function clearInspectionRejection(inspectionId: number): void {
  useRejectionStore.setState((state) => {
    if (!(inspectionId in state.byInspection)) return state;
    const next = { ...state.byInspection };
    delete next[inspectionId];
    return { byInspection: next };
  });
}

/** Re-renders the component when the inspection's refusal changes. */
export function useInspectionRejection(inspectionId: number | null | undefined): InspectionRejection | null {
  return useRejectionStore((state) => (typeof inspectionId === 'number' ? state.byInspection[inspectionId] ?? null : null));
}

/** Every refusal kept now, for diagnostics and tests. */
export function listInspectionRejections(): InspectionRejection[] {
  return Object.values(useRejectionStore.getState().byInspection);
}

/** Forgets everything. For the tests and for the wipe at sign-out. */
export function resetInspectionRejections(): void {
  useRejectionStore.setState({ byInspection: {} });
}

registerWipeHook('audit.rejections', () => {
  resetInspectionRejections();
});
