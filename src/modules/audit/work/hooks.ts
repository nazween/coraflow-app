/**
 * How the screens of this task write (task C-APP-AUD-03): online only, with the key a second try needs, and with everything the write
 * makes stale asked again afterwards.
 *
 * Every write here is sent straight from the screen and never through the outbox (wave-C.md section 5: only the runner's answers, photos
 * and Complete may happen offline). The forms and the status, comment and resolve writes use the workflow kit's `useSubmit`, which shows a
 * failure once (a 422's fields under the inputs, anything else one toast with the server's sentence: a 403 says "You don't have access").
 */
import { useCallback, useMemo, useRef } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';

import { isApiError, newIdempotencyKey } from '@/lib/api';
import { useCaps } from '@/lib/modules';
import { requireOnline } from '@/lib/net';
import { invalidateForNotice } from '@/lib/query';
import { confirm, toast, type ConfirmOptions } from '@/ui';

import { isForbiddenError } from '../core/hooks';
import { auditKeys, auditNoticeKeys } from '../keys';

import { deleteAction, deleteInvestigation, deleteIssue } from './api';
import type { WorkKind } from './format';

/** What a 403 says on a write (the kit's own state for a read says "You don't have access"). */
export const NO_ACCESS_MESSAGE = "You don't have access to do that.";

const DELETES = {
  action: {
    run: deleteAction,
    key: (id: number) => auditKeys.action(id),
    title: 'Delete this action?',
    message: 'Its comments, photos and linked task are deleted with it. This cannot be undone.',
    done: 'Action deleted',
    failed: "We couldn't delete that action. Try again.",
  },
  issue: {
    run: deleteIssue,
    key: (id: number) => auditKeys.issue(id),
    title: 'Delete this issue?',
    message: 'Its comments and photos are deleted with it. This cannot be undone.',
    done: 'Issue deleted',
    failed: "We couldn't delete that issue. Try again.",
  },
  investigation: {
    run: deleteInvestigation,
    key: (id: number) => auditKeys.investigation(id),
    title: 'Delete this investigation?',
    message: 'Its evidence is deleted with it. This cannot be undone.',
    done: 'Investigation deleted',
    failed: "We couldn't delete that investigation. Try again.",
  },
} as const;

/**
 * Asks again for what a write changed, the way a change notice would: the record itself (with what is kept under its key, such as an
 * action's history), the list it is in and whatever else the core's `auditNoticeKeys` ties to that entity. Only the queries on screen
 * are read again at once; the others are marked stale. `id` is null when the write did not say which record it touched.
 */
export function refreshAfter(client: QueryClient, kind: WorkKind, id: number | null, action: 'updated' | 'deleted'): Promise<void> {
  return invalidateForNotice(client, auditNoticeKeys({ module: 'audit', entity: kind, id, action, version: 0 }));
}

/** The keys one screen keeps for the writes whose answer may be lost. */
export interface KeptKeys {
  /**
   * The Idempotency-Key of one payload. A payload that is sent again before its write succeeded gets the key of the try before, so the
   * server answers with that answer instead of doing the write twice; a payload never sent, or sent again after its write succeeded,
   * gets a new one.
   */
  keyFor: (payload: unknown) => string;
  /** Forgets the key of one payload (or of every payload when none is given). Call it with the payload once its write succeeded. */
  forget: (payload?: unknown) => void;
  /**
   * Runs one write under the kept key of its payload. When the server refuses it with an answer it stores under the key (a final
   * refusal: 400, 403, 404, 409 conflict or stale, 422), the key is forgotten, so the same payload sent later is a new request and not a
   * replay of that refusal. A lost answer, a 5xx, a 429 or a 409 `idempotency_in_progress` keeps the key for the next try.
   */
  keyed: <R>(payload: unknown, write: (key: string) => Promise<R>) => Promise<R>;
}

/** The refusals the server keeps under an Idempotency-Key and replays for the same key (plan section 5.5). */
function isStoredRefusal(error: unknown): boolean {
  if (!isApiError(error)) return false;
  if (error.status === 409) return error.code !== 'idempotency_in_progress';
  return error.status === 400 || error.status === 403 || error.status === 404 || error.status === 422;
}

/**
 * The Idempotency-Key of a write a person may send more than once. The client makes a new key for every call, which is right for
 * everything except a Save that is pressed again after its answer was lost: the server may have stored the first one, and it answers the
 * same key with the same request by replaying that first answer (plan section 5.5). So the screen keeps a key for each payload it sent:
 *
 *  - the same payload, sent again because the try before failed, goes out under the key of that try, and the server replays its answer;
 *  - once a write succeeded its key is forgotten (`forget(payload)`), so the same words typed again are a new comment and not a replay
 *    of the old one;
 *  - another payload always has another key (the server refuses the same key for another request with 422 `idempotency_key_reused`).
 *
 *  - a final refusal (one the server stores under the key) forgets the key too, through `keyed`: a retry under it would only replay the
 *    refusal, also after the record or the permission changed.
 *
 * A key whose write was neither done nor refused (its answer was lost) lives as long as the screen.
 */
export function useKeptKey(): KeptKeys {
  const kept = useRef(new Map<string, string>());
  const keyFor = useCallback((payload: unknown) => {
    const fingerprint = JSON.stringify(payload) ?? '';
    const buckets = kept.current;
    let key = buckets.get(fingerprint);
    if (key === undefined) {
      key = newIdempotencyKey();
      buckets.set(fingerprint, key);
    }
    return key;
  }, []);
  const forget = useCallback((payload?: unknown) => {
    if (payload === undefined) kept.current.clear();
    else kept.current.delete(JSON.stringify(payload) ?? '');
  }, []);
  const keyed = useCallback(
    async <R,>(payload: unknown, write: (key: string) => Promise<R>): Promise<R> => {
      try {
        return await write(keyFor(payload));
      } catch (error) {
        if (isStoredRefusal(error)) forget(payload);
        throw error;
      }
    },
    [keyFor, forget],
  );
  return useMemo(() => ({ keyFor, forget, keyed }), [keyFor, forget, keyed]);
}

/**
 * What `useOnlineWrite` answers when the phone is offline. A symbol, so it can never be confused with what a write answers: several of
 * these writes answer nothing (`undefined`) when they succeed.
 */
export const OFFLINE: unique symbol = Symbol('offline');

/**
 * Runs a write only while the phone is online: offline it says "Needs a connection" once and sends nothing, and answers `OFFLINE`.
 * Every write of this task goes through it, also where a button is already switched off offline (the button can be pressed in the
 * moment the connection drops).
 */
export function useOnlineWrite(): <R>(write: () => Promise<R>) => Promise<R | typeof OFFLINE> {
  return useCallback(async <R>(write: () => Promise<R>): Promise<R | typeof OFFLINE> => {
    let allowed = false;
    requireOnline(
      () => {
        allowed = true;
      },
      { toast },
    );
    return allowed ? write() : OFFLINE;
  }, []);
}

export type DeleteWorkRecord = (id: number, opener?: ConfirmOptions['opener']) => Promise<boolean>;

/** What a person may do with the screens of this task, read once per render from the app's capabilities. */
export interface WorkAccess {
  /** May open CoraAudit at all (the portal's rule). */
  access: boolean;
  actions: boolean;
  issues: boolean;
  investigations: boolean;
  /** May read the activity log (`get_activity_log` asks for it). */
  activityLog: boolean;
  /**
   * May delete. The server asks only the write permission of the record, but the website shows its Delete buttons to a portal Admin
   * alone (`AUDIT_CAN_DELETE`), and `audit.all` is the key an Admin holds.
   */
  canDelete: boolean;
}

export function useWorkAccess(): WorkAccess {
  const caps = useCaps();
  return {
    access: caps.can('audit.access'),
    actions: caps.can('audit.actions'),
    issues: caps.can('audit.issues'),
    investigations: caps.can('audit.investigations'),
    activityLog: caps.can('audit.activity_log'),
    canDelete: caps.can('audit.all'),
  };
}

/**
 * Deletes an action, an issue or an investigation: the caller decides whether to offer it (`canDelete` of the screens: the write
 * permission and `audit.all`, as the website offers Delete to its Admins only), it is online only and behind a destructive confirm().
 * `opener` is the Delete button that asked, so a screen reader's focus goes back to it when the question closes.
 *
 * When it is done the record's own cached copy is dropped (a link that opens it later then says it is gone) and the lists are asked
 * again. Answers true when the record was deleted.
 */
export function useWorkDelete(kind: WorkKind): DeleteWorkRecord {
  const client = useQueryClient();
  return useCallback(
    async (id: number, opener?: ConfirmOptions['opener']) => {
      const spec = DELETES[kind];
      // Online only: offline it says "Needs a connection" and asks nothing.
      let allowed = false;
      requireOnline(
        () => {
          allowed = true;
        },
        { toast },
      );
      if (!allowed) return false;
      const yes = await confirm({ title: spec.title, message: spec.message, confirmLabel: 'Delete', destructive: true, opener });
      if (!yes) return false;
      try {
        await spec.run(id);
      } catch (error) {
        toast({ message: isForbiddenError(error) ? NO_ACCESS_MESSAGE : spec.failed, tone: 'danger' });
        return false;
      }
      client.removeQueries({ queryKey: spec.key(id) });
      void refreshAfter(client, kind, id, 'deleted');
      toast({ message: spec.done, tone: 'success' });
      return true;
    },
    [kind, client],
  );
}
