import { QueryClient } from '@tanstack/react-query';

import type { OutboxEntry } from '@/lib/outbox';

import { capture, findInLists, patchPass, prependMine, putPass, removePass, restore } from '../cache';
import { bindExitPassClient, createHandler, deleteHandler, resetOutboxState } from '../outbox';
import { passDetailKey, passListKey } from '../keys';
import { parsePass } from '../schemas';
import type { ExitPass } from '../types';
import { rawPass } from '../testing/portal';

const pass = (id: number, overrides: Record<string, unknown> = {}) => parsePass(rawPass({ id, ...overrides })) as ExitPass;

function seed(client: QueryClient, key: ReturnType<typeof passListKey>, rows: ExitPass[]) {
  client.setQueryData(key, { pages: [{ data: rows, meta: {} }], pageParams: [undefined] });
}
const rowsOf = (client: QueryClient, key: ReturnType<typeof passListKey>) =>
  (client.getQueryData(key) as { pages: { data: ExitPass[] }[] }).pages.flatMap((page) => page.data);

const MINE = passListKey({ scope: 'mine' });
const ALL = passListKey({ scope: 'all', q: 'x' });

let client: QueryClient;
beforeEach(() => {
  client = new QueryClient();
  seed(client, MINE, [pass(1), pass(2)]);
  seed(client, ALL, [pass(2), pass(3)]);
  client.setQueryData(passDetailKey(2), { data: pass(2), meta: {} });
});
afterEach(() => {
  client.clear();
  resetOutboxState();
});

describe('the cached passes', () => {
  it('takes a withdrawn pass out of every list, and leaves the other passes and the detail alone', () => {
    removePass(client, 2);
    expect(rowsOf(client, MINE).map((row) => row.id)).toEqual([1]);
    expect(rowsOf(client, ALL).map((row) => row.id)).toEqual([3]);
    expect(client.getQueryData(passDetailKey(2))).toBeDefined();
  });

  it('puts everything back from a capture, so a refused withdrawal leaves no trace', () => {
    const before = capture(client, 2);
    removePass(client, 2);
    patchPass(client, 2, { destination: 'Elsewhere' });
    restore(client, before);
    expect(rowsOf(client, MINE).map((row) => row.id)).toEqual([1, 2]);
    expect(rowsOf(client, ALL).map((row) => row.id)).toEqual([2, 3]);
    expect(rowsOf(client, MINE)[1].destination).toBe('Test Atoll');
    expect((client.getQueryData(passDetailKey(2)) as { data: ExitPass }).data.destination).toBe('Test Atoll');
  });

  it('shows an edit in every list and in the detail at once', () => {
    patchPass(client, 2, { destination: 'Elsewhere', return_date: '2026-11-30' });
    expect(rowsOf(client, MINE)[1]).toMatchObject({ id: 2, destination: 'Elsewhere', return_date: '2026-11-30' });
    expect(rowsOf(client, ALL)[0]).toMatchObject({ id: 2, destination: 'Elsewhere' });
    expect((client.getQueryData(passDetailKey(2)) as { data: ExitPass }).data.destination).toBe('Elsewhere');
    expect(rowsOf(client, MINE)[0].destination).toBe('Test Atoll');
  });

  it('keeps the age of a list it edits, so an edit does not make it look freshly fetched', () => {
    const query = client.getQueryCache().find({ queryKey: MINE });
    const age = query?.state.dataUpdatedAt;
    patchPass(client, 1, { destination: 'Elsewhere' });
    expect(client.getQueryCache().find({ queryKey: MINE })?.state.dataUpdatedAt).toBe(age);
  });

  it('puts the answer of an edit over the row and into the detail', () => {
    putPass(client, pass(2, { destination: 'From the server', stage: 'hr_pending' }));
    expect(rowsOf(client, MINE)[1]).toMatchObject({ destination: 'From the server', stage: 'hr_pending' });
    expect((client.getQueryData(passDetailKey(2)) as { data: ExitPass }).data.stage).toBe('hr_pending');
  });

  it('puts a new pass at the top of the person\'s own list only, once', () => {
    prependMine(client, pass(9));
    prependMine(client, pass(9));
    expect(rowsOf(client, MINE).map((row) => row.id)).toEqual([9, 1, 2]);
    expect(rowsOf(client, ALL).map((row) => row.id)).toEqual([2, 3]);
  });

  it('finds a pass in a list that was loaded, for a detail that opens at once', () => {
    expect(findInLists(client, 3)?.id).toBe(3);
    expect(findInLists(client, 99)).toBeUndefined();
  });

  it('ignores a cache entry that is not a list', () => {
    client.setQueryData(passListKey({ scope: 'mine', odd: true }), 'not a list');
    expect(() => removePass(client, 1)).not.toThrow();
    expect(() => patchPass(client, 1, { destination: 'x' })).not.toThrow();
    expect(findInLists(client, 3)).toBeDefined();
  });
});

describe('the answers of the outbox', () => {
  const entry = (fields: Partial<OutboxEntry>) => ({ id: 'entry-1', module: 'exit_pass', ...fields }) as OutboxEntry;

  it('puts a pass the person made for themselves at the top of their own list', () => {
    bindExitPassClient(client);
    createHandler.onDone?.(entry({ kind: 'create', method: 'POST', path: '/exit-passes', body: { destination: 'Test Atoll' } }), rawPass({ id: 9 }));
    expect(rowsOf(client, MINE).map((row) => row.id)).toEqual([9, 1, 2]);
  });

  it("never puts a pass made for somebody else (the For row) into the maker's own list", () => {
    bindExitPassClient(client);
    const made = rawPass({ id: 9, person: { ...rawPass().person, staff_id: 'TEST0009', name: 'Test Colleague' } });
    createHandler.onDone?.(
      entry({ kind: 'create', method: 'POST', path: '/exit-passes', body: { destination: 'Test Atoll', for_staff_id: 'TEST0009' } }),
      made,
    );
    expect(rowsOf(client, MINE).map((row) => row.id)).toEqual([1, 2]);
    // Its detail is still known, so opening it from the result shows it at once.
    expect(client.getQueryData(passDetailKey(9))).toBeDefined();
  });

  it('takes the detail of a withdrawn pass out of the cache once the server has deleted it', () => {
    bindExitPassClient(client);
    deleteHandler.onDone?.(entry({ kind: 'delete', method: 'DELETE', path: '/exit-passes/2' }), null);
    expect(client.getQueryData(passDetailKey(2))).toBeUndefined();
  });
});
