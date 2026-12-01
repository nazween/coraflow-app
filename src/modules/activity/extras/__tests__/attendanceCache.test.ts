import { QueryClient } from '@tanstack/react-query';

import { addPending, dropPending, mergePending, newestFirst, pendingMark, putBack, readParticipants, settleMark, takeMark, writeParticipants } from '../attendanceCache';
import { employee, mark } from '../testing/fixtures';

const ACTIVITY = 101;
const NONE = { adds: new Set<number>(), removes: new Set<number>() };

function clientWith(rows?: ReturnType<typeof mark>[]) {
  const client = new QueryClient();
  if (rows) writeParticipants(client, ACTIVITY, rows);
  return client;
}

describe('newestFirst', () => {
  it('orders by the time of the mark, newest first, and keeps the order given for equal times', () => {
    const a = mark(1, '09:00');
    const b = mark(2, '10:00');
    const c = mark(3, '10:00');
    expect(newestFirst([a, b, c]).map((row) => row.id)).toEqual([b.id, c.id, a.id]);
  });

  it('puts a mark with no time last', () => {
    const none = { ...mark(1), joined_at: null };
    expect(newestFirst([none, mark(2, '09:00')]).map((row) => row.id)).toEqual([mark(2).id, none.id]);
  });
});

describe('addPending', () => {
  it('shows the person at once, on top, flagged as waiting, with the negative id of the employee', () => {
    const client = clientWith([mark(1, '09:00')]);
    expect(addPending(client, ACTIVITY, employee(2))).toBe('added');
    const rows = readParticipants(client, ACTIVITY)!;
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ id: -202, pending: true, employee: { id: 202 }, marked_by: null });
  });

  it('works on an activity whose list was never read', () => {
    const client = clientWith();
    expect(addPending(client, ACTIVITY, employee(2))).toBe('added');
    expect(readParticipants(client, ACTIVITY)).toHaveLength(1);
  });

  it('shows the same person once: a second call, a person already marked and a person already waiting do nothing', () => {
    const client = clientWith([mark(1)]);
    expect(addPending(client, ACTIVITY, employee(1))).toBe('present');
    expect(addPending(client, ACTIVITY, employee(2))).toBe('added');
    expect(addPending(client, ACTIVITY, employee(2))).toBe('present');
    expect(readParticipants(client, ACTIVITY)).toHaveLength(2);
  });
});

describe('dropPending, settleMark, takeMark and putBack', () => {
  it('takes the waiting row of a person away and leaves a real mark of theirs alone', () => {
    const client = clientWith([mark(1)]);
    addPending(client, ACTIVITY, employee(2));
    dropPending(client, ACTIVITY, 202);
    dropPending(client, ACTIVITY, 201);
    expect(readParticipants(client, ACTIVITY)!.map((row) => row.employee.id)).toEqual([201]);
  });

  it('replaces the waiting row by the server\'s own mark, one row per person', () => {
    const client = clientWith([mark(1, '09:00')]);
    addPending(client, ACTIVITY, employee(2));
    settleMark(client, ACTIVITY, { ...mark(2, '10:00'), id: 777 });
    const rows = readParticipants(client, ACTIVITY)!;
    expect(rows.map((row) => row.id)).toEqual([777, mark(1).id]);
    expect(rows.every((row) => row.pending !== true)).toBe(true);
  });

  it('takes a real mark out and puts it back where it belongs, once', () => {
    const client = clientWith([mark(1, '09:00'), mark(2, '10:00')]);
    const taken = takeMark(client, ACTIVITY, mark(2).id);
    expect(taken?.employee.id).toBe(202);
    expect(readParticipants(client, ACTIVITY)!.map((row) => row.employee.id)).toEqual([201]);
    putBack(client, ACTIVITY, taken!);
    putBack(client, ACTIVITY, taken!);
    expect(readParticipants(client, ACTIVITY)!.map((row) => row.employee.id)).toEqual([202, 201]);
    expect(takeMark(client, ACTIVITY, 99999)).toBeUndefined();
  });

  it('keeps the age of the query when it changes the rows', () => {
    const client = clientWith([mark(1)]);
    const before = client.getQueryCache().find({ queryKey: ['activity', 'detail', ACTIVITY, 'attendance'] })!.state.dataUpdatedAt;
    addPending(client, ACTIVITY, employee(2));
    const after = client.getQueryCache().find({ queryKey: ['activity', 'detail', ACTIVITY, 'attendance'] })!.state.dataUpdatedAt;
    expect(after).toBe(before);
  });
});

describe('mergePending', () => {
  it('is the server\'s list, newest first, when nothing waits', () => {
    expect(mergePending([mark(1, '09:00'), mark(2, '10:00')], undefined, NONE).map((row) => row.id)).toEqual([mark(2).id, mark(1).id]);
  });

  it('keeps a waiting mark the outbox still holds when the read does not have the person yet', () => {
    const waiting = pendingMark(employee(3), '2026-11-22T10:05:00+05:00');
    const merged = mergePending([mark(1, '09:00')], [waiting], { adds: new Set([203]), removes: new Set() });
    expect(merged.map((row) => row.employee.id)).toEqual([203, 201]);
  });

  it('drops a waiting mark the outbox no longer holds (it was sent, or refused), and one the read already has', () => {
    const waiting = pendingMark(employee(3), '2026-11-22T10:05:00+05:00');
    expect(mergePending([mark(1)], [waiting], NONE).map((row) => row.employee.id)).toEqual([201]);
    const sent = { ...mark(3, '10:05') };
    expect(mergePending([mark(1), sent], [waiting], { adds: new Set([203]), removes: new Set() }).filter((row) => row.employee.id === 203)).toEqual([sent]);
  });

  it('keeps the waiting mark of a person whose old mark is being removed (taken away, then marked again)', () => {
    const waiting = pendingMark(employee(1), '2026-11-22T10:05:00+05:00');
    const merged = mergePending([mark(1, '09:00')], [waiting], { adds: new Set([201]), removes: new Set([mark(1).id]) });
    expect(merged).toEqual([waiting]);
  });

  it('hides a mark whose removal is still waiting', () => {
    expect(mergePending([mark(1), mark(2)], undefined, { adds: new Set(), removes: new Set([mark(1).id]) }).map((row) => row.employee.id)).toEqual([202]);
  });
});
