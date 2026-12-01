/**
 * One event (EVT-03 to EVT-06) through the harness against a stand-in portal: what the detail shows, joining (optimistic, a
 * haptic, one write through the outbox), each refusal of the server (the event goes back and says why), leaving (after a
 * question), a team event, the first five people, the Activity section for the role Admin, the states of a detail screen, the
 * phone without a connection, and the slot part 2 fills.
 */
import React from 'react';
import { StyleSheet, Text } from 'react-native';
import * as Haptics from 'expo-haptics';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, createTestQueryClient, ok } from '@/testing';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { eventListKey } from '../keys';
import { resetOutboxState } from '../outbox';
import { parseEvent } from '../schemas';
import { resetSlots, setDetailActions, type DetailActionsProps } from '../slots';
import { openDetail } from '../testing/open';
import { EMPLOYEE, PAST_END, PAST_START, holdWrites, individual, person, teamEvent, wireEvent } from '../testing/portal';

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  resetOutboxState();
});

afterEach(() => {
  resetSlots();
});

type Logged = { requests: (match: string) => unknown[] };
const joinsOf = (server: Logged) => server.requests('POST /events/:id/join');
const leavesOf = (server: Logged) => server.requests('DELETE /events/:id/join');
const toastMessage = () => toastStore.get().current?.message;

/** An individual event the signed-in employee is already on. */
function joined(overrides = {}, others: number[] = [2]) {
  return individual({ id: 1, max_participants: 10, ...overrides }, [...others, EMPLOYEE]);
}

describe('what the detail shows', () => {
  it('names the event, its type and its pills', async () => {
    await openDetail(1, { events: [individual({ id: 1 })] });
    expect(await screen.findByTestId('event-detail-name')).toHaveTextContent('Beach football');
    expect(screen.getByTestId('event-detail-type')).toHaveTextContent('Sport');
    expect(screen.queryByTestId('event-detail-pills-joined')).toBeNull();
    expect(screen.queryByTestId('event-detail-pills-team')).toBeNull();
  });

  it('has the facts: when it starts and ends, where it is and who hosts it', async () => {
    await openDetail(1, { events: [individual({ id: 1 })] });
    const facts = await screen.findByTestId('event-detail-facts');
    expect(within(facts).getByLabelText('Starts: Sat 14 Mar 2099, 14:00')).toBeTruthy();
    expect(within(facts).getByLabelText('Ends: Sat 14 Mar 2099, 16:00')).toBeTruthy();
    expect(within(facts).getByLabelText('Where: Sample Beach')).toBeTruthy();
    expect(within(facts).getByLabelText('Hosted by: Sample Person 1')).toBeTruthy();
  });

  it('shows Maldives time for a UTC answer', async () => {
    await openDetail(1, { events: [individual({ id: 1, starts_at: '2099-03-14T20:30:00Z', ends_at: null })] });
    const facts = await screen.findByTestId('event-detail-facts');
    expect(within(facts).getByLabelText('Starts: Sun 15 Mar 2099, 01:30')).toBeTruthy();
    expect(within(facts).queryByLabelText(/^Ends/)).toBeNull();
  });

  it('shows a dash when the place or the date is unknown, and leaves out the host it was not told', async () => {
    await openDetail(1, { events: [individual({ id: 1, starts_at: null, ends_at: null, location: null, created_by: null })] });
    const facts = await screen.findByTestId('event-detail-facts');
    expect(within(facts).getByLabelText('Starts: –')).toBeTruthy();
    expect(within(facts).getByLabelText('Where: –')).toBeTruthy();
    expect(within(facts).queryByLabelText(/^Hosted by/)).toBeNull();
  });

  it('shows the description, and no section when there is none', async () => {
    const { app } = await openDetail(1, { events: [individual({ id: 1 })] });
    expect(await screen.findByTestId('event-detail-description')).toHaveTextContent('A friendly match on the sand.');
    expect(app).toBeTruthy();
  });

  it('has no description section when the event has none', async () => {
    await openDetail(1, { events: [individual({ id: 1, description: null })] });
    await screen.findByTestId('event-detail-name');
    expect(screen.queryByTestId('event-detail-description-card')).toBeNull();
  });

  it('shows the places taken as words and a bar', async () => {
    await openDetail(1, { events: [individual({ id: 1, max_participants: 20 }, [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13])] });
    const seats = await screen.findByTestId('event-detail-seats');
    expect(within(seats).getByText('12 of 20 places taken')).toBeTruthy();
    expect(within(seats).getByText('8 places left')).toBeTruthy();
    expect(within(seats).getByTestId('event-detail-seats-bar').props.accessibilityRole).toBe('progressbar');
  });

  it('shows "Joined" for a person who is on the event, and "Full" and "Ended" where they apply', async () => {
    await openDetail(1, { events: [joined({ max_participants: 2 })] });
    expect(await screen.findByTestId('event-detail-pills-joined')).toBeTruthy();
    expect(screen.getByTestId('event-detail-pills-full')).toBeTruthy();
  });

  it('shows "Ended" for an event that is over', async () => {
    await openDetail(1, { events: [individual({ id: 1, starts_at: PAST_START, ends_at: PAST_END })] });
    expect(await screen.findByTestId('event-detail-pills-ended')).toBeTruthy();
  });

  it('shows the first people on the event with their department', async () => {
    await openDetail(1, { events: [individual({ id: 1 })] });
    const people = await screen.findByTestId('event-detail-people');
    expect(await within(people).findByText('Sample Person 2')).toBeTruthy();
    expect(within(people).getByText('Front Office · Team member')).toBeTruthy();
    expect(within(people).getByText('Sample Person 3')).toBeTruthy();
  });

  it('says nobody has joined yet', async () => {
    await openDetail(1, { events: [individual({ id: 1 }, [])] });
    expect(await screen.findByText('Nobody yet')).toBeTruthy();
    expect(screen.queryByText('See all')).toBeNull();
  });
});

describe('the first five people and See all', () => {
  const crowd = (count: number) => Array.from({ length: count }, (_, index) => index + 2);

  it('lists five people and offers "See all" with the total when there are more', async () => {
    const { app } = await openDetail(1, { events: [individual({ id: 1, max_participants: 30 }, crowd(8))] });
    const people = await screen.findByTestId('event-detail-people');

    await waitFor(() => expect(within(people).getAllByTestId('event-detail-people-row')).toHaveLength(5));
    expect(within(people).getByText('Sample Person 2')).toBeTruthy();
    expect(within(people).queryByText('Sample Person 8')).toBeNull();
    expect(screen.getByTestId('event-detail-people-total')).toHaveTextContent('8 people are going');

    await fireEvent.press(screen.getByRole('button', { name: 'See all' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/event/1/participants');
  });

  it('says "1 person is going" for a single person', async () => {
    await openDetail(1, { events: [individual({ id: 1 }, [2])] });
    expect(await screen.findByTestId('event-detail-people-total')).toHaveTextContent('1 person is going');
  });

  it('lists the members of a team event team by team, five in all', async () => {
    await openDetail(1, { events: [teamEvent({ id: 1 }, { members: [[2, 3, 4], [5, 6, 7]] }, 3)] });
    const people = await screen.findByTestId('event-detail-people');
    await waitFor(() => expect(within(people).getAllByTestId('event-detail-people-row')).toHaveLength(5));
    expect(within(people).getByText('Sample Person 6')).toBeTruthy();
    expect(within(people).queryByText('Sample Person 7')).toBeNull();
  });
});

describe('joining an individual event', () => {
  it('shows "Join this event" as the primary action: a coral fill with black ink, at least 44 points high', async () => {
    await openDetail(1, { events: [individual({ id: 1 })] });
    const button = await screen.findByTestId('event-join-join');

    expect(button.props.accessibilityRole).toBe('button');
    expect(button.props.accessibilityLabel).toBe('Join this event');
    const style = StyleSheet.flatten(button.props.style);
    expect(style.backgroundColor).toBe('#F3955F');
    expect(style.minHeight).toBeGreaterThanOrEqual(44);
    expect(StyleSheet.flatten(within(button).getByText('Join this event').props.style).color).toBe('#000000');
  });

  it('changes the event at once, plays the success haptic and sends one write through the outbox', async () => {
    const { server } = await openDetail(1, { events: [individual({ id: 1, max_participants: 10 })] });
    const notify = Haptics.notificationAsync as jest.Mock;
    await fireEvent.press(await screen.findByTestId('event-join-join'));

    // At once: Leave instead of Join, one more person, one place fewer, "Joined".
    expect(screen.queryByTestId('event-join-join')).toBeNull();
    expect(screen.getByTestId('event-join-leave')).toBeTruthy();
    expect(screen.getByText('3 of 10 places taken')).toBeTruthy();
    expect(screen.getByText('7 places left')).toBeTruthy();
    expect(screen.getByTestId('event-detail-pills-joined')).toBeTruthy();
    expect(notify).toHaveBeenCalledWith('success');

    await waitFor(() => expect(joinsOf(server)).toHaveLength(1));
    const [sent] = server.requests('POST /events/:id/join');
    expect(sent.path).toBe('/events/1/join');
    expect(sent.idempotencyKey).toBeTruthy();
  });

  it('puts the person among the people at once', async () => {
    await openDetail(1, { events: [individual({ id: 1 })] });
    await screen.findByTestId('event-detail-people-total');
    await fireEvent.press(await screen.findByTestId('event-join-join'));
    expect(within(screen.getByTestId('event-detail-people')).getByText('Test Employee')).toBeTruthy();
  });

  it('ends with what the server holds, and sends one write however often it was pressed', async () => {
    const { server, portal } = await openDetail(1, { events: [individual({ id: 1 })] });
    const button = await screen.findByTestId('event-join-join');
    // Two taps in the same instant, before the screen has had time to swap the button.
    await act(async () => {
      void fireEvent.press(button);
      void fireEvent.press(button);
    });

    await waitFor(() => expect(joinsOf(server)).toHaveLength(1));
    await waitFor(() => expect(portal.events[0].registrations.map((r) => r.person.staff_id)).toContain('TEST0004'));
    expect(await screen.findByText('3 of 10 places taken')).toBeTruthy();
    expect(screen.getByTestId('event-join-leave')).toBeTruthy();
    expect(toastMessage()).toBeUndefined();
  });

  it('shows no Join button when the server says the person may not join', async () => {
    const server = createFakeServer();
    server.get('/events/:id', ok(wireEvent({ id: 1, can: { join: false, leave: false, manage: false, broadcast: false, delete: false } })));
    server.get('/events/:id/participants', ok({ mode: 'individual', participants: [], total: 0 }));
    await openDetail(1, { server, routes: false });
    await screen.findByTestId('event-detail-name');
    expect(screen.queryByTestId('event-join-join')).toBeNull();
    expect(screen.queryByTestId('event-join-leave')).toBeNull();
  });

  it.each([
    ['ended', { starts_at: PAST_START, ends_at: PAST_END }, 'This event has already ended.'],
    ['full', { max_participants: 2 }, 'This event is full.'],
    ['closed', { status: 'closed' }, 'This event is not open for joining.'],
  ])('rolls back when the server refuses with "%s", and shows the sentence of the server', async (_reason, change, sentence) => {
    const { server, portal } = await openDetail(1, { events: [individual({ id: 1, max_participants: 10 })] });
    await screen.findByTestId('event-join-join');
    await screen.findByTestId('event-detail-people-total');

    // The event changed under the person: the screen still shows the old answer until the server refuses.
    Object.assign(portal.events[0].event, change);
    const release = holdWrites(portal);
    await fireEvent.press(screen.getByTestId('event-join-join'));

    // Optimistic first, while the server has not answered.
    expect(screen.getByTestId('event-join-leave')).toBeTruthy();
    expect(screen.getByTestId('event-detail-pills-joined')).toBeTruthy();
    expect(within(screen.getByTestId('event-detail-people')).getByText('Test Employee')).toBeTruthy();

    await act(async () => {
      release();
    });
    await waitFor(() => expect(toastMessage()).toBe(sentence));
    expect(joinsOf(server)).toHaveLength(1);
    // Rolled back: not on the event, no Leave, no "Joined", never "one more".
    await waitFor(() => expect(screen.queryByTestId('event-join-leave')).toBeNull());
    expect(screen.queryByTestId('event-detail-pills-joined')).toBeNull();
    expect(within(screen.getByTestId('event-detail-people')).queryByText('Test Employee')).toBeNull();
    expect(portal.refused).toEqual([1]);
  });

  it('says why there is no Join once the screen has caught up with the server', async () => {
    const { portal } = await openDetail(1, { events: [individual({ id: 1, max_participants: 10 })] });
    await screen.findByTestId('event-join-join');
    Object.assign(portal.events[0].event, { max_participants: 2 });
    await fireEvent.press(screen.getByTestId('event-join-join'));
    await waitFor(() => expect(toastMessage()).toBe('This event is full.'));
    expect(await screen.findByTestId('event-join-reason')).toHaveTextContent('This event is full.');
  });

  it('does not keep the refused write: nothing is left to retry', async () => {
    const { app, portal } = await openDetail(1, { events: [individual({ id: 1 })] });
    await screen.findByTestId('event-join-join');
    portal.events[0].event.status = 'closed';
    await fireEvent.press(screen.getByTestId('event-join-join'));
    await waitFor(() => expect(toastMessage()).toBe('This event is not open for joining.'));
    await waitFor(async () => expect(await app.outbox().list()).toHaveLength(0));
  });

  it("shows the server's own sentence when the reason is one the app has no words for", async () => {
    const server = createFakeServer();
    server.get('/events/:id', ok(individual({ id: 1 }).event));
    server.get('/events/:id/participants', ok({ mode: 'individual', participants: [], total: 0 }));
    server.post('/events/:id/join', apiError('conflict', 'Joining is paused for this event.', 409, { reason: 'paused' }), { idempotency: 'required' });
    await openDetail(1, { server, routes: false });
    await fireEvent.press(await screen.findByTestId('event-join-join'));
    await waitFor(() => expect(toastMessage()).toBe('Joining is paused for this event.'));
    await waitFor(() => expect(screen.queryByTestId('event-join-leave')).toBeNull());
  });

  it('puts the event back and says so when a 403 refuses it', async () => {
    const server = createFakeServer();
    server.get('/events/:id', ok(individual({ id: 1 }).event));
    server.get('/events/:id/participants', ok({ mode: 'individual', participants: [], total: 0 }));
    server.post('/events/:id/join', apiError('forbidden', 'You cannot join this event.', 403), { idempotency: 'required' });
    await openDetail(1, { server, routes: false });
    await fireEvent.press(await screen.findByTestId('event-join-join'));
    await waitFor(() => expect(toastMessage()).toBe('You cannot join this event.'));
    await waitFor(() => expect(screen.getByTestId('event-join-join')).toBeTruthy());
    expect(screen.getByText('2 of 10 places taken')).toBeTruthy();
  });
});

describe('leaving', () => {
  it('shows "Leave this event" as the secondary action, and asks before it does anything', async () => {
    const { server } = await openDetail(1, { events: [joined()] });
    const button = await screen.findByTestId('event-join-leave');
    expect(button.props.accessibilityLabel).toBe('Leave this event');
    expect(StyleSheet.flatten(button.props.style).backgroundColor).not.toBe('#F3955F');

    await fireEvent.press(button);

    expect(await screen.findByText('Leave this event?')).toBeTruthy();
    expect(leavesOf(server)).toHaveLength(0);
  });

  it('does nothing when the question is answered "Stay on the event"', async () => {
    const { server } = await openDetail(1, { events: [joined()] });
    await fireEvent.press(await screen.findByTestId('event-join-leave'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Stay on the event' }));

    await act(async () => undefined);
    expect(leavesOf(server)).toHaveLength(0);
    expect(screen.getByTestId('event-join-leave')).toBeTruthy();
    expect(screen.getByTestId('event-detail-pills-joined')).toBeTruthy();
  });

  it('leaves after a yes: the event changes at once and one write is sent', async () => {
    const { server, portal } = await openDetail(1, { events: [joined({ max_participants: 10 })] });
    await screen.findByTestId('event-detail-people-total');
    await fireEvent.press(await screen.findByTestId('event-join-leave'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Leave event' }));

    // At once: Join again, one person fewer, one place back, no "Joined".
    await waitFor(() => expect(screen.getByTestId('event-join-join')).toBeTruthy());
    expect(screen.queryByTestId('event-detail-pills-joined')).toBeNull();
    expect(screen.getByText('1 of 10 places taken')).toBeTruthy();
    expect(within(screen.getByTestId('event-detail-people')).queryByText('Test Employee')).toBeNull();

    await waitFor(() => expect(leavesOf(server)).toHaveLength(1));
    expect(server.requests('DELETE /events/:id/join')[0].idempotencyKey).toBeTruthy();
    await waitFor(() => expect(portal.events[0].registrations.map((r) => r.person.staff_id)).not.toContain('TEST0004'));
  });

  it('treats "not on this event" as done: nothing is put back, and the person is told', async () => {
    const { server, portal } = await openDetail(1, { events: [joined()] });
    await screen.findByTestId('event-join-leave');
    // Someone removed the person from the event in the meantime.
    portal.events[0].registrations = portal.events[0].registrations.filter((r) => r.person.staff_id !== 'TEST0004');
    await fireEvent.press(screen.getByTestId('event-join-leave'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Leave event' }));

    await waitFor(() => expect(toastMessage()).toBe('You are not registered for this event.'));
    expect(leavesOf(server)).toHaveLength(1);
    expect(screen.queryByTestId('event-detail-pills-joined')).toBeNull();
  });

  it('puts the person back when the server refuses to let them leave', async () => {
    const server = createFakeServer();
    const state = joined();
    server.get('/events/:id', ok({ ...state.event, joined: true, can: { ...state.event.can, join: false, leave: true } }));
    server.get('/events/:id/participants', ok({ mode: 'individual', participants: [], total: 0 }));
    server.delete('/events/:id/join', apiError('conflict', 'Team leaders cannot leave their teams.', 409, { reason: 'leader_cannot_leave' }), { idempotency: 'required' });
    await openDetail(1, { server, routes: false });
    await fireEvent.press(await screen.findByTestId('event-join-leave'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Leave event' }));

    await waitFor(() => expect(toastMessage()).toBe('Team leaders cannot leave their teams.'));
    await waitFor(() => expect(screen.getByTestId('event-detail-pills-joined')).toBeTruthy());
    expect(screen.getByTestId('event-join-leave')).toBeTruthy();
  });
});

describe('a team event', () => {
  it('shows "Choose a team" instead of Join, and opens the teams', async () => {
    const { app } = await openDetail(1, { events: [teamEvent({ id: 1 })] });
    const button = await screen.findByTestId('event-join-choose');
    expect(button.props.accessibilityLabel).toBe('Choose a team');
    expect(screen.queryByTestId('event-join-join')).toBeNull();
    expect(screen.getByTestId('event-detail-pills-team')).toBeTruthy();

    await fireEvent.press(button);
    expect(app.router?.push).toHaveBeenCalledWith('/m/event/1/teams');
  });

  it('shows the team and Leave to a member', async () => {
    const state = teamEvent({ id: 1 }, { members: [[2, EMPLOYEE], [4]] });
    // The employee is the second person of the first team: a plain member.
    state.registrations.find((r) => r.person.staff_id === 'TEST0004')!.role = 'member';
    await openDetail(1, { events: [state] });
    expect(await screen.findByTestId('event-join-team-name')).toHaveTextContent("You're on Team 1");
    expect(screen.getByTestId('event-join-leave')).toBeTruthy();
    expect(screen.queryByTestId('event-join-choose')).toBeNull();
    expect(screen.getByTestId('event-detail-pills-joined')).toBeTruthy();
  });

  it('says "Team leaders cannot leave their team." to a team leader, with no Leave button', async () => {
    await openDetail(1, { events: [teamEvent({ id: 1 }, { members: [[EMPLOYEE, 3], [4]] })] });
    expect(await screen.findByTestId('event-join-leader')).toHaveTextContent('Team leaders cannot leave their team.');
    expect(screen.queryByTestId('event-join-leave')).toBeNull();
    expect(screen.getByTestId('event-join-team-name')).toHaveTextContent("You're on Team 1");
  });

  it('says the teams are final when HR filled them in and the person is not on one', async () => {
    const state = teamEvent({ id: 1, can: { join: false, leave: false, manage: false, broadcast: false, delete: false } });
    state.event.team = { count: 2, players_per_team: 3, join_mode: 'prefill' };
    await openDetail(1, { events: [state] });
    expect(await screen.findByTestId('event-join-reason')).toHaveTextContent('The teams for this event are final.');
    expect(screen.queryByTestId('event-join-choose')).toBeNull();
  });

  it('gives no way to choose a team once the event is over', async () => {
    await openDetail(1, { events: [teamEvent({ id: 1, starts_at: PAST_START, ends_at: PAST_END })] });
    expect(await screen.findByTestId('event-join-reason')).toHaveTextContent('This event has ended.');
    expect(screen.queryByTestId('event-join-choose')).toBeNull();
  });
});

describe('the Activity section', () => {
  const trail = [
    { at: '2099-03-01T10:12:00+05:00', at_label: 'Sun 1 Mar, 10:12', text: 'Sample Person 2 joined' },
    { at: '2099-03-01T09:00:00+05:00', at_label: 'Sun 1 Mar, 09:00', text: 'Sample Person 1 created the event' },
  ];

  it('shows the trail to the role Admin', async () => {
    const state = individual({ id: 1 });
    state.activity = trail;
    await openDetail(1, { events: [state], session: 'admin' });
    const section = await screen.findByTestId('event-detail-activity');
    const rows = within(section).getAllByTestId('event-detail-activity-row');
    expect(rows).toHaveLength(2);
    expect(within(section).getByText('Sample Person 2 joined')).toBeTruthy();
    expect(within(section).getByText('Sun 1 Mar, 10:12')).toBeTruthy();
  });

  it('is not there for anybody else: the server leaves the key out', async () => {
    const state = individual({ id: 1 });
    state.activity = trail;
    await openDetail(1, { events: [state], session: 'employee' });
    await screen.findByTestId('event-detail-name');
    expect(screen.queryByTestId('event-detail-activity')).toBeNull();
    expect(screen.queryByText('Activity')).toBeNull();
  });

  it('says "No activity yet" to an Admin when the trail is empty', async () => {
    const state = individual({ id: 1 });
    state.activity = [];
    await openDetail(1, { events: [state], session: 'admin' });
    expect(await screen.findByText('No activity yet')).toBeTruthy();
  });
});

describe('the states of the screen', () => {
  it('shows a skeleton with the real footprint while the first read runs, then the event', async () => {
    const server = createFakeServer();
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.get('/events/:id', async () => {
      await held;
      return ok(individual({ id: 1 }).event);
    });
    server.get('/events/:id/participants', ok({ mode: 'individual', participants: [], total: 0 }));
    await openDetail(1, { server, routes: false });

    expect(await screen.findByTestId('event-detail-skeleton')).toBeTruthy();
    expect(screen.queryByTestId('event-detail-name')).toBeNull();

    await act(async () => {
      release();
    });
    expect(await screen.findByTestId('event-detail-name')).toBeTruthy();
    expect(screen.queryByTestId('event-detail-skeleton')).toBeNull();
  });

  it('opens at once with the row of a list the person already saw, while the detail loads', async () => {
    const server = createFakeServer();
    server.get('/events/:id', () => new Promise(() => undefined));
    server.get('/events/:id/participants', () => new Promise(() => undefined));
    const client = createTestQueryClient();
    const row = parseEvent(individual({ id: 1, name: 'Row of the list' }).event)!;
    client.setQueryData(eventListKey('upcoming'), { pages: [{ data: [row], meta: {} }], pageParams: [undefined] });

    await openDetail(1, { server, routes: false, client });
    expect(await screen.findByTestId('event-detail-name')).toHaveTextContent('Row of the list');
    expect(screen.queryByTestId('event-detail-skeleton')).toBeNull();
  });

  it('says it could not find an event the server does not know', async () => {
    await openDetail(99, { events: [individual({ id: 1 })] });
    expect(await screen.findByTestId('event-detail-missing')).toBeTruthy();
    expect(screen.getByText("We couldn't find that event")).toBeTruthy();
  });

  it('says so when the route\'s id is not a number', async () => {
    await openDetail(null, { events: [individual({ id: 1 })] });
    expect(await screen.findByTestId('event-detail-missing')).toBeTruthy();
  });

  it('shows the no access state to a person without event.access, and asks nothing', async () => {
    const { server } = await openDetail(1, { events: [individual({ id: 1 })], caps: ['me.access'] });
    expect(await screen.findByTestId('event-detail-forbidden')).toBeTruthy();
    expect(server.requests('GET /events/:id')).toHaveLength(0);
  });

  it('shows the no access state when the server answers 403', async () => {
    const server = createFakeServer();
    server.get('/events/:id', apiError('forbidden', "You don't have access to this.", 403));
    server.get('/events/:id/participants', apiError('forbidden', "You don't have access to this.", 403));
    await openDetail(1, { server, routes: false });
    expect(await screen.findByTestId('event-detail-forbidden')).toBeTruthy();
  });

  it('shows an error with "Try again", and loads the event when it is pressed', async () => {
    const server = createFakeServer();
    let fail = true;
    server.get('/events/:id', () => (fail ? apiError('server_error', 'Something went wrong.', 500) : ok(individual({ id: 1 }).event)));
    server.get('/events/:id/participants', ok({ mode: 'individual', participants: [], total: 0 }));
    await openDetail(1, { server, routes: false });

    expect(await screen.findByTestId('event-detail-error')).toBeTruthy();
    fail = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('event-detail-name')).toBeTruthy();
  });

  it('shows "No connection" when the phone is offline and the event is not saved', async () => {
    const server = createFakeServer();
    server.get('/events/:id', () => new Promise(() => undefined));
    server.get('/events/:id/participants', () => new Promise(() => undefined));
    const { app } = await openDetail(1, { server, routes: false });
    await app.setOnline(false);
    expect(await screen.findByTestId('event-detail-offline')).toBeTruthy();
    expect(screen.getByText('No connection')).toBeTruthy();
  });

  it('says who is going could not be loaded, and tries again on request', async () => {
    const server = createFakeServer();
    let fail = true;
    server.get('/events/:id', ok(individual({ id: 1 }).event));
    server.get('/events/:id/participants', () =>
      fail ? apiError('server_error', 'Something went wrong.', 500) : ok({ mode: 'individual', participants: [{ person: person(2), joined_at: null }], total: 1 }),
    );
    await openDetail(1, { server, routes: false });
    expect(await screen.findByTestId('event-detail-people-error')).toBeTruthy();
    fail = false;
    await fireEvent.press(within(screen.getByTestId('event-detail-people-error')).getByRole('button', { name: 'Try again' }));
    expect(await within(await screen.findByTestId('event-detail-people')).findByText('Sample Person 2')).toBeTruthy();
  });
});

describe('a definite answer on a refresh, with the event already on screen', () => {
  it('says it could not find the event when a refresh answers 404, and offers no Join', async () => {
    const { app, portal } = await openDetail(1, { events: [individual({ id: 1, max_participants: 10 })] });
    await screen.findByTestId('event-join-join');
    portal.events.splice(0);
    await act(async () => {
      await app.client.refetchQueries();
    });
    expect(await screen.findByTestId('event-detail-missing')).toBeTruthy();
    expect(screen.queryByTestId('event-join-join')).toBeNull();
    expect(screen.queryByTestId('event-detail-name')).toBeNull();
  });

  it('shows the no access state when a refresh answers 403, and offers no Join', async () => {
    const server = createFakeServer();
    let forbidden = false;
    const refused = () => apiError('forbidden', "You don't have access to this.", 403);
    server.get('/events/:id', () => (forbidden ? refused() : ok(individual({ id: 1, max_participants: 10 }).event)));
    server.get('/events/:id/participants', () => (forbidden ? refused() : ok({ mode: 'individual', participants: [], total: 0 })));
    const { app } = await openDetail(1, { server, routes: false });
    await screen.findByTestId('event-join-join');
    forbidden = true;
    await act(async () => {
      await app.client.refetchQueries();
    });
    expect(await screen.findByTestId('event-detail-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('event-join-join')).toBeNull();
  });

  it('keeps the saved event on screen when a refresh fails in any other way', async () => {
    const server = createFakeServer();
    let fail = false;
    server.get('/events/:id', () => (fail ? apiError('server_error', 'Something went wrong.', 500) : ok(individual({ id: 1, max_participants: 10 }).event)));
    server.get('/events/:id/participants', () =>
      fail ? apiError('server_error', 'Something went wrong.', 500) : ok({ mode: 'individual', participants: [], total: 0 }),
    );
    const { app } = await openDetail(1, { server, routes: false });
    await screen.findByTestId('event-join-join');
    fail = true;
    await act(async () => {
      await app.client.refetchQueries();
    });
    expect(screen.getByTestId('event-detail-name')).toBeTruthy();
    expect(screen.getByTestId('event-join-join')).toBeTruthy();
    expect(screen.queryByTestId('event-detail-error')).toBeNull();
  });
});

describe('without a connection', () => {
  it('says who is going shows when the phone is back online, instead of a skeleton that never ends', async () => {
    const server = createFakeServer();
    server.get('/events/:id', ok(individual({ id: 1, name: 'Saved event' }).event));
    server.get('/events/:id/participants', () => new Promise(() => undefined));
    const { app } = await openDetail(1, { server, routes: false });
    expect(await screen.findByTestId('event-detail-name')).toHaveTextContent('Saved event');
    await app.setOnline(false);

    expect(await screen.findByTestId('event-detail-people-offline')).toHaveTextContent('Who is going shows when you are back online.');
    expect(screen.queryByTestId('event-detail-people-skeleton')).toBeNull();
  });

  it('keeps what is on screen under the offline note, and shows the join as waiting to send', async () => {
    const { app, server } = await openDetail(1, { events: [individual({ id: 1, max_participants: 10 })] });
    await screen.findByTestId('event-join-join');
    await app.setOnline(false);
    expect(await screen.findByTestId('event-detail-offline-banner')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('event-join-join'));
    expect(await screen.findByTestId('event-detail-pills-pending')).toBeTruthy();
    expect(screen.getByText('3 of 10 places taken')).toBeTruthy();
    expect(joinsOf(server)).toHaveLength(0);

    await app.setOnline(true);
    await waitFor(() => expect(joinsOf(server)).toHaveLength(1));
    await waitFor(() => expect(screen.queryByTestId('event-detail-pills-pending')).toBeNull());
    expect(screen.getByTestId('event-join-leave')).toBeTruthy();
  });

  it('puts the event back when the queued join is refused once the phone is back', async () => {
    const { app, server, portal } = await openDetail(1, { events: [individual({ id: 1, max_participants: 10 })] });
    await screen.findByTestId('event-join-join');
    await app.setOnline(false);
    await fireEvent.press(screen.getByTestId('event-join-join'));
    portal.events[0].event.status = 'closed';
    await app.setOnline(true);

    await waitFor(() => expect(toastMessage()).toBe('This event is not open for joining.'));
    expect(joinsOf(server)).toHaveLength(1);
    await waitFor(() => expect(screen.queryByTestId('event-join-leave')).toBeNull());
    expect(screen.queryByTestId('event-detail-pills-joined')).toBeNull();
  });
});

describe('the slot of part 2', () => {
  it('shows nothing of its own when nothing is registered', async () => {
    await openDetail(1, { events: [individual({ id: 1 })] });
    await screen.findByTestId('event-detail-name');
    expect(screen.queryByTestId('part2-actions')).toBeNull();
  });

  it('draws the registered block under the Join card, with the event and whether it is only a list row', async () => {
    const seen: DetailActionsProps[] = [];
    function Actions(props: DetailActionsProps) {
      seen.push(props);
      return <Text testID="part2-actions">{`Actions for ${props.event.name}`}</Text>;
    }
    setDetailActions(Actions);
    await openDetail(1, { events: [individual({ id: 1 })] });
    expect(await screen.findByTestId('part2-actions')).toHaveTextContent('Actions for Beach football');
    expect(seen[seen.length - 1].placeholder).toBe(false);
    expect(seen[seen.length - 1].event.id).toBe(1);
  });
});

describe('the bits the harness fixes', () => {
  it('uses the made-up employee for the person who joins', () => {
    expect(EMPLOYEE.staff_id).toBe('TEST0004');
    expect(wireEvent().id).toBe(1);
  });
});
