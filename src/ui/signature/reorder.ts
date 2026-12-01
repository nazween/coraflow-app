/**
 * The arithmetic of the quick-action grid's drag-to-reorder, as pure functions with no React. The ones that run
 * while a finger is down carry the "worklet" directive, so the gesture can call them on the UI thread; the tests call
 * them as plain functions.
 *
 * A grid has `count` slots numbered left to right, top to bottom. `Slots` says which slot each tile (by key) is in.
 */

export type Slots = Record<string, number>;

export interface GridGeometry {
  columns: number;
  /** Width and height of one tile, in points. */
  cellWidth: number;
  cellHeight: number;
  /** Space between tiles, both ways. */
  gap: number;
}

/** The width of one tile when `columns` of them and their gaps fill `containerWidth`. */
export function cellWidthFor(containerWidth: number, columns: number, gap: number): number {
  return Math.max(0, (containerWidth - gap * (columns - 1)) / columns);
}

/** Number of rows `count` tiles take. */
export function rowsFor(count: number, columns: number): number {
  return Math.max(1, Math.ceil(count / Math.max(1, columns)));
}

/** Total height of a grid of `count` tiles. */
export function gridHeight(count: number, geometry: GridGeometry): number {
  const rows = rowsFor(count, geometry.columns);
  return rows * geometry.cellHeight + (rows - 1) * geometry.gap;
}

/** Top-left corner of a slot, in the grid's own coordinates. */
export function slotOrigin(slot: number, geometry: GridGeometry): { x: number; y: number } {
  'worklet';
  const column = slot % geometry.columns;
  const row = Math.floor(slot / geometry.columns);
  return { x: column * (geometry.cellWidth + geometry.gap), y: row * (geometry.cellHeight + geometry.gap) };
}

/** The slot whose centre is nearest to a point, among the first `count` slots. */
export function nearestSlot(centreX: number, centreY: number, count: number, geometry: GridGeometry): number {
  'worklet';
  let best = 0;
  let bestDistance = Infinity;
  for (let slot = 0; slot < count; slot++) {
    const origin = slotOrigin(slot, geometry);
    const dx = origin.x + geometry.cellWidth / 2 - centreX;
    const dy = origin.y + geometry.cellHeight / 2 - centreY;
    const distance = dx * dx + dy * dy;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = slot;
    }
  }
  return best;
}

/** Slots for a list of keys in order: the first key is in slot 0. */
export function slotsFromOrder(order: readonly string[]): Slots {
  const slots: Slots = {};
  order.forEach((key, index) => {
    slots[key] = index;
  });
  return slots;
}

/** The keys in slot order. */
export function orderFromSlots(slots: Slots): string[] {
  return Object.keys(slots).sort((a, b) => slots[a] - slots[b]);
}

/**
 * Slots after the tile `key` is dropped on slot `to`, starting from `base` (the slots when the drag began): the tile
 * goes to `to` and the tiles between its old slot and `to` each move one slot towards the gap it left.
 */
export function moveSlots(base: Slots, key: string, to: number): Slots {
  'worklet';
  const keys = Object.keys(base);
  const from = base[key];
  const target = Math.max(0, Math.min(keys.length - 1, to));
  const next: Slots = {};
  for (let i = 0; i < keys.length; i++) {
    const other = keys[i];
    const slot = base[other];
    if (other === key) next[other] = target;
    else if (from < target && slot > from && slot <= target) next[other] = slot - 1;
    else if (from > target && slot < from && slot >= target) next[other] = slot + 1;
    else next[other] = slot;
  }
  return next;
}

/** The order after moving `key` by `delta` places (-1 is left, 1 is right). The same list if it cannot move that far. */
export function moveKeyBy(order: readonly string[], key: string, delta: number): string[] {
  const from = order.indexOf(key);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= order.length) return [...order];
  const next = [...order];
  next.splice(from, 1);
  next.splice(to, 0, key);
  return next;
}

/** True when two lists hold the same keys in the same order. */
export function sameOrder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((key, index) => key === b[index]);
}
