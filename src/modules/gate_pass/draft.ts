/**
 * The draft of a new gate pass: what has been typed so far, kept on the phone so that an interrupted pass (a call from the
 * store, a phone that went to sleep) is offered again when the form is opened.
 *
 *  - It is kept per person (`gate_pass.draft.<users.id>` in the key-value store) and goes with the person's other data when
 *    they sign out.
 *  - It is never kept on a shared phone: there it is not written, and anything found is not offered (the next person on a
 *    shared phone must not see what the last one typed). Clearing always works.
 *  - It holds what the person typed (the supplier, the items) and nothing the server sent.
 *  - It is cleared when the create succeeds (the outbox handler does it, so a pass queued offline clears its draft when it
 *    is finally sent) and when the person chooses to start again.
 *
 * `queuedId` is the outbox entry of a create that was sent from this draft and has not been answered yet. While that entry
 * is still waiting, the draft is not offered again (the pass is on its way; offering it would invite a second one). When the
 * server refuses the create for good, the handler writes the values back as the draft with the server's messages in
 * `serverFields`, so the next time the form opens the person sees what to fix.
 *
 * Reads and writes never throw: a failing disk means no draft, not a broken form.
 */
import { z } from 'zod';

import { isSharedDevice } from '@/lib/auth';
import { getOutbox } from '@/lib/outbox';
import { kv } from '@/lib/storage';

import { GATE_PASS_MODULE } from './keys';
import { DEFAULT_UNIT, EMPTY_FORM, REFERENCE_TYPES, hasContent, newItemKey, type PassFormValues, type StepNumber } from './schemas';

export const DRAFT_VERSION = 1;

/** The key-value name of one person's draft. */
export function draftName(userId: string | number): string {
  return `gate_pass.draft.${userId}`;
}

const draftItemSchema = z.object({
  key: z.string().catch(() => newItemKey()),
  serialNumber: z.string().catch(''),
  description: z.string().catch(''),
  quantity: z.number().catch(1),
  unit: z.string().catch(DEFAULT_UNIT),
  reason: z.string().catch(''),
  estimatedReturnDate: z.string().catch(''),
});

const draftValuesSchema = z.object({
  referenceType: z.enum(REFERENCE_TYPES).catch(EMPTY_FORM.referenceType),
  referenceValue: z.string().catch(''),
  supplierBusinessName: z.string().catch(''),
  supplierContact: z.string().catch(''),
  supplierContactPerson: z.string().catch(''),
  totalPackages: z.number().int().min(1).catch(1),
  items: z.array(draftItemSchema).catch([]),
});

const draftSchema = z.object({
  version: z.literal(DRAFT_VERSION),
  savedAt: z.number().catch(0),
  step: z.union([z.literal(1), z.literal(2), z.literal(3)]).catch(1),
  values: draftValuesSchema,
  queuedId: z.string().nullable().catch(null),
  serverFields: z.record(z.string(), z.array(z.string())).nullable().catch(null),
});

export interface Draft {
  version: typeof DRAFT_VERSION;
  /** Epoch milliseconds of the last change. */
  savedAt: number;
  /** The step the person was on. */
  step: StepNumber;
  values: PassFormValues;
  queuedId: string | null;
  /** The server's messages for a create it refused, by form field name. */
  serverFields: Record<string, string[]> | null;
}

/** The saved draft, or null: none saved, nothing in it, unreadable, or the phone is shared. */
export async function loadDraft(userId: string | number): Promise<Draft | null> {
  if (isSharedDevice()) return null;
  const raw = await kv.get<unknown>(draftName(userId));
  if (raw === null || raw === undefined) return null;
  const parsed = draftSchema.safeParse(raw);
  if (!parsed.success) return null;
  const draft = parsed.data as Draft;
  return hasContent(draft.values) ? draft : null;
}

export interface DraftInput {
  step: StepNumber;
  values: PassFormValues;
  queuedId?: string | null;
  serverFields?: Record<string, string[]> | null;
}

/** Saves the draft. A phone that is shared saves nothing; a form with nothing in it clears the draft instead. */
export async function saveDraft(userId: string | number, input: DraftInput, now: number = Date.now()): Promise<void> {
  if (isSharedDevice()) return;
  try {
    if (!hasContent(input.values)) {
      await kv.remove(draftName(userId));
      return;
    }
    const draft: Draft = {
      version: DRAFT_VERSION,
      savedAt: now,
      step: input.step,
      values: input.values,
      queuedId: input.queuedId ?? null,
      serverFields: input.serverFields ?? null,
    };
    await kv.set(draftName(userId), draft);
  } catch {
    // A phone that cannot write has no draft. The form itself works the same.
  }
}

/** Deletes the draft. */
export async function clearDraft(userId: string | number): Promise<void> {
  try {
    await kv.remove(draftName(userId));
  } catch {
    // Nothing to do: the next save replaces it.
  }
}

/** Deletes the draft only when it is the one a given create was sent from (a newer draft is left alone). */
export async function clearDraftOfEntry(userId: string | number, entryId: string): Promise<void> {
  const stored = await kv.get<unknown>(draftName(userId));
  const parsed = draftSchema.safeParse(stored);
  if (parsed.success && parsed.data.queuedId === entryId) await clearDraft(userId);
}

/** True while the create with this entry id is still waiting in the outbox (pending, or being sent). */
export async function isStillQueued(entryId: string): Promise<boolean> {
  const outbox = getOutbox();
  if (!outbox) return false;
  try {
    const entries = await outbox.list({ module: GATE_PASS_MODULE, kind: 'create', states: ['pending', 'sending'] });
    return entries.some((entry) => entry.id === entryId);
  } catch {
    return false;
  }
}
