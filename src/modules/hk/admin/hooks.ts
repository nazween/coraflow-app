import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { UseQueryResult } from '@tanstack/react-query';

import { useLiveQuery } from '@/features/opskit';
import { isApiError, newIdempotencyKey } from '@/lib/api';
import { useCan } from '@/lib/modules';
import { requireOnline } from '@/lib/net';
import { invalidateForNotice, useApiQuery, type ApiPage, type CursorPageMeta } from '@/lib/query';
import { errorSentence, haptic, toast, type ErrorLike } from '@/ui';

import { hkNoticeKeys } from '../keys';
import {
  fetchAttendants,
  fetchDashboard,
  fetchEditor,
  fetchGateway,
  fetchLogStatus,
  fetchReport,
  fetchRoomsBoard,
  resetVisit,
  updateVisit,
} from './api';
import { adminRoot, attendantsKey, dashboardKey, editorKey, gatewayKey, logStatusKey, reportKey, roomsKey } from './keys';
import { reportDraftError, type Attendants, type Dashboard, type Editor, type GatewayState, type LogStatus, type ReportKind, type ReportRange, type Reports, type ResetAnswer, type RoomsBoard, type Slot, type VisitSaved } from './schemas';

/** The capability every admin screen needs. Without it a screen shows the forbidden state and asks the server for nothing. */
export const ADMIN_CAP = 'hk.admin';

export function useAdminAllowed(): boolean {
  return useCan(ADMIN_CAP);
}

// ---------------------------------------------------------------------------------------------------------
// Reads. Every key starts with ['hk', 'admin'], which the manifest makes stale on a visit notice.
// ---------------------------------------------------------------------------------------------------------

type Board<T> = UseQueryResult<T, Error>;

/** The dashboard of one day (null: the service day). Read again on a notice and when the screen comes back into focus. */
export function useDashboard(date: string | null, enabled = true): Board<Dashboard> {
  return useLiveQuery<Dashboard, CursorPageMeta, Dashboard>(dashboardKey(date), ({ signal }) => fetchDashboard(date, signal), {
    enabled,
    select: (page) => page.data,
  });
}

/**
 * How often the rooms board is read again while it is open: once a minute. Its room notes are also written on the TV board, which cannot
 * send a change notice (the website polls them every 30 seconds); everything else on the board arrives through a notice.
 */
export const BOARD_FEED_INTERVAL_MS = 60_000;

/** "Rooms and daily progress" of the service day. */
export function useRoomsBoard(enabled = true): Board<RoomsBoard> {
  return useLiveQuery<RoomsBoard, CursorPageMeta, RoomsBoard>(roomsKey(), ({ signal }) => fetchRoomsBoard(signal), {
    enabled,
    feedInterval: BOARD_FEED_INTERVAL_MS,
    select: (page) => page.data,
  });
}

/** The team and the two reminder cards. */
export function useAttendants(enabled = true): Board<Attendants> {
  return useApiQuery<Attendants, CursorPageMeta, Attendants>(attendantsKey(), ({ signal }) => fetchAttendants(signal), {
    enabled,
    select: (page) => page.data,
  });
}

/** How long a gateway answer stands: the website caches it five minutes, and the route allows twelve asks a minute. */
export const GATEWAY_FRESH_MS = 5 * 60_000;

/**
 * When the gateway route was really asked, kept in the cached page's `meta`. It is read instead of the query's own `dataUpdatedAt`:
 * an answer that came from the cache re-stamps that one, so a notice more often than every five minutes would have kept the state
 * for as long as the screen was open.
 */
const GATEWAY_ASKED_AT = 'gateway_asked_at';

function askedAt(page: ApiPage<GatewayState | null> | undefined): number {
  const at = page?.meta?.[GATEWAY_ASKED_AT];
  return typeof at === 'number' && Number.isFinite(at) ? at : 0;
}

/**
 * The state of the WhatsApp gateway, as `GET reminders/gateway` answers it. `cached` is what the attendants answer already carried: it is
 * shown at once, under the real answer.
 *
 * A visit notice makes every admin query stale, and a busy day sends many. The state does not change with visits, so an answer that is
 * less than five minutes old is kept and no request is made for it: the board would otherwise ask with every notice and run into the
 * route's throttle. The five minutes count from the last real ask, not from the last notice: a notice after them asks again, as the
 * website does. Signing out clears the cache, and the next opening asks again.
 */
export function useGateway(cached: GatewayState | null, enabled = true): Board<GatewayState | null> {
  const client = useQueryClient();
  const placeholder = useMemo(() => (cached ? { data: cached, meta: {} } : undefined), [cached]);
  return useApiQuery<GatewayState | null, CursorPageMeta, GatewayState | null>(
    gatewayKey(),
    async ({ signal }) => {
      const answer = client.getQueryData<ApiPage<GatewayState | null>>(gatewayKey());
      if (answer && Date.now() - askedAt(answer) < GATEWAY_FRESH_MS) return answer;
      const page = await fetchGateway(signal);
      return { ...page, meta: { ...page.meta, [GATEWAY_ASKED_AT]: Date.now() } };
    },
    { enabled, placeholderData: placeholder, select: (page) => page.data },
  );
}

/** One visit editor. `id` null (a route param that is not a visit's number) reads nothing. */
export function useEditor(id: number | null, enabled = true): Board<Editor> {
  return useApiQuery<Editor, CursorPageMeta, Editor>(editorKey(id ?? 0), ({ signal }) => fetchEditor(id as number, signal), {
    enabled: enabled && id !== null,
    select: (page) => page.data,
  });
}

/** Who has logged their rooms. A null date or slot is the server's default: the service day, and the service whose cut-off has not passed. */
export function useLogStatus(date: string | null, slot: Slot | null, enabled = true): Board<LogStatus> {
  return useLiveQuery<LogStatus, CursorPageMeta, LogStatus>(logStatusKey(date, slot), ({ signal }) => fetchLogStatus(date, slot, signal), {
    enabled,
    select: (page) => page.data,
  });
}

/** One of the two reports. Nothing is asked for while the range is incomplete or longer than the server allows; no range is the service day. */
export function useReport(kind: ReportKind, range: ReportRange, enabled = true): Board<Reports> {
  return useApiQuery<Reports, CursorPageMeta, Reports>(reportKey(kind, range), ({ signal }) => fetchReport(kind, range, signal), {
    enabled: enabled && reportDraftError(range) === null,
    select: (page) => page.data,
  });
}

// ---------------------------------------------------------------------------------------------------------
// Writes. Every one is online only: there is no outbox kind for them.
// ---------------------------------------------------------------------------------------------------------

export type WriteOutcome<T> = { ok: true; value: T } | { ok: false; skipped: boolean; error: unknown };

/**
 * A failure the app handles somewhere else, as the workflow kit's `useSubmit` treats them: a session that ended (401), a forced step
 * (409 `first_login` or `new_pin`), or a call that was cancelled. The shell is signing the person out or moving them on, so a screen
 * plays nothing and says nothing for them.
 */
export function isHandledElsewhere(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as ErrorLike;
  return status === 401 || code === 'first_login' || code === 'new_pin' || code === 'aborted';
}

/** A refusal that means the screen was out of date: the right was taken away, the visit is gone, or it changed in a way the server refused. */
export function isRefusal(error: unknown): boolean {
  return isApiError(error) && (error.status === 403 || error.status === 404 || error.status === 409);
}

/** The sentence for a failed write. The reset's own 503 keeps the portal's words: waiting does not help there. */
export function failureSentence(error: unknown): string {
  if (isApiError(error) && error.reason === 'reset_unavailable' && error.message.trim() !== '') return error.message;
  return errorSentence(error as ErrorLike);
}

export interface AdminWrites {
  /** True while a write is on its way. The controls that write grey out meanwhile. */
  busy: boolean;
  /**
   * Runs one write. It asks for the connection at the moment of the call (offline, it shows "Needs a connection" and sends nothing) and
   * sends one write at a time. Unless `quiet`, a failure is one toast with its sentence; a quiet failure is the caller's to show.
   */
  run<T>(work: () => Promise<T>, options?: { quiet?: boolean }): Promise<WriteOutcome<T>>;
  /** Saves the changed fields of a visit. */
  save(id: number, patch: Parameters<typeof updateVisit>[1]): Promise<WriteOutcome<VisitSaved>>;
  /**
   * Takes a service back. A retry of the same reset keeps its Idempotency-Key, so a lost answer never archives twice. A failure is
   * quiet: the reset sheet stays open and shows it itself.
   */
  reset(id: number, reason: string): Promise<WriteOutcome<ResetAnswer>>;
  /** Reads every board that shows visits again: the admin boards, My rooms and Home's card, as a visit notice would. */
  refreshVisits(id?: number | null): void;
  /** Reads the admin boards again, and nothing else. */
  refreshAdmin(): void;
}

export function useAdminWrites(): AdminWrites {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(true);
  const resetTry = useRef<{ id: number; reason: string; key: string } | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const refreshVisits = useCallback(
    (id: number | null = null) => {
      // The keys the manifest gives a visit notice, so the boards read again also while the socket is down and no notice will come.
      void invalidateForNotice(client, hkNoticeKeys({ module: 'hk', entity: 'visit', id, action: 'updated', version: 0 }));
    },
    [client],
  );

  const refreshAdmin = useCallback(() => {
    void client.invalidateQueries({ queryKey: adminRoot(), refetchType: 'active' });
  }, [client]);

  const run = useCallback(
    async <T>(work: () => Promise<T>, options: { quiet?: boolean } = {}): Promise<WriteOutcome<T>> => {
      if (lock.current) return { ok: false, skipped: true, error: null };
      let online = false;
      requireOnline(
        () => {
          online = true;
        },
        { toast },
      );
      if (!online) return { ok: false, skipped: true, error: null };

      lock.current = true;
      setBusy(true);
      try {
        const value = await work();
        void haptic('success');
        return { ok: true, value };
      } catch (error) {
        if (!isHandledElsewhere(error)) {
          void haptic('error');
          if (!options.quiet) toast({ message: failureSentence(error), tone: 'danger' });
        }
        // A refusal means the screen was out of date: read again.
        if (isRefusal(error)) refreshAdmin();
        return { ok: false, skipped: false, error };
      } finally {
        lock.current = false;
        if (mounted.current) setBusy(false);
      }
    },
    [refreshAdmin],
  );

  const save = useCallback(
    (id: number, patch: Parameters<typeof updateVisit>[1]): Promise<WriteOutcome<VisitSaved>> => run(async () => (await updateVisit(id, patch)).data, { quiet: true }),
    [run],
  );

  const reset = useCallback(
    (id: number, reason: string): Promise<WriteOutcome<ResetAnswer>> => {
      const held = resetTry.current;
      const key = held && held.id === id && held.reason === reason ? held.key : newIdempotencyKey();
      resetTry.current = { id, reason, key };
      // Quiet: the reset sheet stays open and shows the failure itself, with the reason still in it.
      return run(
        async () => {
          try {
            return (await resetVisit(id, reason, key)).data;
          } catch (error) {
            // A definite answer ends this try; a lost answer keeps the key, so the server replays its first one.
            if (!isApiError(error) || !error.isRetryable()) resetTry.current = null;
            throw error;
          }
        },
        { quiet: true },
      );
    },
    [run],
  );

  return { busy, run, save, reset, refreshVisits, refreshAdmin };
}
