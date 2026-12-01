/**
 * The passes an approver has decided but that the server has not answered yet (the 5 seconds of Undo, then the send).
 *
 * The approvals list keeps such a row in its data and folds it away (`CollapsingItem`), so Undo brings it back in place, and a
 * refusal (a 409) does the same, with no copy of the cache to put back. The Pending count in the segmented control is the server's
 * number less these passes. Nothing is written to disk, and the store is emptied at sign-out and "End shift".
 *
 * Changes are told to the screens through TanStack's notify manager, so that when an answer arrives the cache edit (the row leaves
 * the list, the count goes down) and the end of the decision reach the screens in one render: the row never flashes back.
 */
import { useSyncExternalStore } from 'react';
import { notifyManager } from '@tanstack/react-query';

import { registerWipeHook } from '@/lib/storage';

import type { ApproverDecision } from './types';

let decided: ReadonlyMap<number, ApproverDecision> = new Map();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function changed(): void {
  for (const listener of [...listeners]) notifyManager.schedule(listener);
}

/** The pass is decided and waits for the server. */
export function markDecided(id: number, decision: ApproverDecision): void {
  const next = new Map(decided);
  next.set(id, decision);
  decided = next;
  changed();
}

/** The decision is over (undone, refused or answered): the pass is an ordinary row again. */
export function clearDecided(id: number): void {
  if (!decided.has(id)) return;
  const next = new Map(decided);
  next.delete(id);
  decided = next;
  changed();
}

export function isDecided(id: number): boolean {
  return decided.has(id);
}

export function decidedCount(): number {
  return decided.size;
}

/** Whether one pass is decided. Re-renders only the row that changes. */
export function useIsDecided(id: number): boolean {
  return useSyncExternalStore(subscribe, () => decided.has(id), () => false);
}

/** How many passes are decided and waiting. */
export function useDecidedCount(): number {
  return useSyncExternalStore(subscribe, () => decided.size, () => 0);
}

/** The decided ids, as a stable set until one changes. */
export function useDecidedIds(): ReadonlyMap<number, ApproverDecision> {
  return useSyncExternalStore(subscribe, () => decided, () => decided);
}

/** Forgets everything. For the tests, and for sign-out. */
export function resetDecisions(): void {
  if (decided.size === 0) return;
  decided = new Map();
  changed();
}

// What one person decided must not reach the next person on a shared phone.
registerWipeHook('exit_pass.flow.decisions', () => {
  resetDecisions();
});
