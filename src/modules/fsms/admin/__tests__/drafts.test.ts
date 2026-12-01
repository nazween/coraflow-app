/**
 * The changes of a cleaning checklist as saves (pure functions): which areas moved, judged against the saved order, and which
 * were switched on or off; and the two helpers of the access screen: the search and a person the picker found.
 */
import { checklistBodies, matches, moveItem, pickedPerson } from '../payloads';
import type { CheckItem } from '../schemas';
import { copySettings, parsePeople } from '../testing/portal';
import { parseSettings } from '../schemas';

const loaded = (): CheckItem[] => parseSettings(copySettings())?.check_items ?? [];
const at = (items: readonly CheckItem[], outletId: number) => items.filter((item) => item.outlet_id === outletId).map((item) => item.id);
const places = (bodies: readonly { section: string; item?: { id?: number; sort_order?: number; is_active: boolean } }[]) =>
  bodies.map((body) => [body.item?.id, body.item?.sort_order, body.item?.is_active]);

describe('moveItem', () => {
  it('moves an area one place among the areas of its own outlet', () => {
    expect(at(moveItem(loaded(), 22, -1), 2)).toEqual([22, 21, 23]);
    expect(at(moveItem(loaded(), 22, 1), 2)).toEqual([21, 23, 22]);
    // The other outlet is not touched.
    expect(at(moveItem(loaded(), 22, -1), 3)).toEqual([24]);
  });

  it('moves nothing at either end of an outlet, or for an area that is not on the list', () => {
    expect(at(moveItem(loaded(), 21, -1), 2)).toEqual([21, 22, 23]);
    expect(at(moveItem(loaded(), 23, 1), 2)).toEqual([21, 22, 23]);
    expect(at(moveItem(loaded(), 24, 1), 3)).toEqual([24]);
    expect(moveItem(loaded(), 99, -1)).toEqual(loaded());
  });

  it('never changes the list it was given', () => {
    const before = loaded();
    moveItem(before, 22, -1);
    expect(at(before, 2)).toEqual([21, 22, 23]);
  });
});

describe('checklistBodies', () => {
  it('is one save for an area switched on or off, and nothing else', () => {
    const draft = loaded().map((item) => (item.id === 23 ? { ...item, is_active: true } : item));
    expect(places(checklistBodies(loaded(), draft))).toEqual([[23, 2, true]]);
    expect(checklistBodies(loaded(), loaded())).toEqual([]);
  });

  it('is one save for each area that moved, judged against the saved order', () => {
    const draft = moveItem(moveItem(loaded(), 22, -1), 23, -1);
    expect(at(draft, 2)).toEqual([22, 23, 21]);
    expect(places(checklistBodies(loaded(), draft))).toEqual([
      [22, 10, true],
      [23, 20, false],
      [21, 30, true],
    ]);
  });

  it('is one save for an area that both moved and was switched off, holding both changes', () => {
    const moved = moveItem(loaded(), 22, -1);
    const draft = moved.map((item) => (item.id === 22 ? { ...item, is_active: false } : item));
    expect(places(checklistBodies(loaded(), draft))).toEqual([
      [22, 10, false],
      [21, 20, true],
      [23, 30, false],
    ]);
  });

  it('sends nothing when the order is put back, even though areas were switched and switched on again', () => {
    const draft = moveItem(moveItem(loaded(), 22, -1), 22, 1);
    expect(checklistBodies(loaded(), draft)).toEqual([]);
  });

  it('does not move the places that already are ten apart when only one area changes end', () => {
    const saved: CheckItem[] = loaded().map((item, index) => ({ ...item, sort_order: (index + 1) * 10 }));
    // [oven, prep table, hood] -> [hood, prep table, oven]: the middle area keeps its place.
    const draft = [saved[2], saved[1], saved[0]];
    expect(places(checklistBodies(saved, draft))).toEqual([
      [23, 10, false],
      [21, 30, true],
    ]);
  });
});

describe('the access screen helpers', () => {
  const people = parsePeople();

  it('finds a person by a word of their name, department, position or staff number', () => {
    expect(matches(people[2], '')).toBe(true);
    expect(matches(people[2], ' cook ')).toBe(true);
    expect(matches(people[2], 'TEST0003')).toBe(true);
    expect(matches(people[2], 'Test Kitchen')).toBe(true);
    expect(matches(people[3], 'steward')).toBe(true);
    expect(matches(people[1], 'TEST0003')).toBe(false);
    expect(matches({ ...people[1], department: null, position: null, employee_no: null }, 'test')).toBe(true);
  });

  it('starts a picked person off with nothing, until the server says otherwise', () => {
    expect(pickedPerson({ id: 7010, staff_id: 'TEST0010', name: 'Test Gardener', department: 'Test Grounds', position: 'Test gardener', avatar_url: null })).toStrictEqual({
      id: 7010,
      name: 'Test Gardener',
      employee_no: 'TEST0010',
      department: 'Test Grounds',
      position: 'Test gardener',
      status: null,
      portal_admin: false,
      has_access: false,
      fsms_role: null,
      can_verify: false,
      forms: [],
      outlets: [],
    });
    // Somebody who is staff but not a portal user has no id to save.
    expect(pickedPerson({ id: null, staff_id: 'TEST0011', name: 'Test Visitor' }).id).toBeNull();
    expect(pickedPerson({ id: 7011, staff_id: 'TEST0011', name: 'Test Visitor' }).department).toBeNull();
  });
});
