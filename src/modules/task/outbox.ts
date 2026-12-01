/**
 * The six writes of the module (create, update, status, delete, comment_add, comment_remove): the optimistic change, the outbox
 * entry and its two answers.
 *
 *   1. The write is saved in the outbox, which sends it with its own id as the Idempotency-Key, so a lost answer never makes a
 *      second task or comment. A write made without a connection waits on the phone.
 *   2. `status`, `update`, `delete` and `comment_remove` change the cached tasks at once (the new status shows, the deleted task
 *      leaves the lists, the comment leaves the thread). The cache as it was is kept by entry id. When the server refuses the write
 *      for good (a 403, a 404, a 409 `stale`) the cache is put back, the lists are asked again and a toast says the server's
 *      sentence. A status change waits 5 seconds first so that Undo can cancel it (`useUndoableAction`).
 *   3. `create` and `comment_add` change nothing in the cache before the server answers. The lists show a create as a "Sending" row
 *      and the thread shows a comment as a "Sending" bubble (both come from the outbox itself), and when the server refuses it the
 *      row says "Not sent" and keeps the text; this file records what the server said (rejections.ts).
 *   4. Whatever the answer, the module's queries are marked stale so every screen ends up with what the server holds.
 *
 * The handlers (declared in the manifest) know no screen: they use the query client of the last screen that wrote
 * (`bindTaskClient`). After a restart that has not mounted one yet, a refusal changes nothing on screen and the next read of a list
 * corrects it.
 *
 * Nothing here keeps or logs a title, a note or a comment: only ids, counts and the server's own sentences.
 */
import { useEffect } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';

import { useUndoableAction, type UndoableAction } from '@/features/workflow';
import { getOutbox, type EnqueueInput, type OutboxEntry, type OutboxError, type OutboxHandler } from '@/lib/outbox';
import { invalidateForNotice } from '@/lib/query';
import { registerWipeHook } from '@/lib/storage';
import { toast } from '@/ui';

import {
  COMMENT_ADD_KIND,
  COMMENT_REMOVE_KIND,
  CREATE_KIND,
  DELETE_KIND,
  STATUS_KIND,
  UPDATE_KIND,
  commentAddEntry,
  commentRemoveEntry,
  createEntry,
  deleteEntry,
  detailOf,
  rowOf,
  statusEntry,
  updateEntry,
} from './api';
import { adjustCounts, appendComment, capture, patchTask, prependCreated, putTask, removeComment, removeTask, restore, type Captured } from './cache';
import { samePerson } from './format';
import { afterWriteKeys, taskCommentsKey, taskDetailKey } from './keys';
import { forgetRejection, recordRejection, rejectionFromError, type Rejection } from './rejections';
import { parseComment } from './schemas';
import { isClosed, statusMessage } from './status';
import type { Task, TaskComment, TaskFields, TaskStatus, UpdateBody } from './types';

export { COMMENT_ADD_KIND, COMMENT_REMOVE_KIND, CREATE_KIND, DELETE_KIND, STATUS_KIND, UPDATE_KIND };

export const NOT_SAVED_MESSAGE = "We couldn't save that on this phone. Try again.";

let boundClient: QueryClient | null = null;

/** Remembers the query client the handlers should write into. Screens call it as they mount (`useBindTaskClient`). */
export function bindTaskClient(client: QueryClient): void {
  boundClient = client;
}

/** Binds the client of the app to this module for as long as the screen is mounted. */
export function useBindTaskClient(): QueryClient {
  const client = useQueryClient();
  useEffect(() => {
    bindTaskClient(client);
  }, [client]);
  return client;
}

/** What each pending write that changed the cache changed, by entry id: where a refusal puts it back. */
const snapshots = new Map<string, Captured>();

/** Forgets everything the handlers hold. For the tests, and for sign-out. */
export function resetOutboxState(): void {
  snapshots.clear();
  boundClient = null;
}

// What one person changed must not reach the next person on a shared phone. The bound client stays: it is the app's own.
registerWipeHook('task.outbox', () => {
  snapshots.clear();
});

function refresh(client: QueryClient): void {
  void invalidateForNotice(client, afterWriteKeys());
}

function putBack(entry: OutboxEntry): void {
  const client = boundClient;
  const snapshot = snapshots.get(entry.id);
  snapshots.delete(entry.id);
  if (!client) return;
  if (snapshot) restore(client, snapshot);
  refresh(client);
}

/** The task id in an entry's path (`/tasks/12`, `/tasks/12/status`, `/tasks/12/comments/3`), or null. */
export function taskIdOfPath(path: string): number | null {
  const match = /^\/tasks\/(\d+)(?:\/|$)/.exec(path);
  return match ? Number(match[1]) : null;
}

function say(rejection: Rejection): void {
  toast({ message: rejection.message, tone: 'danger' });
}

// ---------------------------------------------------------------------------------------------------------
// The handlers
// ---------------------------------------------------------------------------------------------------------

export const createHandler: OutboxHandler = {
  onDone(_entry, data) {
    const client = boundClient;
    if (!client) return;
    const task = detailOf(data);
    if (task) {
      putTask(client, task);
      // The new task shows in "By me" at once, in place of its "Sending" row; the list asked again puts it where it sorts.
      prependCreated(client, task);
    }
    refresh(client);
  },
  onRejected(entry: OutboxEntry, error: OutboxError) {
    const rejection = rejectionFromError(error);
    recordRejection(entry.id, rejection);
    say(rejection);
  },
};

export const updateHandler: OutboxHandler = {
  onDone(entry, data) {
    snapshots.delete(entry.id);
    const client = boundClient;
    if (!client) return;
    const task = detailOf(data);
    if (task) putTask(client, task);
    refresh(client);
  },
  onRejected(entry, error) {
    putBack(entry);
    say(rejectionFromError(error));
  },
};

export const statusHandler: OutboxHandler = {
  onDone(entry, data) {
    snapshots.delete(entry.id);
    const client = boundClient;
    if (!client) return;
    const task = rowOf(data);
    if (task) putTask(client, task);
    refresh(client);
  },
  onRejected(entry, error) {
    putBack(entry);
    say(rejectionFromError(error));
  },
};

export const deleteHandler: OutboxHandler = {
  onDone(entry) {
    snapshots.delete(entry.id);
    const client = boundClient;
    if (!client) return;
    // The deleted task's detail and its thread leave the cache (and so the disk), so a notification that opens it later shows it
    // is gone and no comment of it stays on the phone.
    const id = taskIdOfPath(entry.path);
    if (id !== null) {
      client.removeQueries({ queryKey: taskDetailKey(id), exact: true });
      client.removeQueries({ queryKey: taskCommentsKey(id), exact: true });
    }
    refresh(client);
  },
  onRejected(entry, error) {
    putBack(entry);
    say(rejectionFromError(error));
  },
};

export const commentAddHandler: OutboxHandler = {
  onDone(entry, data) {
    const client = boundClient;
    if (!client) return;
    const taskId = taskIdOfPath(entry.path);
    const comment = parseComment(data);
    // The comment goes into the thread before the entry stops being shown as "Sending", so the bubble never blinks out.
    if (taskId !== null && comment) appendComment(client, taskId, comment);
    refresh(client);
  },
  onRejected(entry, error) {
    const rejection = rejectionFromError(error);
    recordRejection(entry.id, rejection);
    say(rejection);
  },
};

export const commentRemoveHandler: OutboxHandler = {
  onDone(entry) {
    snapshots.delete(entry.id);
    if (boundClient) refresh(boundClient);
  },
  onRejected(entry, error) {
    putBack(entry);
    say(rejectionFromError(error));
  },
};

/** The manifest's `outbox` map. */
export const taskOutbox: Record<string, OutboxHandler> = {
  [CREATE_KIND]: createHandler,
  [UPDATE_KIND]: updateHandler,
  [STATUS_KIND]: statusHandler,
  [DELETE_KIND]: deleteHandler,
  [COMMENT_ADD_KIND]: commentAddHandler,
  [COMMENT_REMOVE_KIND]: commentRemoveHandler,
};

// ---------------------------------------------------------------------------------------------------------
// What the screens call
// ---------------------------------------------------------------------------------------------------------

async function enqueueOrToast(make: () => EnqueueInput): Promise<string | null> {
  const outbox = getOutbox();
  if (!outbox) {
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return null;
  }
  try {
    return await outbox.enqueue(make());
  } catch {
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return null;
  }
}

/** Saves a new task on the phone for sending. Answers the entry id, or null when it could not be saved (a toast says so). */
export async function sendCreate(client: QueryClient, values: TaskFields): Promise<string | null> {
  bindTaskClient(client);
  return enqueueOrToast(() => createEntry(values));
}

/**
 * Edits a task: the cached copy shows the change now and the PATCH goes to the outbox with the fields that changed. Answers false
 * when nothing could be saved (the cache is then as it was).
 */
export async function sendUpdate(client: QueryClient, task: Task, changes: UpdateBody): Promise<boolean> {
  bindTaskClient(client);
  const snapshot = capture(client, task.id);
  // What the lists and the detail show straight away. The person's name for a new assignee comes with the server's answer.
  const shown: Record<string, unknown> = {};
  if (changes.title !== undefined) shown.title = changes.title;
  if (changes.priority !== undefined) shown.priority = changes.priority;
  if (changes.start_date !== undefined) shown.start_date = changes.start_date;
  if (changes.due_date !== undefined) shown.due_date = changes.due_date;
  if (changes.notes !== undefined) shown.notes = changes.notes === '' ? null : changes.notes;
  patchTask(client, task.id, shown);
  const id = await enqueueOrToast(() => updateEntry(task.id, changes));
  if (id === null) {
    restore(client, snapshot);
    return false;
  }
  snapshots.set(id, snapshot);
  return true;
}

/** Deletes a task: it leaves the lists now and the DELETE goes to the outbox. */
export async function sendDelete(client: QueryClient, task: Task, meStaffId: string | null | undefined): Promise<boolean> {
  bindTaskClient(client);
  const snapshot = capture(client, task.id);
  removeTask(client, task.id);
  // The open counts go down with the task, as they would after the server's answer.
  adjustForClosing(client, task, 'Canceled', meStaffId);
  const id = await enqueueOrToast(() => deleteEntry(task.id));
  if (id === null) {
    restore(client, snapshot);
    return false;
  }
  snapshots.set(id, snapshot);
  return true;
}

/** The two open counts follow a task that closes or opens again: "To me" if I am the assignee, "By me" if I am the assigner. */
function adjustForClosing(client: QueryClient, task: Task, next: TaskStatus, meStaffId: string | null | undefined): void {
  const was = isClosed(task.status) ? 0 : 1;
  const will = isClosed(next) ? 0 : 1;
  const delta = will - was;
  if (delta === 0) return;
  // The assigner is who may edit the task (the server's `can.edit`); the assignee is told by the staff ID.
  adjustCounts(client, { to_me: samePerson(meStaffId, task.assigned_to.staff_id) ? delta : 0, by_me: task.can.edit ? delta : 0 });
}

/**
 * Changes a task's status: the chip, the lists and the counts show it now, and the PATCH waits 5 seconds in the outbox with a
 * toast "Marked as completed · Undo". Undo cancels the entry (the server never hears of it) and puts everything back. Answers the
 * entry id, or null when nothing could be saved.
 */
export async function sendStatus(
  client: QueryClient,
  undoable: UndoableAction,
  task: Task,
  status: TaskStatus,
  meStaffId: string | null | undefined,
): Promise<string | null> {
  bindTaskClient(client);
  if (status === task.status) return null;
  const snapshot = capture(client, task.id);
  // An undone entry reaches neither onDone nor onRejected, so the Undo itself forgets the snapshot.
  let entryId: string | null = null;
  const id = await undoable.run({
    enqueue: statusEntry(task.id, status),
    optimistic: () => {
      // A task that closes is no longer late: the "Overdue" mark goes with the new status, and Undo brings it back.
      patchTask(client, task.id, isClosed(status) ? { status, overdue: false } : { status });
      adjustForClosing(client, task, status, meStaffId);
    },
    rollback: () => {
      restore(client, snapshot);
      if (entryId !== null) snapshots.delete(entryId);
    },
    message: statusMessage(status),
  });
  if (id !== null) {
    entryId = id;
    snapshots.set(id, snapshot);
  }
  return id;
}

/** Hands a screen what it needs to change a status: the client, the undoable action, and the call. */
export function useStatusChange(meStaffId: string | null | undefined): (task: Task, status: TaskStatus) => Promise<string | null> {
  const client = useBindTaskClient();
  const undoable = useUndoableAction();
  return (task, status) => sendStatus(client, undoable, task, status, meStaffId);
}

/** Saves a comment on the phone for sending: the thread shows it as "Sending" at once. Answers the entry id, or null. */
export async function sendComment(client: QueryClient, taskId: number, body: string): Promise<string | null> {
  bindTaskClient(client);
  return enqueueOrToast(() => commentAddEntry(taskId, body));
}

/** Sends a refused comment again: the old entry goes and a new one with the same words takes its place. */
export async function resendComment(client: QueryClient, entry: OutboxEntry): Promise<string | null> {
  const taskId = taskIdOfPath(entry.path);
  const body = (entry.body as { body?: unknown } | null)?.body;
  if (taskId === null || typeof body !== 'string') return null;
  const id = await sendComment(client, taskId, body);
  if (id !== null) await dismissEntry(entry.id);
  return id;
}

/** Deletes one of my comments: it leaves the thread now and the DELETE goes to the outbox. */
export async function sendCommentRemove(client: QueryClient, taskId: number, comment: TaskComment): Promise<boolean> {
  bindTaskClient(client);
  const snapshot = capture(client, taskId);
  removeComment(client, taskId, comment.id);
  const id = await enqueueOrToast(() => commentRemoveEntry(taskId, comment.id));
  if (id === null) {
    restore(client, snapshot);
    return false;
  }
  snapshots.set(id, snapshot);
  return true;
}

/** Forgets a refused entry (a "Not sent" row's Dismiss, or after its values were sent again). */
export async function dismissEntry(entryId: string): Promise<void> {
  forgetRejection(entryId);
  try {
    await getOutbox()?.dismiss(entryId);
  } catch {
    // The row stays; nothing was lost.
  }
}
