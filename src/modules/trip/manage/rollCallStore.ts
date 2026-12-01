/**
 * The marks of a roll call that have been ticked on this phone and not saved yet, by trip and direction.
 *
 * The roll call is used on shared gate phones, so the marks live in memory only: nothing is written to the disk. What "Save roll
 * call" sends goes into the outbox, which is the one place a saved mark can wait for a connection (and the one place that asks
 * before "End shift"). The wipe at sign-out and End shift empties this store too, so the next person never sees the marks of the
 * one before.
 *
 * A mark is kept as a difference to what is already known (the server's marks, or a roll call still waiting in the outbox), so a
 * tap on a row is one write into this map and the screen works out the rest.
 */
import { useSyncExternalStore } from 'react';

import { registerWipeHook } from '@/lib/storage';

import type { MarkMap } from './schemas';
import type { RollMode } from './types';

const NONE: MarkMap = Object.freeze({}) as MarkMap;
const slots = new Map<string, MarkMap>();
const listeners = new Set<() => void>();

const slotKey = (tripId: number, mode: RollMode): string => `${tripId}:${mode}`;

function changed(): void {
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The marks ticked on this phone for one trip and direction, as a stable object (a new one only when something changed). */
export function getLocalMarks(tripId: number, mode: RollMode): MarkMap {
  return slots.get(slotKey(tripId, mode)) ?? NONE;
}

/** The same, for a component: it is drawn again when a mark changes. */
export function useLocalMarks(tripId: number, mode: RollMode): MarkMap {
  return useSyncExternalStore(subscribe, () => getLocalMarks(tripId, mode), () => NONE);
}

/** Ticks or unticks one person (or guest). */
export function setMark(tripId: number, mode: RollMode, key: string, present: boolean): void {
  const slot = slotKey(tripId, mode);
  slots.set(slot, { ...(slots.get(slot) ?? NONE), [key]: present });
  changed();
}

/** Ticks or unticks many at once (the "Tick everyone" link, and putting back the marks of a refused roll call). */
export function setMarks(tripId: number, mode: RollMode, marks: MarkMap): void {
  const slot = slotKey(tripId, mode);
  slots.set(slot, { ...(slots.get(slot) ?? NONE), ...marks });
  changed();
}

/**
 * Gives marks back to a trip and direction without overriding what is ticked here now: a roll call the server refused for good
 * (its marks were taken from the phone's outbox view), or a roll call that was saved before the app restarted. A mark that is
 * ticked here already wins.
 */
export function fillMarks(tripId: number, mode: RollMode, marks: MarkMap): void {
  const slot = slotKey(tripId, mode);
  slots.set(slot, { ...marks, ...(slots.get(slot) ?? NONE) });
  changed();
}

/**
 * Forgets the ticks the server now has: the roll call that was sent held these marks, so every tick here that says the same is
 * no longer a difference. A tick that was changed after the Save stays. Called when the server accepted a roll call.
 */
export function dropSent(tripId: number, mode: RollMode, sent: MarkMap): void {
  const slot = slotKey(tripId, mode);
  const current = slots.get(slot);
  if (!current) return;
  const kept: MarkMap = {};
  for (const key of Object.keys(current)) {
    if (sent[key] !== current[key]) kept[key] = current[key];
  }
  if (Object.keys(kept).length === 0) slots.delete(slot);
  else slots.set(slot, kept);
  changed();
}

/** Forgets the marks of one trip and direction. */
export function clearLocalMarks(tripId: number, mode: RollMode): void {
  if (slots.delete(slotKey(tripId, mode))) changed();
}

/** Forgets every mark. For the wipe and for tests. */
export function resetRollCallStore(): void {
  if (slots.size === 0) return;
  slots.clear();
  changed();
}

// What one person ticked must not reach the next person on a shared phone.
registerWipeHook('trip.roll_call', resetRollCallStore);
