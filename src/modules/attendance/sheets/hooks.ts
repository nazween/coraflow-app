/**
 * Hooks the attendance screens share: going back, the lists and the sheet as queries, and the draft sheet as the person sees it
 * (the server's sheet with what is typed or still waiting in the outbox laid over it).
 */
import { useCallback, useEffect, useMemo } from 'react';
import { AppState } from 'react-native';
import { useRouter } from 'expo-router';

import { useIsOnline } from '@/lib/net';
import { useOutbox, type OutboxEntry } from '@/lib/outbox';
import { useApiQuery } from '@/lib/query';

import { ATTENDANCE_MODULE, SHEET_SAVE_KIND, fetchNewForm, fetchSheet, fetchSheets, sheetIdOfPath } from '../api';
import { newSheetKey, sheetKey, sheetsListKey } from '../keys';
import { flushSheetEdits, saveStateOf, useSheetDraft, type SaveState, type SheetDraft } from '../outbox';
import type { Sheet } from '../schemas';

import { applyChanges, changesFromBody, partsForSave, type SheetChanges } from './diff';

export const HUB_ROUTE = '/m/attendance';
export const NEW_ROUTE = `${HUB_ROUTE}/new`;
/** The review screen of an HOD or HR (the review task builds it). */
export const reviewRoute = (id: number | string) => `${HUB_ROUTE}/review/${id}`;
export const sheetRoute = (id: number | string) => `${HUB_ROUTE}/${id}`;

/** Back to where the screen was opened from; with nothing under it (a link or a push), to `fallback`. */
export function useGoBack(fallback: string = HUB_ROUTE) {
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

/** Opens a route (a path string). */
export function useOpen() {
  const router = useRouter();
  return useCallback((href: string) => router.push(href as never), [router]);
}

/** Replaces the current screen with a route: a new sheet opens as the sheet, and Back goes to the list. */
export function useReplace() {
  const router = useRouter();
  return useCallback((href: string) => router.replace(href as never), [router]);
}

export function isForbiddenError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as { status?: unknown; code?: unknown };
  return status === 403 || code === 'forbidden';
}

export function isNotFoundError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as { status?: unknown; code?: unknown };
  return status === 404 || code === 'not_found';
}

/** A route parameter that is the id of a sheet: digits only. */
export function sheetIdOf(param: string | string[] | undefined): number | null {
  const text = Array.isArray(param) ? param[0] : param;
  if (typeof text !== 'string' || !/^[1-9]\d{0,9}$/.test(text)) return null;
  return Number(text);
}

export function useSheetsQuery(enabled = true) {
  return useApiQuery(sheetsListKey(), ({ signal }) => fetchSheets(signal), { select: (page) => page.data, enabled });
}

/** The periods on offer. It is read again on every opening: "is a period still free" must not come from an old answer. */
export function useNewSheetForm(forStaffId: string | null, enabled = true) {
  return useApiQuery(newSheetKey(forStaffId), ({ signal }) => fetchNewForm(forStaffId, signal), {
    select: (page) => page.data,
    enabled,
    staleTime: 0,
    refetchOnMount: 'always',
  });
}

/** The server's copy of one sheet. */
export function useSheetQuery(id: number | null, enabled = true) {
  return useApiQuery(sheetKey(id ?? 0), ({ signal }) => fetchSheet(id as number, signal), {
    select: (page) => page.data,
    enabled: enabled && id !== null,
  });
}

interface Layer {
  id: string;
  at: number;
  changes: SheetChanges;
}

/** The writes of this sheet that are not answered yet: the outbox entries (they survive a restart) and the bodies this run queued. */
export function pendingLayers(entries: readonly OutboxEntry[], draft: SheetDraft, id: number): Layer[] {
  const layers = new Map<string, Layer>();
  for (const entry of entries) {
    if (entry.module !== ATTENDANCE_MODULE || entry.kind !== SHEET_SAVE_KIND || sheetIdOfPath(entry.path) !== id) continue;
    if (entry.state !== 'pending' && entry.state !== 'sending') continue;
    layers.set(entry.id, { id: entry.id, at: entry.createdAt, changes: changesFromBody(entry.body) });
  }
  for (const queued of draft.queued) {
    if (!layers.has(queued.id)) layers.set(queued.id, queued);
  }
  return [...layers.values()].sort((a, b) => a.at - b.at);
}

export interface SheetView {
  /** The sheet as the person sees it: the server's, with their unsaved and unanswered edits on top. */
  sheet: Sheet | undefined;
  /** The server's sheet alone. */
  base: Sheet | undefined;
  draft: SheetDraft;
  saveState: SaveState;
}

/**
 * The sheet to show. A draft the person may fill has the changes that are still typed, still waiting in the outbox or refused laid
 * over the server's sheet, so an edit shows the moment it is made, survives leaving the screen, and is not lost when the server's
 * copy is read again. A waiting body is shown as the server will store it. What is typed is shown as its parts will be saved
 * (`partsForSave`), so a day put back to the old usual time keeps what was typed during the second before it is sent too. Any
 * other sheet is shown exactly as the server has it.
 */
export function useSheetView(id: number | null, base: Sheet | undefined): SheetView {
  const draft = useSheetDraft(id);
  const { entries } = useOutbox(ATTENDANCE_MODULE);
  const online = useIsOnline();
  const layers = useMemo(() => (id === null ? [] : pendingLayers(entries, draft, id)), [entries, draft, id]);
  const editable = base?.can.fill === true && base.status === 'draft';
  const sheet = useMemo(() => {
    if (!base || !editable) return base;
    let view = base;
    for (const layer of layers) view = applyChanges(view, layer.changes);
    for (const part of partsForSave(view, draft.changes)) view = applyChanges(view, part);
    return view;
  }, [base, editable, layers, draft.changes]);
  const waiting = layers.length > 0 ? { ...draft, queued: layers } : draft;
  return { sheet, base, draft, saveState: editable ? saveStateOf(waiting, online) : 'saved' };
}

/** Sends the sheet's edits to the outbox when the screen is left or the app goes to the background. */
export function useFlushOnLeave(id: number | null): void {
  useEffect(() => {
    if (id === null) return undefined;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') void flushSheetEdits(id);
    });
    return () => {
      subscription.remove();
      void flushSheetEdits(id);
    };
  }, [id]);
}
