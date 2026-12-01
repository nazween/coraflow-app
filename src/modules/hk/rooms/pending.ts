/**
 * The writes of My rooms that are on their way, as the screen sees them.
 *
 * Two sources are joined (see `overlay.ts` for what is done with them):
 *
 *   - the outbox entries of the module that are `pending` or `sending`: they are saved on the phone, so they are still here after the
 *     app was closed and opened again;
 *   - the writes in flight (`inflight`, a small store in memory): a tap is shown the moment it is made, while its live post is still
 *     going out and before the outbox has even been asked. When such a write is kept on the phone instead, it stays in the store until
 *     the outbox list shows it (or a few seconds have passed), so the change never flickers away between the two.
 *
 * A write is counted once: an in-flight write that is already an outbox entry (same `client_uid`) is left out of the second source.
 */
import { useEffect, useMemo } from 'react';
import { create } from 'zustand';

import { useOutbox, type OutboxEntry } from '@/lib/outbox';
import { registerWipeHook } from '@/lib/storage';

import { HK_MODULE } from '../api';
import type { PendingAction } from './overlay';

interface LiveAction extends PendingAction {
  /** Set once the write was kept in the outbox. */
  entryId?: string;
}

interface InflightState {
  actions: LiveAction[];
}

const useInflightStore = create<InflightState>(() => ({ actions: [] }));

/** How long a write that went to the outbox stays in the store when the outbox list is slow to show it. */
export const HANDOVER_MS = 4000;

export function beginInflight(action: PendingAction): void {
  useInflightStore.setState((state) => ({ actions: [...state.actions, action] }));
}

/** The write was kept in the outbox: it leaves the store as soon as the outbox list shows it. */
export function handOverInflight(clientUid: string, entryId: string): void {
  useInflightStore.setState((state) => ({
    actions: state.actions.map((action) => (action.id === clientUid ? { ...action, entryId } : action)),
  }));
}

export function endInflight(clientUid: string): void {
  useInflightStore.setState((state) => ({ actions: state.actions.filter((action) => action.id !== clientUid) }));
}

export function clearInflight(): void {
  useInflightStore.setState({ actions: [] });
}

registerWipeHook('hk.inflight', () => {
  clearInflight();
});

function bodyOf(entry: OutboxEntry): Record<string, unknown> {
  return typeof entry.body === 'object' && entry.body !== null ? (entry.body as Record<string, unknown>) : {};
}

const waiting = (entry: OutboxEntry) => entry.state === 'pending' || entry.state === 'sending';

/** The writes of this module on their way. (How many changes the person's phone holds back, from every app, is the outbox's own count: the banner reads `useOutbox()`.) */
export interface PendingWrites {
  /** Every write on their way, oldest first: the outbox entries, then the writes in flight. */
  actions: PendingAction[];
}

/** The writes on their way. The list keeps its identity until a write is added, changes or leaves, so a memo on it holds. */
export function usePendingWrites(): PendingWrites {
  const { entries } = useOutbox(HK_MODULE);
  const inflight = useInflightStore((state) => state.actions);

  const signature = useMemo(
    () =>
      entries
        .filter(waiting)
        .map((entry) => `${entry.id}:${entry.state}`)
        .join('|') +
      '#' +
      inflight.map((action) => action.id).join('|'),
    [entries, inflight],
  );

  const actions = useMemo(() => {
    const fromOutbox: PendingAction[] = entries
      .filter(waiting)
      .map((entry) => ({ id: entry.id, kind: entry.kind, body: bodyOf(entry) }));
    const known = new Set(fromOutbox.map((action) => action.body.client_uid).filter((uid): uid is string => typeof uid === 'string'));
    const extra = inflight.filter((action) => !known.has(action.id)).map(({ id, kind, body }) => ({ id, kind, body }));
    return [...fromOutbox, ...extra];
    // The signature stands for both lists.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  // A write that was handed to the outbox leaves the store once the outbox list has it, or after HANDOVER_MS whatever happens (it may
  // already have been sent and finished, which the default list does not show).
  useEffect(() => {
    const handedOver = inflight.filter((action) => action.entryId !== undefined);
    if (handedOver.length === 0) return undefined;
    const listed = new Set(entries.map((entry) => entry.id));
    for (const action of handedOver) {
      if (action.entryId && listed.has(action.entryId)) endInflight(action.id);
    }
    const timers = handedOver.map((action) => setTimeout(() => endInflight(action.id), HANDOVER_MS));
    return () => {
      for (const timer of timers) clearTimeout(timer);
    };
  }, [inflight, entries]);

  return { actions };
}
