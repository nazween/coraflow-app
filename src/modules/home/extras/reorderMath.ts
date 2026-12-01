/**
 * The arithmetic of the Edit sheet's drag-to-reorder list, as pure functions with no React. The ones that run while a finger is
 * down carry the "worklet" directive so the gesture can call them on the UI thread; the tests call them as plain functions.
 *
 * A list has one slot for each row, numbered from the top. `Slots` says which slot each row (by id) is in.
 */

export type Slots = Record<string, number>;

/** Slots for a list of ids in order: the first id is in slot 0. */
export function slotsFromOrder(order: readonly string[]): Slots {
  const slots: Slots = {};
  order.forEach((id, index) => {
    slots[id] = index;
  });
  return slots;
}

/** The ids in slot order. */
export function orderFromSlots(slots: Slots): string[] {
  return Object.keys(slots).sort((a, b) => slots[a] - slots[b]);
}

/** The slot a row dragged to `top` (its top edge, in points from the top of the list) is nearest to. */
export function slotAt(top: number, rowHeight: number, count: number): number {
  'worklet';
  if (count <= 0 || rowHeight <= 0) return 0;
  return Math.max(0, Math.min(count - 1, Math.round(top / rowHeight)));
}

/**
 * Slots after the row `id` is dropped on slot `to`, starting from `base` (the slots when the drag began): the row goes to `to`
 * and the rows between its old slot and `to` each move one slot towards the gap it left.
 */
export function moveSlots(base: Slots, id: string, to: number): Slots {
  'worklet';
  const ids = Object.keys(base);
  const from = base[id];
  const target = Math.max(0, Math.min(ids.length - 1, to));
  const next: Slots = {};
  for (let i = 0; i < ids.length; i++) {
    const other = ids[i];
    const slot = base[other];
    if (other === id) next[other] = target;
    else if (from < target && slot > from && slot <= target) next[other] = slot - 1;
    else if (from > target && slot < from && slot >= target) next[other] = slot + 1;
    else next[other] = slot;
  }
  return next;
}

/** The order after moving `id` by `delta` places (-1 is up, 1 is down). The same list when it cannot move that far. */
export function moveBy(order: readonly string[], id: string, delta: number): string[] {
  const from = order.indexOf(id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= order.length) return [...order];
  const next = [...order];
  next.splice(from, 1);
  next.splice(to, 0, id);
  return next;
}

/** True when two lists hold the same ids in the same order. */
export function sameOrder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}
