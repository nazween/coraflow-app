/**
 * The autosave of a draft sheet: one outbox kind, `sheet.save` (`PATCH /attendance-sheets/{id}`).
 *
 *   1. A change is added to the sheet's draft (`queueSheetChanges`) and shows at once. One second after the last change the draft is
 *      handed to the outbox (`flushSheetEdits`); leaving the screen or sending the app to the background flushes at once.
 *   2. There is one waiting entry per sheet (two only in the case of point 3). A flush folds the entries of that sheet that were never
 *      tried into the new ones (the new body is theirs plus the new changes, the later change winning) and cancels them. An entry
 *      that is already out is left alone: the PATCH sets values, so the later entry simply goes after it, in order.
 *   3. The body is the PATCH body: the usual keys that changed and only the days that changed, each day whole (`buildPatchBody`).
 *      One exception, the server's own rule (`AttendanceSheetBuilder::save`): a day equal to the usual pattern the sheet had before
 *      the PATCH is treated as untouched and follows the new usual times. So a usual change never travels in one body with a day
 *      that equals the pattern the sheet has now (`partsForSave`): the usual change goes as its own entry and the days as a later
 *      entry that waits for it (`dependsOn`), and is refused with it.
 *   4. The server's answer wins: `onDone` puts the saved sheet into the cache. A 409 `not_draft` drops the changes and locks the
 *      screen read-only ("This sheet is no longer a draft"). A 422 keeps the refused changes on the phone with the server's words by
 *      field, so the day and the field are marked and the person can fix them; the next change sends them again with the fix. Any
 *      other refusal drops the changes and the screen shows the server's sentence.
 *
 * The handler knows no screen: it uses the query client of the last screen that wrote (`bindAttendanceClient`), which also holds the
 * server's sheet, so a day can be told equal to the usual pattern. No name is kept or logged here. The only times held are the
 * person's own edits: in the draft, in memory, and in the outbox entry, on disk, until the server has answered it. Nothing else is
 * written to disk.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';

import { getOutbox, type EnqueueInput, type OutboxEntry, type OutboxError, type OutboxHandler } from '@/lib/outbox';
import { invalidateForNotice } from '@/lib/query';
import { registerWipeHook } from '@/lib/storage';
import { toast } from '@/ui';

import { ATTENDANCE_MODULE, SHEET_SAVE_KIND, saveEntry, sheetIdOfPath } from './api';
import { sheetKey } from './keys';
import { parseSheet, parseWriteAnswer, type Sheet } from './schemas';
import { applyChanges, changesFromBody, isEmptyChanges, mergeChanges, partsForSave, type SheetChanges } from './sheets/diff';

export { SHEET_SAVE_KIND };

/** How long the draft waits after the last change before it goes to the outbox. */
export const AUTOSAVE_DELAY_MS = 1000;

export const NOT_SAVED_MESSAGE = "We couldn't save that on this phone. Try again.";
export const NOT_DRAFT_MESSAGE = 'This sheet is no longer a draft';
export const FIX_ENTRIES_MESSAGE = 'Some entries need fixing. They are marked on the sheet.';
export const STILL_SAVING_MESSAGE = 'Your changes are still being saved. Try again in a moment.';

/** A body that went to the outbox and has not been answered yet. `id` is a provisional one until the outbox gives the entry id. */
interface Queued {
  id: string;
  at: number;
  changes: SheetChanges;
}

/** What this phone holds for one sheet besides what the server has. */
export interface SheetDraft {
  /** Changes not in the outbox yet: the last second of typing, or a body the server refused and the person is fixing. */
  changes: SheetChanges;
  /** Bodies in the outbox that are not answered yet; the screen shows them on top of the server's sheet. */
  queued: readonly Queued[];
  /** What the server said was wrong, by the field name it uses ("days.2026-11-21.shift1_in", "usual.weekly_off_days"). */
  errors: Readonly<Record<string, string>>;
  /** The server said the sheet is no longer a draft. */
  locked: boolean;
}

const EMPTY_DRAFT: SheetDraft = Object.freeze({ changes: {}, queued: [], errors: {}, locked: false });

const drafts = new Map<number, SheetDraft>();
const listeners = new Set<() => void>();
const timers = new Map<number, ReturnType<typeof setTimeout>>();
const flushes = new Map<number, Promise<void>>();
let boundClient: QueryClient | null = null;
let provisional = 0;

function notify(): void {
  for (const listener of [...listeners]) listener();
}

function put(id: number, draft: SheetDraft): void {
  const idle = isEmptyChanges(draft.changes) && draft.queued.length === 0 && Object.keys(draft.errors).length === 0 && !draft.locked;
  if (idle) drafts.delete(id);
  else drafts.set(id, draft);
  notify();
}

export function getSheetDraft(id: number): SheetDraft {
  return drafts.get(id) ?? EMPTY_DRAFT;
}

export function subscribeDrafts(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The draft of one sheet, kept up to date while the component is mounted. */
export function useSheetDraft(id: number | null): SheetDraft {
  return useSyncExternalStore(
    subscribeDrafts,
    () => (id === null ? EMPTY_DRAFT : getSheetDraft(id)),
    () => EMPTY_DRAFT,
  );
}

/** Remembers the query client the handler should write into. Screens call it as they mount (`useBindAttendanceClient`). */
export function bindAttendanceClient(client: QueryClient): void {
  boundClient = client;
}

/** Binds the client of the app to this module for as long as the screen is mounted. */
export function useBindAttendanceClient(): QueryClient {
  const client = useQueryClient();
  useEffect(() => {
    bindAttendanceClient(client);
  }, [client]);
  return client;
}

/** Forgets everything this file holds. For the tests, and for sign-out. The bound client stays: it is the app's own. */
export function resetAttendanceOutboxState(): void {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
  flushes.clear();
  drafts.clear();
  provisional = 0;
  notify();
}

// What one person changed must not reach the next person on a shared phone.
registerWipeHook('attendance.outbox', () => resetAttendanceOutboxState());

function clearTimer(id: number): void {
  const timer = timers.get(id);
  if (timer !== undefined) clearTimeout(timer);
  timers.delete(id);
}

/** The errors left after the fields a change touches are cleared: the person has changed what the server refused. */
function withoutErrorsFor(errors: Readonly<Record<string, string>>, changes: SheetChanges): Record<string, string> {
  const next: Record<string, string> = {};
  const dates = Object.keys(changes.days ?? {});
  const usual = Object.keys(changes.usual ?? {});
  for (const [field, message] of Object.entries(errors)) {
    if (dates.some((date) => field === `days.${date}` || field.startsWith(`days.${date}.`))) continue;
    if (usual.some((key) => field === `usual.${key}`)) continue;
    next[field] = message;
  }
  return next;
}

/**
 * Adds changes to a sheet's draft. They show at once; one second after the last call they go to the outbox. The fields the changes
 * touch lose the server's earlier complaint.
 */
export function queueSheetChanges(id: number, changes: SheetChanges): void {
  if (isEmptyChanges(changes)) return;
  const draft = getSheetDraft(id);
  put(id, { ...draft, changes: mergeChanges(draft.changes, changes), errors: withoutErrorsFor(draft.errors, changes) });
  clearTimer(id);
  timers.set(
    id,
    setTimeout(() => {
      timers.delete(id);
      void flushSheetEdits(id);
    }, AUTOSAVE_DELAY_MS),
  );
}

/** The sheet has edits that are not saved on the server yet: typed, waiting in the outbox, or refused and being fixed. */
export function hasUnsavedEdits(id: number): boolean {
  const draft = getSheetDraft(id);
  return !isEmptyChanges(draft.changes) || draft.queued.length > 0;
}

export function hasDraftErrors(id: number): boolean {
  return Object.keys(getSheetDraft(id).errors).length > 0;
}

function removeQueued(id: number, entryId: string): void {
  const draft = drafts.get(id);
  if (!draft || !draft.queued.some((item) => item.id === entryId)) return;
  put(id, { ...draft, queued: draft.queued.filter((item) => item.id !== entryId) });
}

/**
 * The sheet as the server has it just before the bodies that go now: the sheet the last screen read (or the server last answered,
 * both kept by its query client) with every body of this sheet that is not being folded in laid under it, since those go first.
 * Null when no screen holds the sheet.
 */
function sheetBefore(id: number, ahead: readonly SheetChanges[]): Pick<Sheet, 'usual'> | null {
  const cached = boundClient?.getQueryData<{ data?: unknown }>(sheetKey(id));
  let sheet = cached ? parseSheet(cached.data) : null;
  if (!sheet) return null;
  for (const changes of ahead) sheet = applyChanges(sheet, changes);
  return sheet;
}

async function runFlush(id: number): Promise<void> {
  clearTimer(id);
  const draft = getSheetDraft(id);
  if (isEmptyChanges(draft.changes) || Object.keys(draft.errors).length > 0) return;
  const outbox = getOutbox();
  if (!outbox) {
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return;
  }

  let waiting: OutboxEntry[] = [];
  let listed = true;
  try {
    waiting = await outbox.list({ module: ATTENDANCE_MODULE, kind: SHEET_SAVE_KIND, states: ['pending', 'sending'] });
  } catch {
    listed = false;
  }
  // The entries of this sheet that were never tried are folded into the new bodies and cancelled; any other of its entries that
  // still waits goes first, so the new bodies are judged against the sheet as it leaves it.
  const ofSheet = listed ? waiting.filter((entry) => sheetIdOfPath(entry.path) === id) : [];
  const folded = ofSheet.filter((entry) => entry.state === 'pending' && entry.attempts === 0);
  const foldedIds = new Set(folded.map((entry) => entry.id));

  // Take the draft's changes now: anything typed from here on goes into a fresh draft. They stay on screen as queued bodies.
  const taken = getSheetDraft(id);
  const merged = mergeChanges(...folded.map((entry) => changesFromBody(entry.body)), taken.changes);
  const ahead = listed
    ? ofSheet.filter((entry) => !foldedIds.has(entry.id)).map((entry) => changesFromBody(entry.body))
    : taken.queued.map((item) => item.changes);
  const parts = partsForSave(sheetBefore(id, ahead), merged);
  const inputs = parts.map((part) => saveEntry(id, part)).filter((input): input is EnqueueInput => input !== null);
  if (inputs.length === 0) return;
  const at = Date.now();
  const marks = inputs.map(() => `draft-${(provisional += 1)}`);
  put(id, { ...taken, changes: {}, queued: [...taken.queued, ...parts.map((part, index) => ({ id: marks[index], at: at + index, changes: part }))] });

  const ids: string[] = [];
  try {
    for (const [index, input] of inputs.entries()) {
      // A second body waits for the first: when that one is refused, this one is never sent and is refused with it.
      ids.push(await outbox.enqueue(index === 0 ? input : { ...input, dependsOn: ids[index - 1] }));
    }
  } catch {
    // Not saved: the changes go back into the draft, in front of what was typed meanwhile. What did get in is taken out again.
    for (const saved of ids) {
      try {
        await outbox.cancel(saved);
      } catch {
        // Left as it is: it sets the same values.
      }
    }
    const now = getSheetDraft(id);
    put(id, { ...now, changes: mergeChanges(merged, now.changes), queued: now.queued.filter((item) => !marks.includes(item.id)) });
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return;
  }
  const now = getSheetDraft(id);
  put(id, { ...now, queued: now.queued.map((item) => (marks.includes(item.id) ? { ...item, id: ids[marks.indexOf(item.id)] } : item)) });

  // The entries folded into these are cancelled, and with them any that waited for one of them. One that is already out cannot
  // be: it goes first and the new body repeats its values.
  const gone: string[] = [];
  for (const old of folded) {
    if (gone.includes(old.id)) continue;
    try {
      if (await outbox.cancel(old.id)) gone.push(old.id);
    } catch {
      // Left as it is: both entries set the same values.
    }
  }
  for (let grew = true; grew; ) {
    grew = false;
    for (const old of folded) {
      if (old.dependsOn !== null && gone.includes(old.dependsOn) && !gone.includes(old.id)) {
        gone.push(old.id);
        grew = true;
      }
    }
  }
  for (const entryId of gone) removeQueued(id, entryId);
}

/** Sends the sheet's draft to the outbox now. Calls for one sheet run one after the other. */
export function flushSheetEdits(id: number): Promise<void> {
  const run = (flushes.get(id) ?? Promise.resolve()).then(() => runFlush(id)).catch(() => undefined);
  flushes.set(id, run);
  return run.then(() => {
    if (flushes.get(id) === run) flushes.delete(id);
  });
}

export type SettleResult = 'saved' | 'unsaved' | 'errors';

/**
 * Gets every edit of the sheet to the server before something that depends on the saved sheet (submit): flushes the draft, lets the
 * outbox send, then says whether anything is left. `errors` means the server refused some entry and the person has to fix it.
 */
export async function settleSheetEdits(id: number): Promise<SettleResult> {
  if (hasDraftErrors(id)) return 'errors';
  await flushSheetEdits(id);
  try {
    await getOutbox()?.flush();
  } catch {
    // The outbox retries by itself; whether anything is left is checked below.
  }
  if (hasDraftErrors(id)) return 'errors';
  if (hasUnsavedEdits(id)) return 'unsaved';
  // Entries of an earlier run of the app are in the outbox too, though this run never queued them.
  try {
    const left = await getOutbox()?.list({ module: ATTENDANCE_MODULE, kind: SHEET_SAVE_KIND, states: ['pending', 'sending'] });
    if (left?.some((entry) => sheetIdOfPath(entry.path) === id)) return 'unsaved';
  } catch {
    // Unreadable: nothing is known to be waiting.
  }
  return 'saved';
}

/** Lets go of the "no longer a draft" lock (the screen was left, or the sheet is a draft again). */
export function clearSheetLock(id: number): void {
  const draft = drafts.get(id);
  if (!draft?.locked) return;
  put(id, { ...draft, locked: false });
}

function refresh(client: QueryClient, id: number): void {
  void invalidateForNotice(client, [sheetKey(id)]);
}

/** The first sentence of each field of a 422, by the server's field name. */
function fieldSentences(fields: Record<string, string[]> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [field, messages] of Object.entries(fields ?? {})) {
    const first = Array.isArray(messages) ? messages.find((line) => typeof line === 'string' && line.trim() !== '') : undefined;
    if (first) out[field] = first.trim();
  }
  return out;
}

export const sheetSaveHandler: OutboxHandler = {
  onDone(entry, data) {
    const id = sheetIdOfPath(entry.path);
    if (id === null) return;
    removeQueued(id, entry.id);
    const client = boundClient;
    if (!client) return;
    const { sheet } = parseWriteAnswer(data);
    // The server's sheet wins; what is still queued or typed shows on top of it.
    if (sheet) client.setQueryData(sheetKey(id), { data: sheet, meta: {} });
    else refresh(client, id);
  },
  onRejected(entry, error: OutboxError) {
    const id = sheetIdOfPath(entry.path);
    if (id === null) return;
    const draft = getSheetDraft(id);
    const queued = draft.queued.filter((item) => item.id !== entry.id);

    if (error.status === 409 && error.reason === 'not_draft') {
      // Nobody may change it any more: what was typed is dropped and the screen shows the sheet as the server has it.
      put(id, { changes: {}, queued: [], errors: {}, locked: true });
      clearTimer(id);
      if (boundClient) refresh(boundClient, id);
      return;
    }

    if (error.code === 'dependency_failed') {
      // This body waited for another of the sheet (the days after a usual change) and was never judged: it goes the way of that
      // one. When that one was refused for what is in it and is being fixed, this one waits with it. Otherwise it is dropped with
      // it, and the sentence already shown for that one says why.
      if (Object.keys(draft.errors).length > 0) {
        put(id, { ...draft, queued, changes: mergeChanges(changesFromBody(entry.body), draft.changes) });
      } else {
        put(id, { ...draft, queued, changes: {} });
      }
      return;
    }

    const sentences = error.status === 422 ? fieldSentences(error.fields) : {};
    if (Object.keys(sentences).length > 0) {
      // Refused for what is in it: keep it, marked, so it can be fixed and sent again with the next change.
      put(id, {
        ...draft,
        queued,
        changes: mergeChanges(changesFromBody(entry.body), draft.changes),
        errors: { ...draft.errors, ...sentences },
      });
      toast({ message: FIX_ENTRIES_MESSAGE, tone: 'danger' });
      return;
    }

    put(id, { ...draft, queued, changes: {}, errors: {} });
    toast({ message: error.message && error.message.trim() !== '' ? error.message : NOT_SAVED_MESSAGE, tone: 'danger' });
    if (boundClient) refresh(boundClient, id);
  },
};

/** The manifest's `outbox` map. */
export const attendanceOutbox: Record<string, OutboxHandler> = {
  [SHEET_SAVE_KIND]: sheetSaveHandler,
};

/** The saved-on-the-server state of one sheet's edits, for the line under the sheet's header. */
export type SaveState = 'saved' | 'saving' | 'waiting' | 'errors';

/** What the screen says about the edits: typed (saving), in the outbox (sending, or waiting for a connection), refused, or saved. */
export function saveStateOf(draft: SheetDraft, online: boolean): SaveState {
  if (Object.keys(draft.errors).length > 0) return 'errors';
  if (!isEmptyChanges(draft.changes)) return 'saving';
  if (draft.queued.length > 0) return online ? 'saving' : 'waiting';
  return 'saved';
}
