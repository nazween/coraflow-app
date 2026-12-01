import { moveBy, moveSlots, orderFromSlots, sameOrder, slotAt, slotsFromOrder } from '../reorderMath';

describe('the slots of the Edit sheet list', () => {
  it('numbers the ids from the top and reads the order back', () => {
    const slots = slotsFromOrder(['a', 'b', 'c']);
    expect(slots).toEqual({ a: 0, b: 1, c: 2 });
    expect(orderFromSlots(slots)).toEqual(['a', 'b', 'c']);
  });

  it('finds the slot a dragged row is nearest to, never past the ends', () => {
    // Rows 62 pt apart, five rows.
    expect(slotAt(0, 62, 5)).toBe(0);
    expect(slotAt(30, 62, 5)).toBe(0);
    expect(slotAt(32, 62, 5)).toBe(1);
    expect(slotAt(70, 62, 5)).toBe(1);
    expect(slotAt(9999, 62, 5)).toBe(4);
    expect(slotAt(-40, 62, 5)).toBe(0);
    // A list with nothing in it, or a row with no height, has only slot 0.
    expect(slotAt(100, 62, 0)).toBe(0);
    expect(slotAt(100, 0, 5)).toBe(0);
  });

  it('moves a row down: the rows it passes each move one slot up', () => {
    expect(moveSlots(slotsFromOrder(['a', 'b', 'c', 'd']), 'a', 2)).toEqual({ a: 2, b: 0, c: 1, d: 3 });
  });

  it('moves a row up: the rows it passes each move one slot down', () => {
    expect(moveSlots(slotsFromOrder(['a', 'b', 'c', 'd']), 'd', 1)).toEqual({ a: 0, b: 2, c: 3, d: 1 });
  });

  it('keeps a row in its slot when it is dropped there, and clamps a slot past the ends', () => {
    const base = slotsFromOrder(['a', 'b', 'c']);
    expect(moveSlots(base, 'b', 1)).toEqual(base);
    expect(moveSlots(base, 'a', 40)).toEqual({ a: 2, b: 0, c: 1 });
    expect(moveSlots(base, 'c', -3)).toEqual({ a: 1, b: 2, c: 0 });
  });

  it('moves an id by a number of places for the accessibility actions', () => {
    expect(moveBy(['a', 'b', 'c'], 'a', 1)).toEqual(['b', 'a', 'c']);
    expect(moveBy(['a', 'b', 'c'], 'c', -1)).toEqual(['a', 'c', 'b']);
    // Past the ends, or for an id that is not there, nothing moves (and the input is not changed).
    const order = ['a', 'b', 'c'];
    expect(moveBy(order, 'a', -1)).toEqual(['a', 'b', 'c']);
    expect(moveBy(order, 'c', 1)).toEqual(['a', 'b', 'c']);
    expect(moveBy(order, 'z', 1)).toEqual(['a', 'b', 'c']);
    expect(moveBy(order, 'a', 1)).not.toBe(order);
    expect(order).toEqual(['a', 'b', 'c']);
  });

  it('compares two orders', () => {
    expect(sameOrder(['a', 'b'], ['a', 'b'])).toBe(true);
    expect(sameOrder(['a', 'b'], ['b', 'a'])).toBe(false);
    expect(sameOrder(['a'], ['a', 'b'])).toBe(false);
  });
});
