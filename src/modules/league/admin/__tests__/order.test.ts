import { currentTieOrder, moveItem, sameOrder, tieKey } from '../order';

describe('moveItem', () => {
  it('moves an item up or down one place and leaves the original list alone', () => {
    const list = ['a', 'b', 'c'];
    expect(moveItem(list, 1, -1)).toEqual(['b', 'a', 'c']);
    expect(moveItem(list, 1, 1)).toEqual(['a', 'c', 'b']);
    expect(list).toEqual(['a', 'b', 'c']);
  });

  it('does nothing at either end or for an index that is not there', () => {
    expect(moveItem(['a', 'b'], 0, -1)).toEqual(['a', 'b']);
    expect(moveItem(['a', 'b'], 1, 1)).toEqual(['a', 'b']);
    expect(moveItem(['a', 'b'], 5, -1)).toEqual(['a', 'b']);
    expect(moveItem(['a', 'b'], -1, 1)).toEqual(['a', 'b']);
  });
});

describe('sameOrder', () => {
  it('compares item by item', () => {
    expect(sameOrder(['a', 'b'], ['a', 'b'])).toBe(true);
    expect(sameOrder(['a', 'b'], ['b', 'a'])).toBe(false);
    expect(sameOrder(['a'], ['a', 'b'])).toBe(false);
  });
});

describe('ties', () => {
  it('keys a tie by its teams, whatever their order', () => {
    expect(tieKey({ team_ids: [5, 2, 3] })).toBe('2-3-5');
    expect(tieKey({ team_ids: [3, 5, 2] })).toBe('2-3-5');
  });

  it('puts the teams of a tie in the order of the table', () => {
    const standings = [{ team_id: 4 }, { team_id: 2 }, { team_id: 9 }, { team_id: 1 }];
    expect(currentTieOrder([1, 2, 9], standings)).toEqual([2, 9, 1]);
    expect(currentTieOrder([7, 4], standings)).toEqual([4, 7]);
  });
});
