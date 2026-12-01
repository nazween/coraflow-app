/**
 * The outbox side of join, leave and choose a team (EVT-03 to EVT-06): the handlers the manifest declares, the sentence a toast
 * says, the event id of an entry, and a phone that cannot save a write.
 */
import { createTestQueryClient } from '@/testing';
import type { OutboxEntry } from '@/lib/outbox';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { eventDetailKey, eventListKey } from '../keys';
import {
  NOT_SAVED_MESSAGE,
  REFUSED_FALLBACK,
  bindEventClient,
  eventIdOf,
  eventOutbox,
  joinHandler,
  leaveHandler,
  requestMembership,
  requestTeamJoin,
  resetOutboxState,
  sentenceOf,
  teamJoinHandler,
} from '../outbox';
import { parseEvent } from '../schemas';
import { EMPLOYEE, individual, teamEvent, wireEvent } from '../testing/portal';

const ME = { id: EMPLOYEE.id, staff_id: EMPLOYEE.staff_id, name: EMPLOYEE.name };
const toastMessage = () => toastStore.get().current?.message;

function entry(path: string, kind = 'join'): OutboxEntry {
  return { id: 'entry-1', userId: 'u1', module: 'event', kind, method: 'POST', path, body: null, files: [], dependsOn: null, notBefore: null, createdAt: 0, attempts: 1, nextAt: null, state: 'sending', lastError: null };
}

beforeEach(() => {
  resetToasts();
  resetOutboxState();
});

describe('the entry of a write', () => {
  it.each([
    ['/events/12/join', 12],
    ['/events/7/teams/3/join', 7],
  ])('knows the event of %s', (path, id) => {
    expect(eventIdOf({ path })).toBe(id);
  });

  it.each([['/events/abc/join'], ['/events/12'], ['/events/12/teams'], ['/trips/12/join'], ['/events/12/join/extra'], ['']])('knows no event in %p', (path) => {
    expect(eventIdOf({ path })).toBeNull();
  });
});

describe('the sentence of a refusal', () => {
  it("is the server's own sentence when it sent one", () => {
    expect(sentenceOf({ message: ' This event has already ended. ', reason: 'ended' })).toBe('This event has already ended.');
    expect(sentenceOf({ message: 'Joining is paused.', reason: 'paused' })).toBe('Joining is paused.');
  });

  it("is the app's own words for the reason when the server sent none", () => {
    expect(sentenceOf({ message: '', reason: 'team_full' })).toBe('That team is full.');
    expect(sentenceOf({ message: undefined, reason: 'teams_final' })).toBe('The teams for this event are final.');
    expect(sentenceOf({ message: '   ', reason: 'leader_cannot_leave' })).toBe('Team leaders cannot leave their team.');
  });

  it('is a plain fallback when there is neither', () => {
    expect(sentenceOf({})).toBe(REFUSED_FALLBACK);
    expect(sentenceOf({ reason: 'something_new' })).toBe(REFUSED_FALLBACK);
  });
});

describe('the manifest\'s handlers', () => {
  it('has one for each kind of write, each with both callbacks', () => {
    expect(Object.keys(eventOutbox).sort()).toEqual(['join', 'leave', 'team_join']);
    expect(eventOutbox.join).toBe(joinHandler);
    expect(eventOutbox.leave).toBe(leaveHandler);
    expect(eventOutbox.team_join).toBe(teamJoinHandler);
  });

  it('shows the sentence in a toast and does not throw when no screen has bound a client yet (a restart)', () => {
    expect(() => joinHandler.onRejected?.(entry('/events/1/join'), { status: 409, message: 'This event is full.', reason: 'full' })).not.toThrow();
    expect(toastMessage()).toBe('This event is full.');
    expect(() => joinHandler.onDone?.(entry('/events/1/join'), wireEvent())).not.toThrow();
  });

  it('writes the answer of the server into the cache when a screen has bound its client', () => {
    const client = createTestQueryClient();
    const row = parseEvent(wireEvent({ id: 1, participants_count: 2 }))!;
    client.setQueryData(eventListKey('upcoming'), { pages: [{ data: [row], meta: {} }], pageParams: [undefined] });
    bindEventClient(client);

    joinHandler.onDone?.(entry('/events/1/join'), { ...wireEvent({ id: 1, participants_count: 5 }), joined: true });

    const [updated] = (client.getQueryData(eventListKey('upcoming')) as { pages: { data: typeof row[] }[] }).pages[0].data;
    expect(updated).toMatchObject({ participants_count: 5, joined: true });
  });

  it('ignores an answer it cannot read', () => {
    const client = createTestQueryClient();
    bindEventClient(client);
    expect(() => joinHandler.onDone?.(entry('/events/1/join'), 'not an event')).not.toThrow();
    expect(() => teamJoinHandler.onDone?.(entry('/events/1/teams/2/join', 'team_join'), null)).not.toThrow();
  });

  it('tells a person who tried to leave an event they are not on, in a quiet toast', () => {
    leaveHandler.onRejected?.(entry('/events/1/join', 'leave'), { status: 409, message: 'You are not registered for this event.', reason: 'not_joined' });
    expect(toastMessage()).toBe('You are not registered for this event.');
    expect(toastStore.get().current?.tone).toBe('info');
  });

  it('tells a refusal to leave in a red toast', () => {
    leaveHandler.onRejected?.(entry('/events/1/join', 'leave'), { status: 409, message: 'Team leaders cannot leave their teams.', reason: 'leader_cannot_leave' });
    expect(toastStore.get().current?.tone).toBe('danger');
  });
});

describe('a phone that cannot save the write', () => {
  it('puts a join back and says so', async () => {
    const client = createTestQueryClient();
    const state = individual({ id: 1, max_participants: 10 });
    const row = parseEvent(state.event)!;
    client.setQueryData(eventListKey('upcoming'), { pages: [{ data: [row], meta: {} }], pageParams: [undefined] });
    client.setQueryData(eventDetailKey(1), { data: row, meta: {} });

    // No outbox is set up in this test: saving fails.
    const id = await requestMembership({ client, event: row, joined: true, person: ME });

    expect(id).toBeNull();
    expect(toastMessage()).toBe(NOT_SAVED_MESSAGE);
    const [after] = (client.getQueryData(eventListKey('upcoming')) as { pages: { data: typeof row[] }[] }).pages[0].data;
    expect(after).toMatchObject({ joined: false, participants_count: 2, seats_left: 8 });
    expect(after.can.join).toBe(true);
  });

  it('puts a team join back and says so', async () => {
    const client = createTestQueryClient();
    const state = teamEvent({ id: 1 });
    const row = parseEvent(state.event)!;
    client.setQueryData(eventListKey('upcoming'), { pages: [{ data: [row], meta: {} }], pageParams: [undefined] });

    const id = await requestTeamJoin({ client, event: row, team: { id: 11 }, person: ME });

    expect(id).toBeNull();
    expect(toastMessage()).toBe(NOT_SAVED_MESSAGE);
    const [after] = (client.getQueryData(eventListKey('upcoming')) as { pages: { data: typeof row[] }[] }).pages[0].data;
    expect(after).toMatchObject({ joined: false, my_team_id: null });
  });
});
