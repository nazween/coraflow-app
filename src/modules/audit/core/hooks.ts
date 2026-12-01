/**
 * Small hooks of the audit core screens: navigation and the delete flow.
 */
import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';

import { requireOnline } from '@/lib/net';
import { invalidateForNotice } from '@/lib/query';
import { confirm, toast, type ConfirmOptions } from '@/ui';

import { auditKeys, auditNoticeKeys } from '../keys';
import { bindAuditClient } from '../outbox';
import { deleteInspection } from './data';

/** Back to where the screen was opened from; with nothing under it (a link or a push) to `fallback`. */
export function useGoBack(fallback: string) {
  const router = useRouter();
  return useCallback(() => {
    let canGoBack = false;
    try {
      canGoBack = router.canGoBack();
    } catch {
      canGoBack = false;
    }
    if (canGoBack) router.back();
    else router.replace(fallback as never);
  }, [router, fallback]);
}

/** Opens a route (a string path of this module or any other). */
export function useOpen() {
  const router = useRouter();
  return useCallback((href: string) => router.push(href as never), [router]);
}

/** The server said 403, or the error is shaped like it. */
export function isForbiddenError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as { status?: unknown; code?: unknown };
  return status === 403 || code === 'forbidden';
}

export const DELETE_TITLE = 'Delete this inspection?';
export const DELETE_MESSAGE = 'Its answers, photos, signatures and linked actions are deleted with it. This cannot be undone.';
export const DELETED_MESSAGE = 'Inspection deleted';
export const DELETE_FAILED_MESSAGE = "We couldn't delete that inspection. Try again.";
export const NO_ACCESS_MESSAGE = "You don't have access to do that.";

/**
 * Deletes an inspection. `opener` is the Delete button that asked for it (the row hands it over), so a screen reader's focus goes back
 * to that button when the question closes.
 */
export type DeleteInspection = (inspectionId: number, opener?: ConfirmOptions['opener']) => Promise<boolean>;

/**
 * Deletes an inspection: only for a person with `audit.all` (the caller decides whether to offer it), online only, and behind a
 * destructive confirm(). Offline it says "Needs a connection" and asks nothing. When it is done the lists, the dashboard and Home's
 * summary are asked again and the inspection's own cached copy is dropped, so a notification that opens it later says it is gone.
 *
 * Answers true when the inspection was deleted.
 */
export function useDeleteInspection(): DeleteInspection {
  const client = useQueryClient();
  return useCallback(
    async (inspectionId: number, opener?: ConfirmOptions['opener']) => {
      bindAuditClient(client);
      let allowed = false;
      requireOnline(
        () => {
          allowed = true;
        },
        { toast },
      );
      if (!allowed) return false;
      const yes = await confirm({ title: DELETE_TITLE, message: DELETE_MESSAGE, confirmLabel: 'Delete', destructive: true, opener });
      if (!yes) return false;
      try {
        await deleteInspection(inspectionId);
      } catch (error) {
        toast({ message: isForbiddenError(error) ? NO_ACCESS_MESSAGE : DELETE_FAILED_MESSAGE, tone: 'danger' });
        return false;
      }
      // The inspection's whole key family goes: the cached copy, and what another screen keeps under it (the runner's access answer,
      // `[..., 'access']`), so a link that opens it later asks the server and hears that it is gone.
      client.removeQueries({ queryKey: auditKeys.inspection(inspectionId) });
      void invalidateForNotice(client, auditNoticeKeys({ module: 'audit', entity: 'inspection', id: inspectionId, action: 'deleted', version: 0 }));
      toast({ message: DELETED_MESSAGE, tone: 'success' });
      return true;
    },
    [client],
  );
}
