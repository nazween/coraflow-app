/**
 * The optimistic edits of part 2 (EVT-10 to EVT-13): a new event as a temporary row, a change, a delete and a new number of places
 * in every cached list and the detail, and that taking a change back leaves everything as it was.
 */
import type { QueryClient } from '@tanstack/react-query';

import { createTestQueryClient } from '@/testing';

import { parseEvent, parseEventDetail } from '../../schemas';
import { eventDetailKey, eventListKey } from '../../keys';
import type { EventItem } from '../../types';
import { individual, person } from '../../testing/portal';
import {
  eventWithBody,
  eventWithPlaces,
  insertTemporary,
  lowestCachedId,
  removeEvent,
  removeTemporary,
  removeTemporaryLike,
  replaceEvent,
  replaceTemporary,
  restoreRows,
  seedDetail,
  temporaryEvent,
} from '../cache';
import type { CreateEventBody } from '../types';

const LINK = 'https://portal.example.test/events/join/abc123';

function wire(id: number, overrides = {}) {
  return individual({ id, name: `Event ${id}`, max_participants: 10, visibility: 'Public', public_url: LINK, can: { join: false, leave: false, manage: true, broadcast: true, delete: true }, ...overrides }, [2, 3]).event;
}

const rowOf = (id: number, overrides = {}) => parseEvent(wire(id, overrides))!;

/** A manage list of two pages (events 3, 2 | 1), an upcoming list (3, 1) and the detail of event 1. */
function cached(): QueryClient {
  const client = createTestQueryClient();
  client.setQueryData(eventListKey('manage'), { pages: [{ data: [rowOf(3), rowOf(2)], meta: {} }, { data: [rowOf(1)], meta: {} }], pageParams: [undefined, 'c'] });
  client.setQueryData(eventListKey('upcoming'), { pages: [{ data: [rowOf(3), rowOf(1)], meta: {} }], pageParams: [undefined] });
  client.setQueryData(eventDetailKey(1), { data: { ...parseEventDetail(wire(1))!, activity: [{ at: null, at_label: null, text: 'Created' }] }, meta: {} });
  return client;
}

const idsOf = (client: QueryClient, scope: 'manage' | 'upcoming') =>
  (client.getQueryData(eventListKey(scope)) as { pages: { data: EventItem[] }[] }).pages.map((page) => page.data.map((row) => row.id));
const manageRow = (client: QueryClient, id: number) =>
  (client.getQueryData(eventListKey('manage')) as { pages: { data: EventItem[] }[] }).pages.flatMap((page) => page.data).find((row) => row.id === id)!;
const detail = (client: QueryClient) => (client.getQueryData(eventDetailKey(1)) as { data: ReturnType<typeof parseEventDetail> }).data!;

describe('a change as the screens show it', () => {
  const event = rowOf(1);

  it('changes the fields that were sent and nothing else', () => {
    const next = eventWithBody(event, { name: 'Renamed', type: null, ends_at: null, location: 'Sample Hall' });
    expect(next).toMatchObject({ name: 'Renamed', type: null, ends_at: null, location: 'Sample Hall' });
    expect(next.description).toBe(event.description);
    expect(next.starts_at).toBe(event.starts_at);
  });

  it('moves the places left with the places, never below zero', () => {
    expect(eventWithPlaces(event, 25)).toMatchObject({ max_participants: 25, seats_left: 23 });
    expect(eventWithPlaces(event, 1).seats_left).toBe(0);
  });

  it('takes the link away when the event becomes Private, and keeps it when it stays Public', () => {
    expect(eventWithBody(event, { visibility: 'Private' })).not.toHaveProperty('public_url');
    expect(eventWithBody(event, { visibility: 'Public' }).public_url).toBe(LINK);
  });
});

describe('writing an event over its cached copies', () => {
  it('changes its row in every list and its detail, and leaves the detail\'s activity', () => {
    const client = cached();
    replaceEvent(client, { ...rowOf(1), name: 'Renamed', max_participants: 12 });

    expect(manageRow(client, 1)).toMatchObject({ name: 'Renamed', max_participants: 12 });
    const upcoming = (client.getQueryData(eventListKey('upcoming')) as { pages: { data: EventItem[] }[] }).pages[0].data.find((row) => row.id === 1)!;
    expect(upcoming.name).toBe('Renamed');
    expect(detail(client).name).toBe('Renamed');
    expect(detail(client).activity).toEqual([{ at: null, at_label: null, text: 'Created' }]);
    expect(manageRow(client, 2).name).toBe('Event 2');
  });

  it('takes away a manager\'s link that the new event does not have', () => {
    const client = cached();
    replaceEvent(client, eventWithBody(rowOf(1), { visibility: 'Private' }));
    expect(manageRow(client, 1)).not.toHaveProperty('public_url');
    expect(detail(client)).not.toHaveProperty('public_url');
  });

  it('keeps a row\'s age, so a tap does not make a list look freshly read', () => {
    const client = cached();
    const before = client.getQueryState(eventListKey('manage'))!.dataUpdatedAt;
    replaceEvent(client, { ...rowOf(1), name: 'Renamed' });
    expect(client.getQueryState(eventListKey('manage'))!.dataUpdatedAt).toBe(before);
  });

  it('puts a refused change back exactly, from the event as it was', () => {
    const client = cached();
    const before = manageRow(client, 1);
    replaceEvent(client, eventWithBody(before, { name: 'Renamed', visibility: 'Private' }));
    replaceEvent(client, before);
    expect(manageRow(client, 1)).toEqual(before);
    expect(detail(client).public_url).toBe(LINK);
  });

  it('does nothing for an event that is not cached', () => {
    const client = cached();
    replaceEvent(client, { ...rowOf(9), name: 'Elsewhere' });
    expect(idsOf(client, 'manage')).toEqual([[3, 2], [1]]);
    expect(client.getQueryData(eventDetailKey(9))).toBeUndefined();
  });

  it('makes the detail of a new event when none is cached, and leaves a cached one alone', () => {
    const client = cached();
    seedDetail(client, parseEventDetail(wire(9))!);
    expect((client.getQueryData(eventDetailKey(9)) as { data: EventItem }).data.name).toBe('Event 9');
    seedDetail(client, { ...parseEventDetail(wire(1))!, name: 'Other' });
    expect(detail(client).name).toBe('Event 1');
  });
});

describe('deleting an event', () => {
  it('takes the row out of every list on every page, and says where each one was', () => {
    const client = cached();
    const removed = removeEvent(client, 1);
    expect(idsOf(client, 'manage')).toEqual([[3, 2], []]);
    expect(idsOf(client, 'upcoming')).toEqual([[3]]);
    expect(removed).toHaveLength(2);
  });

  it('puts the rows back where they were', () => {
    const client = cached();
    const removed = removeEvent(client, 2);
    expect(idsOf(client, 'manage')).toEqual([[3], [1]]);
    restoreRows(client, removed);
    expect(idsOf(client, 'manage')).toEqual([[3, 2], [1]]);
  });

  it('puts a row back in the middle of a page, and does not put one back twice', () => {
    const client = cached();
    const removed = removeEvent(client, 3);
    restoreRows(client, removed);
    restoreRows(client, removed);
    expect(idsOf(client, 'manage')).toEqual([[3, 2], [1]]);
    expect(idsOf(client, 'upcoming')).toEqual([[3, 1]]);
  });

  it('skips a list that is gone, and leaves the detail as it is', () => {
    const client = cached();
    const removed = removeEvent(client, 1);
    client.removeQueries({ queryKey: eventListKey('upcoming') });
    expect(() => restoreRows(client, removed)).not.toThrow();
    expect(detail(client).id).toBe(1);
  });
});

describe('a new event that the server has not made yet', () => {
  const body: CreateEventBody = { name: 'Quiz night', starts_at: '2099-04-01T19:00:00+05:00', max_participants: 30, visibility: 'Private', mode: 'individual', notify: false };
  const me = person(1);

  it('stands in with a negative id, open, with nobody on it and no buttons', () => {
    const event = temporaryEvent(-1, body, me);
    expect(event).toMatchObject({ id: -1, name: 'Quiz night', status: 'open', participants_count: 0, seats_left: 30, mode: 'individual', team: null, joined: false });
    expect(event.can).toEqual({ join: false, leave: false, manage: false, broadcast: false, delete: false });
    expect(event.created_by).toBe(me);
  });

  it('counts the people a team event puts on its teams at once: the leaders, and the members when the creator sets them', () => {
    const team: CreateEventBody = { ...body, mode: 'team', max_participants: 8, team_count: 2, players_per_team: 4, team_join_mode: 'prefill', teams: [{ leader_staff_id: 'TEST0001', member_staff_ids: ['TEST0002', 'TEST0003'] }, { member_staff_ids: ['TEST0004'] }] };
    expect(temporaryEvent(-1, team, me)).toMatchObject({ mode: 'team', participants_count: 4, seats_left: 4, team: { count: 2, players_per_team: 4, join_mode: 'prefill' } });
    const later: CreateEventBody = { ...team, team_join_mode: 'join_later' };
    expect(temporaryEvent(-1, later, me).participants_count).toBe(1);
  });

  it('shows at the top of the manage list only: not on the upcoming list, and not in a later page', () => {
    const client = cached();
    const temporary = temporaryEvent(-1, body, me);
    insertTemporary(client, temporary);
    expect(idsOf(client, 'manage')).toEqual([[-1, 3, 2], [1]]);
    expect(idsOf(client, 'upcoming')).toEqual([[3, 1]]);
    insertTemporary(client, temporary);
    expect(idsOf(client, 'manage')[0]).toEqual([-1, 3, 2]);
  });

  it('is taken away when the server refuses it', () => {
    const client = cached();
    insertTemporary(client, temporaryEvent(-1, body, me));
    removeTemporary(client, -1);
    expect(idsOf(client, 'manage')).toEqual([[3, 2], [1]]);
  });

  it('becomes the real event, in place, when the server answers', () => {
    const client = cached();
    insertTemporary(client, temporaryEvent(-1, body, me));
    replaceTemporary(client, -1, rowOf(7, { name: 'Quiz night' }));
    expect(idsOf(client, 'manage')).toEqual([[7, 3, 2], [1]]);
    expect(manageRow(client, 7).name).toBe('Quiz night');
  });

  it('just goes when the real event is already in the list (it was read again meanwhile)', () => {
    const client = cached();
    insertTemporary(client, temporaryEvent(-1, body, me));
    replaceTemporary(client, -1, rowOf(3));
    expect(idsOf(client, 'manage')).toEqual([[3, 2], [1]]);
  });

  it('is found again after a restart from the body of its write, and only if the name and the start match', () => {
    const client = cached();
    insertTemporary(client, temporaryEvent(-4, body, me));
    removeTemporaryLike(client, { name: 'Another', starts_at: body.starts_at });
    expect(idsOf(client, 'manage')[0]).toEqual([-4, 3, 2]);
    removeTemporaryLike(client, body);
    expect(idsOf(client, 'manage')[0]).toEqual([3, 2]);
  });

  it('gets an id below every temporary id that is still cached', () => {
    const client = cached();
    expect(lowestCachedId(client)).toBe(0);
    insertTemporary(client, temporaryEvent(-5, body, me));
    expect(lowestCachedId(client)).toBe(-5);
  });
});
