/**
 * The hooks the food safety screens share: the bootstrap, the remembered outlet, the board, a record, the day log and the sheet
 * as queries; the live check of an entry form; and the small things every screen needs (going back, opening a route, reading a
 * route parameter).
 */
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'expo-router';

import { isValidYmd } from '@/features/datetime';
import { useLiveQuery } from '@/features/opskit';
import { useApiQuery } from '@/lib/query';
import { kv } from '@/lib/storage';

import { evaluateValues, fetchBoard, fetchDayLog, fetchRecord, fetchSheet, fsmsBootstrap } from '../api';
import { fsmsKeys } from '../keys';
import type { Evaluation, Outlet } from '../schemas';
import { valuesKey, type FormState } from './entryForm';

// ---------------------------------------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------------------------------------

export const BOARD_ROUTE = '/m/fsms';
export const DAY_LOG_ROUTE = `${BOARD_ROUTE}/day-log`;
export const SHEET_ROUTE = `${BOARD_ROUTE}/sheet`;
export const RECORD_ROUTE = `${BOARD_ROUTE}/record`;

export function recordRoute(recordId: number): string {
  return `${RECORD_ROUTE}/${recordId}`;
}

export function dayLogRoute(outletId: number, date: string): string {
  return `${DAY_LOG_ROUTE}?outlet=${outletId}&date=${encodeURIComponent(date)}`;
}

export function sheetRoute(outletId: number, tile: string, month: string): string {
  return `${SHEET_ROUTE}?outlet=${outletId}&tile=${encodeURIComponent(tile)}&month=${encodeURIComponent(month)}`;
}

/** Going back to where the screen was opened from; with nothing under it (a link or a push), to `fallback`. */
export function useGoBack(fallback: string = BOARD_ROUTE) {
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

/** Opens a route of this module (or any route string). */
export function useOpen() {
  const router = useRouter();
  return useCallback((href: string) => router.push(href as never), [router]);
}

/** The first value of a route parameter. */
function firstOf(param: string | string[] | undefined): string | undefined {
  return Array.isArray(param) ? param[0] : param;
}

/** A route parameter that is an id: digits only. */
export function idParam(param: string | string[] | undefined): number | null {
  const text = firstOf(param);
  return typeof text === 'string' && /^[1-9]\d{0,9}$/.test(text) ? Number(text) : null;
}

/** A route parameter that is a day, `Y-m-d`. */
export function dayParam(param: string | string[] | undefined): string | null {
  const text = firstOf(param);
  return typeof text === 'string' && isValidYmd(text) ? text : null;
}

/** A route parameter that is a month, `Y-m`. */
export function monthParam(param: string | string[] | undefined): string | null {
  const text = firstOf(param);
  return typeof text === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(text) ? text : null;
}

/** A route parameter that is a tile key (`temp_log:u3`, `cooking:slunch`, `thawing`). */
export function tileParam(param: string | string[] | undefined): string | null {
  const text = firstOf(param);
  return typeof text === 'string' && /^[a-z_]+(:[us]?[a-z0-9_]+)?$/.test(text) ? text : null;
}

// ---------------------------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------------------------

/** The server said 403, or the error is shaped like it. */
export function isForbiddenError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as { status?: unknown; code?: unknown };
  return status === 403 || code === 'forbidden';
}

/** The server said 404, or the error is shaped like it. */
export function isNotFoundError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as { status?: unknown; code?: unknown };
  return status === 404 || code === 'not_found';
}

/** The sentence of an error that is the server's own (a 4xx has one made to be read), or null. */
export function serverSentence(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null;
  const { status, message } = error as { status?: unknown; message?: unknown };
  return typeof status === 'number' && status >= 400 && status < 500 && typeof message === 'string' && message.trim() !== '' ? message.trim() : null;
}

/** Whether a failed call may succeed later: no answer, a timeout, a busy server. The live check then does not stand in the way. */
export function isUnavailableError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return true;
  const { status, code } = error as { status?: unknown; code?: unknown };
  if (code === 'network' || code === 'timeout') return true;
  return typeof status !== 'number' || status === 0 || status >= 500 || status === 429;
}

// ---------------------------------------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------------------------------------

/** The person, the outlets and every form definition. */
export function useFsmsBootstrap() {
  return useApiQuery(fsmsKeys.bootstrap(), ({ signal }) => fsmsBootstrap({ signal }));
}

/** The board of one outlet and day: read when the screen opens and again each time it comes back into focus. */
export function useBoard(outletId: number | null, date: string) {
  return useLiveQuery(fsmsKeys.board(outletId ?? 0, date), ({ signal }) => fetchBoard(outletId ?? 0, date, signal), {
    enabled: outletId !== null,
  });
}

export function useRecord(recordId: number | null) {
  return useLiveQuery(fsmsKeys.record(recordId ?? 0), ({ signal }) => fetchRecord(recordId ?? 0, signal), { enabled: recordId !== null });
}

export function useDayLog(outletId: number | null, date: string) {
  return useLiveQuery(fsmsKeys.dayLog(outletId ?? 0, date), ({ signal }) => fetchDayLog(outletId ?? 0, date, signal), {
    enabled: outletId !== null,
  });
}

export function useMonthSheet(outletId: number | null, tile: string | null, month: string) {
  return useLiveQuery(fsmsKeys.sheet(outletId ?? 0, tile ?? '', month), ({ signal }) => fetchSheet(outletId ?? 0, tile ?? '', month, signal), {
    enabled: outletId !== null && tile !== null,
  });
}

// ---------------------------------------------------------------------------------------------------------
// The remembered outlet
// ---------------------------------------------------------------------------------------------------------

/** The name of the remembered outlet in the key-value store. User-scoped: a sign-out and "End shift" forget it. */
export const OUTLET_KEY = 'fsms.outlet';

export interface OutletChoice {
  /** The outlet on screen, or null while the choice is not known yet or the person has no outlet. */
  outletId: number | null;
  /** Chooses an outlet and remembers it for next time. */
  choose: (outletId: number) => void;
  /** The remembered outlet has been read (or there was none). */
  ready: boolean;
}

/**
 * The outlet the board shows: the one the route names (`preferred`), else the one this person chose last time when it is still
 * on the server's list, else the first outlet of the list. The list is what the server sent: a person only ever sees the outlets
 * they work in. The choice is remembered per person, so the kitchen opens on its own outlet.
 */
export function useOutletChoice(outlets: readonly Outlet[], preferred: number | null = null): OutletChoice {
  const [saved, setSaved] = useState<number | null | undefined>(undefined);
  const [chosen, setChosen] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    kv.get<number>(OUTLET_KEY).then(
      (value) => {
        if (active) setSaved(typeof value === 'number' ? value : null);
      },
      () => {
        if (active) setSaved(null);
      },
    );
    return () => {
      active = false;
    };
  }, []);

  const choose = useCallback((outletId: number) => {
    setChosen(outletId);
    kv.set(OUTLET_KEY, outletId).catch(() => {
      // The choice only lasts for this visit then.
    });
  }, []);

  const listed = (id: number | null | undefined): id is number => typeof id === 'number' && outlets.some((outlet) => outlet.id === id);
  const outletId = listed(chosen) ? chosen : listed(preferred) ? preferred : listed(saved) ? saved : (outlets[0]?.id ?? null);
  return { outletId: saved === undefined && !listed(chosen) && !listed(preferred) ? null : outletId, choose, ready: saved !== undefined };
}

// ---------------------------------------------------------------------------------------------------------
// The live check of an entry form
// ---------------------------------------------------------------------------------------------------------

/** The wait after the last key before the values are sent to the server to be judged. */
export const EVALUATE_DELAY_MS = 400;

export interface EvaluateInput {
  form: string;
  outletId: number;
  unitId: number | null;
  date: string;
  recordId: number | null;
  values: FormState;
  /** False sends nothing: the phone is offline, or the person may not save. */
  enabled: boolean;
}

export interface EvaluateState {
  /** What the server said last (it may be about the values before the latest key), or null. */
  verdict: Evaluation | null;
  /** The verdict is about the values on screen now: only then may a Save rest on it. */
  current: boolean;
  /** A check is waiting for the 400 ms of quiet, or is on its way. */
  checking: boolean;
  /** Why the last check failed, when it did and nothing newer has been asked. */
  error: unknown;
}

interface Settled {
  key: string;
  verdict: Evaluation | null;
  error: unknown;
}

/**
 * The server's judgement of the values typed so far (the `evaluate` read): the flag, the explaining lines, and a blocking
 * sentence. It is asked 400 ms after the last change, never twice for the same values, and an answer that arrives after the
 * values changed again is dropped (the request is cancelled too). The limits are the server's and can be changed by an FSMS admin,
 * so the app never copies them.
 */
export function useEvaluate({ form, outletId, unitId, date, recordId, values, enabled }: EvaluateInput): EvaluateState {
  const key = `${form}|${outletId}|${unitId ?? ''}|${date}|${recordId ?? ''}|${valuesKey(values)}`;
  const [settled, setSettled] = useState<Settled | null>(null);

  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      evaluateValues(
        { form, outlet_id: outletId, unit_id: unitId, date, record_id: recordId, data: values },
        controller.signal,
      ).then(
        (verdict) => {
          if (!controller.signal.aborted) setSettled({ key, verdict, error: null });
        },
        (error: unknown) => {
          if (!controller.signal.aborted) setSettled({ key, verdict: null, error });
        },
      );
    }, EVALUATE_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // `key` stands for every input; the values object is what changes when a key is typed.
  }, [enabled, key, form, outletId, unitId, date, recordId, values]);

  const current = settled?.key === key;
  return {
    verdict: settled?.verdict ?? null,
    current: current && settled?.error === null,
    checking: enabled && !current,
    error: current ? settled?.error ?? null : null,
  };
}
