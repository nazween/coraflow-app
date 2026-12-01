/**
 * What the three online-only writes do with a refusal of the inspection itself (task C-APP-AUD-02; acceptance 8).
 *
 * Deleting a photo, saving a mark-up and saving a signature do not go through the outbox, so the core's handlers never see
 * their refusals. The two the runner acts on are kept the same way as there (`rejections.ts` of the core), so the same banner
 * and the same closing run:
 *
 *   `inspection_locked`   the runner turns read-only and offers the report;
 *   `inspection_missing`  the runner drops its draft and closes with the server's sentence.
 *
 * A refusal that a retry cannot change (a 409 or a 404 that is neither of the two) is shown with the server's own sentence,
 * never worded as "Try again".
 */
import { errorSentence, type ErrorLike } from '@/ui';

import { isRejectionReason, recordInspectionRejection, sentenceFor, type RejectionReason } from '../rejections';

/** The online-only writes of the runner, named as the gateway knows them. */
export type OnlineWrite = 'delete_inspection_photo' | 'save_annotated_photo' | 'save_signature';

/** The shape of the client's ApiError this file reads. */
interface Refusal {
  status?: number | null;
  message?: string | null;
  reason?: unknown;
}

/**
 * Keeps the refusal when it is one of the two the runner acts on. Answers true when it was: the screen then says nothing
 * more (the banner or the closing says it) and closes what it opened.
 */
export function noteWriteRefusal(kind: OnlineWrite, inspectionId: number, error: unknown): boolean {
  const refusal = (typeof error === 'object' && error !== null ? error : {}) as Refusal;
  if (!isRejectionReason(refusal.reason)) return false;
  const reason: RejectionReason = refusal.reason;
  recordInspectionRejection({ kind, inspection_id: inspectionId, reason, message: sentenceFor(reason, refusal.message) });
  return true;
}

/** The sentence for a refusal that a retry cannot change (a 409 or a 404): the server's own. Null for any other failure. */
export function finalSentence(error: unknown): string | null {
  const refusal = (typeof error === 'object' && error !== null ? error : {}) as Refusal;
  if (refusal.status !== 409 && refusal.status !== 404) return null;
  return errorSentence(error as ErrorLike);
}
