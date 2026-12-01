import {
  cellWidthFor,
  gridHeight,
  moveKeyBy,
  moveSlots,
  nearestSlot,
  orderFromSlots,
  rowsFor,
  sameOrder,
  slotOrigin,
  slotsFromOrder,
  type GridGeometry,
} from '../reorder';

/** Four columns of 80 x 94 tiles with 10 between them: 350 wide. */
const geometry: GridGeometry = { columns: 4, cellWidth: 80, cellHeight: 94, gap: 10 };

describe('grid geometry', () => {
  it('divides the width into tiles and gaps', () => {
    expect(cellWidthFor(361, 4, 10)).toBeCloseTo(82.75, 5);
    expect(cellWidthFor(350, 4, 10)).toBe(80);
    expect(cellWidthFor(0, 4, 10)).toBe(0);
    expect(cellWidthFor(20, 4, 10)).toBe(0);
  });

  it('counts rows and the height they take', () => {
    expect([0, 1, 4, 5, 8, 9].map((count) => rowsFor(count, 4))).toEqual([1, 1, 1, 2, 2, 3]);
    expect(gridHeight(4, geometry)).toBe(94);
    expect(gridHeight(5, geometry)).toBe(94 * 2 + 10);
    expect(gridHeight(9, geometry)).toBe(94 * 3 + 20);
  });

  it('puts slots left to right, then down', () => {
    expect(slotOrigin(0, geometry)).toEqual({ x: 0, y: 0 });
    expect(slotOrigin(3, geometry)).toEqual({ x: 270, y: 0 });
    expect(slotOrigin(4, geometry)).toEqual({ x: 0, y: 104 });
    expect(slotOrigin(6, geometry)).toEqual({ x: 180, y: 104 });
  });

  it('finds the slot whose centre is nearest to a point', () => {
    expect(nearestSlot(40, 47, 4, geometry)).toBe(0);
    expect(nearestSlot(130, 47, 4, geometry)).toBe(1);
    expect(nearestSlot(1000, 47, 4, geometry)).toBe(3);
    expect(nearestSlot(-500, -500, 4, geometry)).toBe(0);
    // Two rows.
    expect(nearestSlot(40, 150, 8, geometry)).toBe(4);
    expect(nearestSlot(230, 150, 8, geometry)).toBe(6);
    // A slot that does not exist is never chosen: with four tiles, the second row's slots are out.
    expect(nearestSlot(40, 150, 4, geometry)).toBe(0);
    expect(nearestSlot(40, 150, 5, geometry)).toBe(4);
  });
});

describe('slots and order', () => {
  it('turns an order into slots and back', () => {
    const slots = slotsFromOrder(['wifi', 'exit', 'buggy']);
    expect(slots).toEqual({ wifi: 0, exit: 1, buggy: 2 });
    expect(orderFromSlots(slots)).toEqual(['wifi', 'exit', 'buggy']);
    expect(orderFromSlots({ a: 2, b: 0, c: 1 })).toEqual(['b', 'c', 'a']);
  });
});

describe('moveSlots', () => {
  const base = slotsFromOrder(['a', 'b', 'c', 'd']);

  it('moves a tile right: those it passes shift one slot left', () => {
    expect(moveSlots(base, 'a', 2)).toEqual({ a: 2, b: 0, c: 1, d: 3 });
    expect(orderFromSlots(moveSlots(base, 'a', 2))).toEqual(['b', 'c', 'a', 'd']);
    expect(orderFromSlots(moveSlots(base, 'a', 3))).toEqual(['b', 'c', 'd', 'a']);
  });

  it('moves a tile left: those it passes shift one slot right', () => {
    expect(moveSlots(base, 'd', 1)).toEqual({ a: 0, b: 2, c: 3, d: 1 });
    expect(orderFromSlots(moveSlots(base, 'c', 0))).toEqual(['c', 'a', 'b', 'd']);
  });

  it('changes nothing when the tile stays where it is', () => {
    expect(moveSlots(base, 'b', 1)).toEqual(base);
  });

  it('holds the target inside the grid', () => {
    expect(moveSlots(base, 'a', 99)).toEqual(moveSlots(base, 'a', 3));
    expect(moveSlots(base, 'd', -4)).toEqual(moveSlots(base, 'd', 0));
  });

  it('never changes its input and always gives every slot to exactly one tile', () => {
    const before = { ...base };
    for (const key of Object.keys(base)) {
      for (let to = -1; to <= 5; to++) {
        const next = moveSlots(base, key, to);
        expect(Object.values(next).sort()).toEqual([0, 1, 2, 3]);
      }
    }
    expect(base).toEqual(before);
  });

  it('starts from the slots of the drag\'s start, so going back and forth is the same as going straight', () => {
    // Dragging a over c and then back over b gives the same slots as dropping it on b.
    expect(moveSlots(base, 'a', 1)).toEqual({ a: 1, b: 0, c: 2, d: 3 });
    expect(moveSlots(base, 'a', 0)).toEqual(base);
  });
});

describe('moveKeyBy', () => {
  const order = ['a', 'b', 'c', 'd'];
  it('moves a key left or right', () => {
    expect(moveKeyBy(order, 'b', -1)).toEqual(['b', 'a', 'c', 'd']);
    expect(moveKeyBy(order, 'b', 1)).toEqual(['a', 'c', 'b', 'd']);
    expect(moveKeyBy(order, 'a', 3)).toEqual(['b', 'c', 'd', 'a']);
  });

  it('cannot go past an end, and ignores a key it does not know', () => {
    expect(moveKeyBy(order, 'a', -1)).toEqual(order);
    expect(moveKeyBy(order, 'd', 1)).toEqual(order);
    expect(moveKeyBy(order, 'zzz', 1)).toEqual(order);
  });

  it('returns a new list and leaves the old one alone', () => {
    const next = moveKeyBy(order, 'a', 1);
    expect(next).not.toBe(order);
    expect(order).toEqual(['a', 'b', 'c', 'd']);
    expect(moveKeyBy(order, 'a', -1)).not.toBe(order);
  });
});

describe('sameOrder', () => {
  it('compares keys in order', () => {
    expect(sameOrder(['a', 'b'], ['a', 'b'])).toBe(true);
    expect(sameOrder(['a', 'b'], ['b', 'a'])).toBe(false);
    expect(sameOrder(['a'], ['a', 'b'])).toBe(false);
    expect(sameOrder([], [])).toBe(true);
  });
});
