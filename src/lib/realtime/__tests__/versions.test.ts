import { SEEN_MEMORY, createVersionTracker, normaliseSpread } from '../versions';
import type { ChangeNotice } from '../types';

const notice = (over: Partial<ChangeNotice> = {}): ChangeNotice => ({
  module: 'exit_pass',
  entity: 'pass',
  id: 1,
  action: 'created',
  version: 10,
  spread: 3,
  ...over,
});

describe('accept', () => {
  it('accepts a first notice and remembers the highest version per module', () => {
    const tracker = createVersionTracker();
    expect(tracker.accept(notice({ version: 10 }))).toBe(true);
    expect(tracker.lastVersion.get('exit_pass')).toBe(10);
    expect(tracker.accept(notice({ id: 2, version: 12 }))).toBe(true);
    expect(tracker.lastVersion.get('exit_pass')).toBe(12);
  });

  it('drops only the very same notice (module, entity, id, action, version)', () => {
    const tracker = createVersionTracker();
    expect(tracker.accept(notice())).toBe(true);
    expect(tracker.accept(notice())).toBe(false);
    // Every one of these differs in one field, so each is a new notice.
    expect(tracker.accept(notice({ module: 'feed' }))).toBe(true);
    expect(tracker.accept(notice({ entity: 'comment' }))).toBe(true);
    expect(tracker.accept(notice({ id: 2 }))).toBe(true);
    expect(tracker.accept(notice({ id: null }))).toBe(true);
    expect(tracker.accept(notice({ action: 'approved' }))).toBe(true);
    expect(tracker.accept(notice({ version: 11 }))).toBe(true);
  });

  it('accepts two different notices that carry the SAME version', () => {
    const tracker = createVersionTracker();
    expect(tracker.accept(notice({ id: 1, version: 20 }))).toBe(true);
    expect(tracker.accept(notice({ id: 2, version: 20 }))).toBe(true);
    expect(tracker.accept(notice({ id: 1, action: 'approved', version: 20 }))).toBe(true);
  });

  it('accepts a notice with a lower version than the module has seen, and keeps the highest', () => {
    const tracker = createVersionTracker();
    tracker.accept(notice({ id: 1, version: 30 }));
    expect(tracker.accept(notice({ id: 2, version: 25 }))).toBe(true);
    expect(tracker.lastVersion.get('exit_pass')).toBe(30);
  });

  it('treats the id 7 and the id "7" as the same record', () => {
    const tracker = createVersionTracker();
    expect(tracker.accept(notice({ id: 7 }))).toBe(true);
    expect(tracker.accept(notice({ id: '7' }))).toBe(false);
  });

  it('remembers the last 200 notices and forgets older ones', () => {
    expect(SEEN_MEMORY).toBe(200);
    const tracker = createVersionTracker();
    for (let id = 1; id <= 201; id += 1) expect(tracker.accept(notice({ id, version: id }))).toBe(true);
    // Notice 1 fell out of the memory: it is new again. Notice 201 is still remembered.
    expect(tracker.accept(notice({ id: 201, version: 201 }))).toBe(false);
    expect(tracker.accept(notice({ id: 1, version: 1 }))).toBe(true);
  });

  it('does not accept a notice without a usable version', () => {
    const tracker = createVersionTracker();
    expect(tracker.accept(notice({ version: Number.NaN }))).toBe(false);
    expect(tracker.lastVersion.size).toBe(0);
  });
});

describe('applyPulse', () => {
  it('makes one synthetic notice for a module above lastVersion', () => {
    const tracker = createVersionTracker();
    tracker.accept(notice({ module: 'exit_pass', version: 10 }));
    const out = tracker.applyPulse({ versions: { exit_pass: 14 }, wide: [] });
    expect(out).toEqual([{ module: 'exit_pass', entity: '*', id: null, action: 'changed', version: 14, spread: 3 }]);
    expect(tracker.lastVersion.get('exit_pass')).toBe(14);
  });

  it('gives a wide module a spread of 30 and the others 3', () => {
    const tracker = createVersionTracker();
    const out = tracker.applyPulse({ versions: { feed: 5, exit_pass: 7 }, wide: ['feed'] });
    expect(out.find((n) => n.module === 'feed')?.spread).toBe(30);
    expect(out.find((n) => n.module === 'exit_pass')?.spread).toBe(3);
  });

  it('produces nothing for equal or lower values', () => {
    const tracker = createVersionTracker();
    tracker.accept(notice({ module: 'feed', version: 9 }));
    expect(tracker.applyPulse({ versions: { feed: 9 }, wide: [] })).toEqual([]);
    expect(tracker.applyPulse({ versions: { feed: 4 }, wide: [] })).toEqual([]);
    expect(tracker.lastVersion.get('feed')).toBe(9);
  });

  it('answers the same pulse only once', () => {
    const tracker = createVersionTracker();
    expect(tracker.applyPulse({ versions: { feed: 9 }, wide: [] })).toHaveLength(1);
    expect(tracker.applyPulse({ versions: { feed: 9 }, wide: [] })).toEqual([]);
  });

  it('counts a module the app has never seen as above zero', () => {
    const tracker = createVersionTracker();
    expect(tracker.applyPulse({ versions: { task: 1 }, wide: [] })).toHaveLength(1);
    expect(tracker.applyPulse({ versions: { event: 0 }, wide: [] })).toEqual([]);
  });

  it('is not fooled by a socket notice that already told the app about that version', () => {
    const tracker = createVersionTracker();
    tracker.accept(notice({ module: 'feed', version: 12 }));
    expect(tracker.applyPulse({ versions: { feed: 12 }, wide: ['feed'] })).toEqual([]);
  });

  it('tolerates the shapes PHP and sloppy servers produce', () => {
    const tracker = createVersionTracker();
    // PHP encodes an empty array as [] and not as {}.
    expect(tracker.applyPulse({ versions: [] as unknown as Record<string, number>, wide: [] })).toEqual([]);
    expect(tracker.applyPulse({ versions: null as unknown as Record<string, number>, wide: [] })).toEqual([]);
    const out = tracker.applyPulse({
      versions: { a: '15' as unknown as number, b: 'x' as unknown as number, c: Number.NaN, d: 3 },
      wide: undefined as unknown as string[],
    });
    expect(out.map((n) => [n.module, n.version])).toEqual([
      ['a', 15],
      ['d', 3],
    ]);
  });
});

describe('reset', () => {
  it('forgets versions and seen notices', () => {
    const tracker = createVersionTracker();
    tracker.accept(notice());
    tracker.reset();
    expect(tracker.lastVersion.size).toBe(0);
    expect(tracker.accept(notice())).toBe(true);
  });
});

describe('normaliseSpread', () => {
  it('clamps to 1-60 seconds and defaults to 3', () => {
    expect(normaliseSpread(10)).toBe(10);
    expect(normaliseSpread(0)).toBe(1);
    expect(normaliseSpread(-5)).toBe(1);
    expect(normaliseSpread(0.2)).toBe(1);
    expect(normaliseSpread(500)).toBe(60);
    expect(normaliseSpread(undefined)).toBe(3);
    expect(normaliseSpread(null)).toBe(3);
    expect(normaliseSpread(Number.NaN)).toBe(3);
    expect(normaliseSpread('30')).toBe(30);
    expect(normaliseSpread('soon')).toBe(3);
  });
});
