/**
 * The autosave (outbox.ts) without a screen: the one-second wait, the coalescing into one waiting entry per sheet, what each answer of
 * the server does, and what is left of a sheet's edits. A small stand-in for the outbox keeps the entries in a list.
 */
import { QueryClient } from '@tanstack/react-query';

import { setOutbox, type EnqueueInput, type Outbox, type OutboxEntry } from '@/lib/outbox';
import { toast } from '@/ui';

import {
  AUTOSAVE_DELAY_MS,
  FIX_ENTRIES_MESSAGE,
  NOT_SAVED_MESSAGE,
  SHEET_SAVE_KIND,
  bindAttendanceClient,
  clearSheetLock,
  flushSheetEdits,
  getSheetDraft,
  hasDraftErrors,
  hasUnsavedEdits,
  queueSheetChanges,
  resetAttendanceOutboxState,
  saveStateOf,
  settleSheetEdits,
  sheetSaveHandler,
} from '../outbox';
import { sheetKey } from '../keys';
import { parseSheet, type Sheet } from '../schemas';
import { applyChanges, type DayInput } from '../sheets/diff';
import { rawSheet } from '../sheets/testing/portal';

jest.mock('@/ui', () => ({ ...jest.requireActual('@/ui'), toast: jest.fn() }));

const SAT = '2026-11-21';
const SUN = '2026-11-22';
const day = (type: string, shift1_in: string | null = null): DayInput => ({
  day_type: type,
  shift1_in,
  shift1_out: null,
  break_in: null,
  break_out: null,
  shift2_in: null,
  shift2_out: null,
  ot_start: null,
  ot_end: null,
  ot_hours: null,
});

interface Fake {
  outbox: Outbox;
  entries: OutboxEntry[];
  enqueue: jest.Mock;
  cancel: jest.Mock;
}

/**
 * An outbox that keeps entries in a list. `attempts` of an entry says whether a request has gone out for it. Like the real one, it
 * never sends here (as offline), and cancelling an entry that was never tried takes the entries that depend on it with it.
 */
function fakeOutbox(): Fake {
  const entries: OutboxEntry[] = [];
  let next = 0;
  const enqueue = jest.fn(async (input: EnqueueInput) => {
    const id = `entry-${(next += 1)}`;
    entries.push({
      id,
      userId: 'user-1',
      module: input.module,
      kind: input.kind,
      method: input.method,
      path: input.path,
      body: input.body ?? null,
      files: [],
      dependsOn: input.dependsOn ?? null,
      notBefore: null,
      createdAt: next,
      attempts: 0,
      nextAt: null,
      state: 'pending',
      lastError: null,
    });
    return id;
  });
  const cancel = jest.fn(async (id: string) => {
    const index = entries.findIndex((entry) => entry.id === id);
    if (index < 0 || entries[index].attempts > 0) return false;
    const doomed = new Set<string>([id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const entry of entries) {
        if (entry.dependsOn && doomed.has(entry.dependsOn) && !doomed.has(entry.id)) {
          doomed.add(entry.id);
          grew = true;
        }
      }
    }
    for (let at = entries.length - 1; at >= 0; at -= 1) if (doomed.has(entries[at].id)) entries.splice(at, 1);
    return true;
  });
  const outbox = {
    enqueue,
    cancel,
    list: jest.fn(async (filter: { kind?: string; module?: string; states?: string[] } = {}) =>
      entries.filter((entry) => (filter.kind === undefined || entry.kind === filter.kind) && (filter.states === undefined || filter.states.includes(entry.state))),
    ),
    flush: jest.fn(async () => undefined),
  } as unknown as Outbox;
  return { outbox, entries, enqueue, cancel };
}

let fake: Fake;
const toasted = toast as unknown as jest.Mock;

beforeEach(() => {
  jest.useFakeTimers();
  resetAttendanceOutboxState();
  fake = fakeOutbox();
  setOutbox(fake.outbox);
  toasted.mockClear();
});
afterEach(() => {
  resetAttendanceOutboxState();
  setOutbox(null);
  jest.useRealTimers();
});

describe('the second of waiting', () => {
  it('holds a change for one second and then hands it to the outbox as a PATCH of that sheet', async () => {
    queueSheetChanges(301, { days: { [SAT]: day('AL') } });
    expect(hasUnsavedEdits(301)).toBe(true);
    await jest.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS - 1);
    expect(fake.enqueue).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(fake.enqueue).toHaveBeenCalledTimes(1);
    expect(fake.enqueue.mock.calls[0][0]).toEqual({
      module: 'attendance',
      kind: SHEET_SAVE_KIND,
      method: 'PATCH',
      path: '/attendance-sheets/301',
      body: { days: { [SAT]: day('AL') } },
    });
  });

  it('starts the second again with every change, and sends them together', async () => {
    queueSheetChanges(301, { days: { [SAT]: day('AL') } });
    await jest.advanceTimersByTimeAsync(800);
    queueSheetChanges(301, { days: { [SUN]: day('PH') } });
    await jest.advanceTimersByTimeAsync(800);
    expect(fake.enqueue).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(200);
    expect(fake.enqueue).toHaveBeenCalledTimes(1);
    expect(fake.enqueue.mock.calls[0][0].body).toEqual({ days: { [SAT]: day('AL'), [SUN]: day('PH') } });
  });

  it('sends nothing for a change that changes nothing', async () => {
    queueSheetChanges(301, {});
    queueSheetChanges(301, { usual: {}, days: {} });
    await jest.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(fake.enqueue).not.toHaveBeenCalled();
    expect(hasUnsavedEdits(301)).toBe(false);
  });

  it('keeps the sheets apart', async () => {
    queueSheetChanges(301, { days: { [SAT]: day('AL') } });
    queueSheetChanges(302, { days: { [SAT]: day('SL') } });
    await jest.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(fake.enqueue.mock.calls.map((call) => [call[0].path, call[0].body.days[SAT].day_type]).sort()).toEqual([
      ['/attendance-sheets/301', 'AL'],
      ['/attendance-sheets/302', 'SL'],
    ]);
  });

  it('can be sent at once (the screen is left)', async () => {
    queueSheetChanges(301, { usual: { shift1_in: '08:30' } });
    await flushSheetEdits(301);
    expect(fake.enqueue).toHaveBeenCalledTimes(1);
    // The second that was waiting does not send it again.
    await jest.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(fake.enqueue).toHaveBeenCalledTimes(1);
  });

  it('says so, and keeps the changes, when the outbox cannot save them', async () => {
    fake.enqueue.mockRejectedValueOnce(new Error('disk full'));
    queueSheetChanges(301, { days: { [SAT]: day('AL') } });
    await flushSheetEdits(301);
    expect(toasted).toHaveBeenCalledWith({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    expect(getSheetDraft(301).changes).toEqual({ days: { [SAT]: day('AL') } });
    expect(getSheetDraft(301).queued).toEqual([]);
  });
});

describe('one waiting entry per sheet', () => {
  it('folds an entry that was never tried into the new one, and cancels it', async () => {
    queueSheetChanges(301, { days: { [SAT]: day('AL') } });
    await flushSheetEdits(301);
    queueSheetChanges(301, { days: { [SUN]: day('PH') } });
    await flushSheetEdits(301);
    queueSheetChanges(301, { days: { [SAT]: day('SL') } });
    await flushSheetEdits(301);

    expect(fake.entries).toHaveLength(1);
    expect(fake.entries[0].body).toEqual({ days: { [SAT]: day('SL'), [SUN]: day('PH') } });
    expect(fake.cancel).toHaveBeenCalledTimes(2);
    expect(getSheetDraft(301).queued).toHaveLength(1);
  });

  it('leaves an entry that is already out alone: the new one goes after it with only the new changes folded in', async () => {
    queueSheetChanges(301, { days: { [SAT]: day('AL') } });
    await flushSheetEdits(301);
    fake.entries[0].attempts = 1; // a request has gone out
    queueSheetChanges(301, { days: { [SUN]: day('PH') } });
    await flushSheetEdits(301);

    expect(fake.entries).toHaveLength(2);
    expect(fake.entries[0].body).toEqual({ days: { [SAT]: day('AL') } });
    expect(fake.entries[1].body).toEqual({ days: { [SUN]: day('PH') } });
    expect(fake.cancel).not.toHaveBeenCalled();
  });

  it('does not fold entries of another sheet or another kind', async () => {
    fake.entries.push({ ...fakeEntry('other', '/attendance-sheets/302', { days: { [SAT]: day('AL') } }) });
    fake.entries.push({ ...fakeEntry('approve', '/attendance-sheets/301', null, 'sheet.other') });
    queueSheetChanges(301, { days: { [SUN]: day('PH') } });
    await flushSheetEdits(301);
    const mine = fake.entries.find((entry) => entry.id.startsWith('entry-'));
    expect(mine?.body).toEqual({ days: { [SUN]: day('PH') } });
    expect(fake.entries).toHaveLength(3);
  });
});

describe('a usual change and a day put back to the old usual time', () => {
  // The server treats a day equal to the usual pattern the sheet had before a PATCH as untouched, so the day follows the new usual
  // times (AttendanceSheetBuilder::save). Such a day must never travel in the same PATCH as the usual change, or what the person
  // typed for it is lost. Nothing is ever tried here (as offline), so every entry can still be folded.
  const BACK_TO_NINE = { ...day('work'), shift1_in: '09:00', shift1_out: '18:00' }; // what an untouched Saturday holds under rawSheet()
  const rowOf = (sheet: Sheet, date: string) => sheet.rows.find((row) => row.date === date);

  /** Binds a query client that holds the server's sheet, as the screen that shows the sheet does. */
  function showingTheSheet(): QueryClient {
    const client = new QueryClient();
    bindAttendanceClient(client);
    client.setQueryData(sheetKey(301), { data: rawSheet({ id: 301 }), meta: {} });
    return client;
  }
  /** The sheet as the screen shows it: the server's, with the waiting bodies laid over it in order. */
  function view(): Sheet {
    return getSheetDraft(301).queued.reduce((sheet, item) => applyChanges(sheet, item.changes), parseSheet(rawSheet({ id: 301 })) as Sheet);
  }

  it('goes as two entries, the usual change first and the day after it, and the sheet keeps 09:00', async () => {
    const client = showingTheSheet();
    // The usual start moves to 08:30, and Saturday, never changed by hand, follows.
    queueSheetChanges(301, { usual: { shift1_in: '08:30' } });
    await flushSheetEdits(301);
    // Saturday is put back to 09:00.
    queueSheetChanges(301, { days: { [SAT]: BACK_TO_NINE } });
    await jest.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);

    expect(fake.entries.map((entry) => [entry.path, entry.method, entry.body])).toEqual([
      ['/attendance-sheets/301', 'PATCH', { usual: { shift1_in: '08:30' } }],
      ['/attendance-sheets/301', 'PATCH', { days: { [SAT]: BACK_TO_NINE } }],
    ]);
    expect(fake.entries[0].dependsOn).toBeNull();
    expect(fake.entries[1].dependsOn).toBe(fake.entries[0].id);
    expect(fake.entries[1].createdAt).toBeGreaterThanOrEqual(fake.entries[0].createdAt);
    // The entry that waited from the first change is gone (it was folded in), and nothing is left typed.
    expect(fake.cancel).toHaveBeenCalledTimes(1);
    expect(fake.cancel).toHaveBeenCalledWith('entry-1');
    expect(getSheetDraft(301).changes).toEqual({});
    expect(getSheetDraft(301).queued.map((item) => item.id)).toEqual(['entry-2', 'entry-3']);

    const shown = view();
    expect(rowOf(shown, SAT)).toMatchObject({ times: expect.objectContaining({ shift1_in: '09:00', shift1_out: '18:00' }), edited: true });
    expect(rowOf(shown, SUN)).toMatchObject({ times: expect.objectContaining({ shift1_in: '08:30' }), edited: false });
    expect(shown.usual.shift1_in).toBe('08:30');
    client.clear();
  });

  it('stays one entry when no day is equal to the usual times the sheet has now', async () => {
    const client = showingTheSheet();
    queueSheetChanges(301, { usual: { shift1_in: '08:30' } });
    await flushSheetEdits(301);
    queueSheetChanges(301, { days: { [SAT]: day('AL') } });
    await flushSheetEdits(301);
    expect(fake.entries).toHaveLength(1);
    expect(fake.entries[0].body).toEqual({ usual: { shift1_in: '08:30' }, days: { [SAT]: day('AL') } });
    expect(fake.entries[0].dependsOn).toBeNull();
    client.clear();
  });

  it('sends them apart when it cannot see the sheet (no screen holds it), since nothing can be told equal', async () => {
    queueSheetChanges(301, { usual: { shift1_in: '08:30' }, days: { [SAT]: day('AL') } });
    await flushSheetEdits(301);
    expect(fake.entries.map((entry) => entry.body)).toEqual([{ usual: { shift1_in: '08:30' } }, { days: { [SAT]: day('AL') } }]);
    expect(fake.entries[1].dependsOn).toBe(fake.entries[0].id);
  });

  it('keeps the two apart when the usual times change again while both still wait', async () => {
    const client = showingTheSheet();
    queueSheetChanges(301, { usual: { shift1_in: '08:30' } });
    await flushSheetEdits(301);
    queueSheetChanges(301, { days: { [SAT]: BACK_TO_NINE } });
    await flushSheetEdits(301);
    queueSheetChanges(301, { usual: { shift1_out: '17:30' } });
    await flushSheetEdits(301);

    expect(fake.entries.map((entry) => entry.body)).toEqual([
      { usual: { shift1_in: '08:30', shift1_out: '17:30' } },
      { days: { [SAT]: BACK_TO_NINE } },
    ]);
    expect(fake.entries[1].dependsOn).toBe(fake.entries[0].id);
    expect(getSheetDraft(301).queued).toHaveLength(2);
    expect(rowOf(view(), SAT)).toMatchObject({ times: expect.objectContaining({ shift1_in: '09:00' }), edited: true });
    client.clear();
  });

/** What the outbox answers the entry it marks dead because the entry it waited for died. */
  const refusedDependency = (reason: string) => ({
    code: 'dependency_failed',
    message: 'An earlier change this one depends on was refused.',
    reason,
  });

  it('keeps what the day entry held beside the complaint when the usual change is refused for what is in it, and says it once', async () => {
    const client = showingTheSheet();
    queueSheetChanges(301, { usual: { shift1_in: '08:30' } });
    await flushSheetEdits(301);
    queueSheetChanges(301, { days: { [SAT]: BACK_TO_NINE } });
    await flushSheetEdits(301);
    const [usualEntry, dayEntry] = getSheetDraft(301).queued;

    // The outbox refuses the entry that waited first, then marks the day entry dead with this error.
    await sheetSaveHandler.onRejected?.(
      { ...fakeEntry(usualEntry.id, '/attendance-sheets/301', usualEntry.changes) },
      { status: 422, code: 'validation_failed', fields: { 'usual.shift1_in': ['Use a 24-hour time like 09:00.'] } },
    );
    await sheetSaveHandler.onRejected?.({ ...fakeEntry(dayEntry.id, '/attendance-sheets/301', dayEntry.changes), state: 'dead' }, refusedDependency(usualEntry.id));

    // The day was never judged: it waits with the usual change until that is fixed, and one sentence was said.
    expect(getSheetDraft(301)).toMatchObject({ queued: [], errors: { 'usual.shift1_in': 'Use a 24-hour time like 09:00.' }, locked: false });
    expect(getSheetDraft(301).changes).toEqual({ usual: { shift1_in: '08:30' }, days: { [SAT]: BACK_TO_NINE } });
    expect(toasted).toHaveBeenCalledTimes(1);
    expect(toasted).toHaveBeenCalledWith({ message: FIX_ENTRIES_MESSAGE, tone: 'danger' });
    client.clear();
  });

  it('drops the day entry with the usual change, and says the server\'s sentence once, when that is refused for good', async () => {
    const client = showingTheSheet();
    queueSheetChanges(301, { usual: { shift1_in: '08:30' } });
    await flushSheetEdits(301);
    queueSheetChanges(301, { days: { [SAT]: BACK_TO_NINE } });
    await flushSheetEdits(301);
    const [usualEntry, dayEntry] = getSheetDraft(301).queued;

    await sheetSaveHandler.onRejected?.(
      { ...fakeEntry(usualEntry.id, '/attendance-sheets/301', usualEntry.changes) },
      { status: 403, code: 'forbidden', message: "You can't change this sheet." },
    );
    await sheetSaveHandler.onRejected?.({ ...fakeEntry(dayEntry.id, '/attendance-sheets/301', dayEntry.changes), state: 'dead' }, refusedDependency(usualEntry.id));

    expect(getSheetDraft(301)).toMatchObject({ changes: {}, queued: [], errors: {}, locked: false });
    expect(toasted).toHaveBeenCalledTimes(1);
    expect(toasted).toHaveBeenCalledWith({ message: "You can't change this sheet.", tone: 'danger' });
    client.clear();
  });
});

function fakeEntry(id: string, path: string, body: unknown, kind = SHEET_SAVE_KIND): OutboxEntry {
  return {
    id,
    userId: 'user-1',
    module: 'attendance',
    kind,
    method: 'PATCH',
    path,
    body,
    files: [],
    dependsOn: null,
    notBefore: null,
    createdAt: 0,
    attempts: 0,
    nextAt: null,
    state: 'pending',
    lastError: null,
  };
}

describe('what the server says', () => {
  const entry = (body: unknown) => fakeEntry('entry-9', '/attendance-sheets/301', body);

  it('puts the saved sheet into the cache when it accepts (the server\'s sheet wins), and forgets the queued body', async () => {
    const client = new QueryClient();
    bindAttendanceClient(client);
    queueSheetChanges(301, { days: { [SAT]: day('AL') } });
    await flushSheetEdits(301);
    const id = getSheetDraft(301).queued[0].id;
    sheetSaveHandler.onDone?.({ ...entry({ days: { [SAT]: day('AL') } }), id }, { sheet: rawSheet({ id: 301, name: 'Test Saved' }) });
    expect(client.getQueryData(['attendance', 'detail', 301])).toMatchObject({ data: { id: 301, name: 'Test Saved' }, meta: {} });
    expect(getSheetDraft(301).queued).toEqual([]);
    expect(hasUnsavedEdits(301)).toBe(false);
    client.clear();
  });

  it('keeps a body the server refused for what is in it (422), marked by field, and does not send it again by itself', async () => {
    queueSheetChanges(301, { days: { [SAT]: day('work', '25:00'), [SUN]: day('AL') } });
    await flushSheetEdits(301);
    const queuedId = getSheetDraft(301).queued[0].id;
    await sheetSaveHandler.onRejected?.(
      { ...entry({ days: { [SAT]: day('work', '25:00'), [SUN]: day('AL') } }), id: queuedId },
      { status: 422, code: 'validation_failed', fields: { [`days.${SAT}.shift1_in`]: ['Use a 24-hour time like 09:00.'] } },
    );
    const draft = getSheetDraft(301);
    expect(draft.errors).toEqual({ [`days.${SAT}.shift1_in`]: 'Use a 24-hour time like 09:00.' });
    expect(Object.keys(draft.changes.days ?? {}).sort()).toEqual([SAT, SUN]);
    expect(draft.queued).toEqual([]);
    expect(hasDraftErrors(301)).toBe(true);
    expect(toasted).toHaveBeenCalledWith({ message: FIX_ENTRIES_MESSAGE, tone: 'danger' });

    // Nothing is sent while it is wrong, even when the screen is left.
    fake.enqueue.mockClear();
    await flushSheetEdits(301);
    await jest.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(fake.enqueue).not.toHaveBeenCalled();
    expect(saveStateOf(draft, true)).toBe('errors');
  });

  it('clears the complaint about the fields a person changes, and then sends the whole body again', async () => {
    queueSheetChanges(301, { days: { [SAT]: day('work', '25:00'), [SUN]: day('AL') } });
    await flushSheetEdits(301);
    await sheetSaveHandler.onRejected?.(
      { ...entry({ days: { [SAT]: day('work', '25:00'), [SUN]: day('AL') } }), id: getSheetDraft(301).queued[0].id },
      { status: 422, fields: { [`days.${SAT}.shift1_in`]: ['Use a 24-hour time like 09:00.'] } },
    );
    fake.enqueue.mockClear();

    queueSheetChanges(301, { days: { [SAT]: day('work', '08:00') } });
    expect(hasDraftErrors(301)).toBe(false);
    await jest.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(fake.enqueue).toHaveBeenCalledTimes(1);
    expect(fake.enqueue.mock.calls[0][0].body).toEqual({ days: { [SAT]: day('work', '08:00'), [SUN]: day('AL') } });
  });

  it('drops the changes and locks the sheet when it is not a draft any more (409 not_draft)', async () => {
    queueSheetChanges(301, { days: { [SAT]: day('AL') } });
    await flushSheetEdits(301);
    queueSheetChanges(301, { days: { [SUN]: day('PH') } });
    await sheetSaveHandler.onRejected?.(
      { ...entry({ days: { [SAT]: day('AL') } }), id: getSheetDraft(301).queued[0].id },
      { status: 409, code: 'conflict', reason: 'not_draft', message: 'This sheet is not a draft any more.' },
    );
    const draft = getSheetDraft(301);
    expect(draft).toMatchObject({ changes: {}, queued: [], errors: {}, locked: true });
    // The second that was running for the dropped changes does not send anything.
    fake.enqueue.mockClear();
    await jest.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(fake.enqueue).not.toHaveBeenCalled();

    clearSheetLock(301);
    expect(getSheetDraft(301).locked).toBe(false);
  });

  it('drops the changes and shows the server\'s sentence for any other refusal', async () => {
    queueSheetChanges(301, { days: { [SAT]: day('AL') } });
    await flushSheetEdits(301);
    await sheetSaveHandler.onRejected?.(
      { ...entry({ days: { [SAT]: day('AL') } }), id: getSheetDraft(301).queued[0].id },
      { status: 403, code: 'forbidden', message: "You can't change this sheet." },
    );
    expect(toasted).toHaveBeenCalledWith({ message: "You can't change this sheet.", tone: 'danger' });
    expect(getSheetDraft(301)).toMatchObject({ changes: {}, queued: [], errors: {}, locked: false });
  });

  it('ignores an entry that is not about a sheet', async () => {
    sheetSaveHandler.onDone?.(fakeEntry('x', '/attendance-sheets/hr', null), {});
    await sheetSaveHandler.onRejected?.(fakeEntry('x', '/somewhere/else', null), { status: 422 });
    expect(toasted).not.toHaveBeenCalled();
  });
});

describe('settling before a submit', () => {
  it('hands what was typed to the outbox without waiting for the second, and asks the outbox to send', async () => {
    queueSheetChanges(301, { days: { [SAT]: day('AL') } });
    const outcome = await settleSheetEdits(301);
    expect(fake.enqueue).toHaveBeenCalledTimes(1);
    expect(fake.outbox.flush).toHaveBeenCalled();
    // The stand-in never answers, so the body is still awaited.
    expect(outcome).toBe('unsaved');
  });

  it('is unsaved while an answer is still awaited, and errors while a refusal is being fixed', async () => {
    queueSheetChanges(301, { days: { [SAT]: day('AL') } });
    expect(await settleSheetEdits(301)).toBe('unsaved'); // queued, no answer yet
    sheetSaveHandler.onDone?.({ ...fakeEntry(getSheetDraft(301).queued[0].id, '/attendance-sheets/301', null) }, { sheet: null });
    fake.entries.length = 0;
    expect(await settleSheetEdits(301)).toBe('saved');

    queueSheetChanges(302, { days: { [SAT]: day('AL') } });
    await flushSheetEdits(302);
    await sheetSaveHandler.onRejected?.(
      { ...fakeEntry(getSheetDraft(302).queued[0].id, '/attendance-sheets/302', null) },
      { status: 422, fields: { [`days.${SAT}.day_type`]: ['Choose a day type.'] } },
    );
    expect(await settleSheetEdits(302)).toBe('errors');
  });

  it('is unsaved while an entry of an earlier run of the app is still waiting in the outbox', async () => {
    fake.entries.push(fakeEntry('old', '/attendance-sheets/301', { usual: { shift1_in: '08:30' } }));
    expect(await settleSheetEdits(301)).toBe('unsaved');
    expect(await settleSheetEdits(302)).toBe('saved');
  });
});

describe('what the line under the sheet says', () => {
  const draft = (over: Partial<ReturnType<typeof getSheetDraft>> = {}) => ({ changes: {}, queued: [], errors: {}, locked: false, ...over });

  it('says saved, saving, waiting for a connection, or needs fixing', () => {
    expect(saveStateOf(draft(), true)).toBe('saved');
    expect(saveStateOf(draft({ changes: { usual: { shift1_in: '08:30' } } }), true)).toBe('saving');
    expect(saveStateOf(draft({ queued: [{ id: 'a', at: 1, changes: {} }] }), true)).toBe('saving');
    expect(saveStateOf(draft({ queued: [{ id: 'a', at: 1, changes: {} }] }), false)).toBe('waiting');
    expect(saveStateOf(draft({ errors: { 'usual.shift1_in': 'x' } }), true)).toBe('errors');
  });
});
