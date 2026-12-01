/**
 * The optimistic edits of a join and a leave in the cached lists and details, and putting them back.
 */
import { QueryClient } from '@tanstack/react-query';

import { applyMembership, findTrip, numbersOf, putTrip, restoreNumbers } from '../cache';
import { tripDetailKey, tripListKey } from '../keys';
import { parseTrip, parseTripDetail } from '../schemas';
import { LEFT_AT, ME, detail } from '../testing/portal';
import type { Trip, TripDetail } from '../types';

const me = { id: ME.id, staff_id: ME.staff_id, name: ME.name, department: ME.department, position: ME.position, avatar_url: null };

function cached() {
  const client = new QueryClient();
  const one = parseTripDetail(detail({ id: 1, max_participants: 10 }))!;
  const two = parseTripDetail(detail({ id: 2, name: 'Second trip' }))!;
  const { staff: _a, third_party: _b, ...row } = one;
  const { staff: _c, third_party: _d, ...rowTwo } = two;
  client.setQueryData(tripListKey('upcoming'), { pages: [{ data: [row as Trip, rowTwo as Trip], meta: { next_cursor: null } }], pageParams: [undefined] });
  client.setQueryData(tripDetailKey(1), { data: one, meta: {} });
  return { client, one, two };
}

function listRows(client: QueryClient): Trip[] {
  const data = client.getQueryData<{ pages: { data: Trip[] }[] }>(tripListKey('upcoming'));
  return data?.pages.flatMap((page) => page.data) ?? [];
}

function detailOf(client: QueryClient, id = 1): TripDetail {
  return client.getQueryData<{ data: TripDetail }>(tripDetailKey(id))!.data;
}

describe('joining, as the cache shows it', () => {
  it('counts the person, takes a place, swaps the buttons, in the list and in the detail', () => {
    const { client } = cached();
    applyMembership(client, 1, true, me);

    for (const trip of [listRows(client)[0], detailOf(client)]) {
      expect(trip).toMatchObject({ joined: true, participants_count: 3, seats_left: 7, can: { join: false, leave: true } });
    }
  });

  it('adds the person to the people of the detail, once', () => {
    const { client } = cached();
    applyMembership(client, 1, true, me);
    applyMembership(client, 1, true, me);
    expect(detailOf(client).staff.map((entry) => entry.person.staff_id)).toEqual(['TEST0902', 'TEST0903', 'TEST0004']);
    expect(detailOf(client).participants_count).toBe(3);
  });

  it('does not touch another trip', () => {
    const { client, two } = cached();
    applyMembership(client, 1, true, me);
    expect(listRows(client)[1]).toMatchObject({ id: 2, joined: false, participants_count: two.participants_count });
  });

  it('keeps the age of the cached answers, so a tap does not make them look freshly read', () => {
    const { client } = cached();
    const before = client.getQueryState(tripDetailKey(1))?.dataUpdatedAt;
    applyMembership(client, 1, true, me);
    expect(client.getQueryState(tripDetailKey(1))?.dataUpdatedAt).toBe(before);
  });

  it('never takes a place that is not there: the count stops at the limit', () => {
    const { client } = cached();
    client.setQueryData(tripDetailKey(1), { data: { ...detailOf(client), seats_left: 0, participants_count: 10 }, meta: {} });
    applyMembership(client, 1, true, me);
    expect(detailOf(client).seats_left).toBe(0);
  });

  it('does nothing for a trip that is not cached, and for a state it is already in', () => {
    const { client } = cached();
    expect(() => applyMembership(client, 99, true, me)).not.toThrow();
    applyMembership(client, 1, false, me);
    expect(detailOf(client).participants_count).toBe(2);
  });
});

describe('leaving, as the cache shows it', () => {
  function joined() {
    const base = cached();
    applyMembership(base.client, 1, true, me);
    return base;
  }

  it('takes the person off, gives the place back and offers Join again', () => {
    const { client } = joined();
    applyMembership(client, 1, false, me);
    expect(detailOf(client)).toMatchObject({ joined: false, participants_count: 2, seats_left: 8, can: { join: true, leave: false } });
    expect(detailOf(client).staff.map((entry) => entry.person.staff_id)).not.toContain('TEST0004');
  });

  it('does not offer Join for a trip that is closed, has left or is full', () => {
    for (const change of [{ status: 'closed' as const }, { departed: true }, { departure_at: LEFT_AT }]) {
      const { client } = joined();
      client.setQueryData(tripDetailKey(1), { data: { ...detailOf(client), ...change }, meta: {} });
      applyMembership(client, 1, false, me);
      expect(detailOf(client).can.join).toBe(false);
    }
  });
});

describe('putting things back', () => {
  it('restores the numbers, the buttons and the people exactly as they were', () => {
    const { client } = cached();
    const before = numbersOf(client, findTrip(client, 1)!);
    applyMembership(client, 1, true, me);
    restoreNumbers(client, 1, before);

    expect(detailOf(client)).toMatchObject({ joined: false, participants_count: 2, seats_left: 8, can: { join: true, leave: false } });
    expect(detailOf(client).staff).toHaveLength(2);
    expect(listRows(client)[0]).toMatchObject({ joined: false, participants_count: 2, seats_left: 8 });
  });

  it('takes the numbers from the detail when it is cached, and from a list row when it is not', () => {
    const { client } = cached();
    client.removeQueries({ queryKey: tripDetailKey(1), exact: true });
    expect(findTrip(client, 1)?.id).toBe(1);
    expect(numbersOf(client, listRows(client)[0]).staff).toBeUndefined();
    expect(findTrip(client, 99)).toBeUndefined();
  });
});

describe('what the server answered', () => {
  it('is written over the row and into the detail, and the people of the detail are kept', () => {
    const { client } = cached();
    const answer = parseTrip({ ...detail({ id: 1 }), joined: true, participants_count: 5, seats_left: 5, can: { join: false, leave: true, manage: false, roll_call: false } })!;
    putTrip(client, answer);

    expect(listRows(client)[0]).toMatchObject({ joined: true, participants_count: 5 });
    expect(detailOf(client)).toMatchObject({ joined: true, participants_count: 5, seats_left: 5 });
    expect(detailOf(client).staff).toHaveLength(2);
  });

  it('keeps a manager\'s public link when the answer has none', () => {
    const { client } = cached();
    client.setQueryData(tripDetailKey(1), { data: { ...detailOf(client), public_url: 'https://example.test/t/abc' }, meta: {} });
    putTrip(client, parseTrip(detail({ id: 1 }))!);
    expect(detailOf(client).public_url).toBe('https://example.test/t/abc');
  });

  it('works on a trip the person has not seen yet', () => {
    const client = new QueryClient();
    expect(() => putTrip(client, parseTrip(detail({ id: 5 }))!)).not.toThrow();
  });
});
