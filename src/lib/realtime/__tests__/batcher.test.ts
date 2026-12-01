import { createBatcher } from '../batcher';
import type { ChangeNotice, Timers } from '../types';

const notice = (over: Partial<ChangeNotice> = {}): ChangeNotice => ({
  module: 'exit_pass',
  entity: 'pass',
  id: 1,
  action: 'created',
  version: 10,
  spread: 3,
  ...over,
});

const realTimers: Timers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

function setup(randomValue = 0.5) {
  const deliver = jest.fn();
  const random = jest.fn(() => randomValue);
  const batcher = createBatcher({ deliver, random, timers: realTimers });
  return { deliver, random, batcher };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('merge window', () => {
  it('waits random(0, spread) seconds for spread 3', () => {
    const { deliver, batcher } = setup(0.5);
    batcher.add([notice({ spread: 3 })]);
    jest.advanceTimersByTime(1499);
    expect(deliver).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(deliver).toHaveBeenCalledTimes(1);
  });

  it('waits random(0, spread) seconds for spread 30', () => {
    const { deliver, batcher } = setup(0.5);
    batcher.add([notice({ spread: 30 })]);
    jest.advanceTimersByTime(14999);
    expect(deliver).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(deliver).toHaveBeenCalledTimes(1);
  });

  it('can deliver at once or at the end of the spread, at the two ends of the random range', () => {
    const early = setup(0);
    early.batcher.add([notice({ spread: 10 })]);
    jest.advanceTimersByTime(0);
    expect(early.deliver).toHaveBeenCalledTimes(1);

    const late = setup(0.999999);
    late.batcher.add([notice({ spread: 10 })]);
    jest.advanceTimersByTime(9999);
    expect(late.deliver).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(late.deliver).toHaveBeenCalledTimes(1);
  });

  it('clamps the spread to 1-60 and defaults it to 3', () => {
    const { deliver, batcher } = setup(0.999999);
    batcher.add([notice({ spread: 500, id: 1 })]);
    batcher.add([notice({ spread: 0, id: 2 })]);
    batcher.add([notice({ spread: undefined, id: 3 })]);
    jest.advanceTimersByTime(1000);
    expect(deliver.mock.calls.map((c) => c[0].map((n: ChangeNotice) => n.id))).toEqual([[2]]);
    jest.advanceTimersByTime(2000);
    expect(deliver.mock.calls.map((c) => c[0].map((n: ChangeNotice) => n.id))).toEqual([[2], [3]]);
    jest.advanceTimersByTime(57000);
    expect(deliver.mock.calls.map((c) => c[0].map((n: ChangeNotice) => n.id))).toEqual([[2], [3], [1]]);
  });

  it('merges notices that arrive inside a window and does not restart it', () => {
    const { deliver, random, batcher } = setup(0.5);
    batcher.add([notice({ id: 1 })]);
    jest.advanceTimersByTime(1000);
    batcher.add([notice({ id: 2 })]);
    batcher.add([notice({ id: 3 })]);
    expect(random).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(500);
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(deliver.mock.calls[0][0].map((n: ChangeNotice) => n.id)).toEqual([1, 2, 3]);
  });

  it('opens a new window after the previous one closed', () => {
    const { deliver, random, batcher } = setup(0.5);
    batcher.add([notice({ id: 1 })]);
    jest.advanceTimersByTime(1500);
    batcher.add([notice({ id: 2 })]);
    expect(random).toHaveBeenCalledTimes(2);
    jest.advanceTimersByTime(1500);
    expect(deliver).toHaveBeenCalledTimes(2);
    expect(deliver.mock.calls[1][0].map((n: ChangeNotice) => n.id)).toEqual([2]);
  });

  it('keeps separate windows for different spreads, so a wide notice does not hold back a quick one', () => {
    const { deliver, batcher } = setup(0.5);
    batcher.add([
      notice({ module: 'feed', entity: '*', id: null, action: 'changed', spread: 30 }),
      notice({ module: 'exit_pass', entity: '*', id: null, action: 'changed', spread: 3 }),
    ]);
    jest.advanceTimersByTime(1500);
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(deliver.mock.calls[0][0].map((n: ChangeNotice) => n.module)).toEqual(['exit_pass']);
    jest.advanceTimersByTime(13500);
    expect(deliver).toHaveBeenCalledTimes(2);
    expect(deliver.mock.calls[1][0].map((n: ChangeNotice) => n.module)).toEqual(['feed']);
  });
});

describe('duplicates', () => {
  it('removes duplicates by module + entity + id and keeps the newest version', () => {
    const { deliver, batcher } = setup(0);
    batcher.add([
      notice({ id: 1, action: 'created', version: 10 }),
      notice({ id: 2, version: 10 }),
      notice({ id: 1, action: 'approved', version: 11 }),
      notice({ id: 1, action: 'late', version: 9 }),
    ]);
    jest.advanceTimersByTime(0);
    const list: ChangeNotice[] = deliver.mock.calls[0][0];
    expect(list.map((n) => [n.id, n.action, n.version])).toEqual([
      [1, 'approved', 11],
      [2, 'created', 10],
    ]);
  });

  it('lets the later arrival win when two notices carry the same version', () => {
    const { deliver, batcher } = setup(0);
    batcher.add([notice({ id: 1, action: 'updated', version: 10 }), notice({ id: 1, action: 'deleted', version: 10 })]);
    jest.advanceTimersByTime(0);
    expect(deliver.mock.calls[0][0].map((n: ChangeNotice) => n.action)).toEqual(['deleted']);
  });

  it('treats null ids and different entities as different records', () => {
    const { deliver, batcher } = setup(0);
    batcher.add([notice({ id: null }), notice({ id: 1 }), notice({ id: '1', entity: 'other' })]);
    jest.advanceTimersByTime(0);
    expect(deliver.mock.calls[0][0]).toHaveLength(3);
  });

  it('merges id 5 and "5" into one record', () => {
    const { deliver, batcher } = setup(0);
    batcher.add([notice({ id: 5 }), notice({ id: '5', version: 11 })]);
    jest.advanceTimersByTime(0);
    expect(deliver.mock.calls[0][0]).toHaveLength(1);
  });
});

describe('cancel', () => {
  it('drops waiting notices without delivering them', () => {
    const { deliver, batcher } = setup(0.5);
    batcher.add([notice({ spread: 3 }), notice({ spread: 30, id: 2 })]);
    expect(batcher.pending).toBe(2);
    batcher.cancel();
    expect(batcher.pending).toBe(0);
    jest.advanceTimersByTime(60000);
    expect(deliver).not.toHaveBeenCalled();
  });
});
