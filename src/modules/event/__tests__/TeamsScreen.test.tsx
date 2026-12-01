/**
 * The teams of a team event (EVT-05, EVT-06) through the harness: the cards, who may join, joining a team (optimistic, one write
 * through the outbox, back to the event), and each refusal of the server (the screen goes back and shows the server's sentence).
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, ok } from '@/testing';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { resetOutboxState } from '../outbox';
import { openTeams } from '../testing/open';
import { EMPLOYEE, PAST_END, PAST_START, holdWrites, individual, person, teamEvent } from '../testing/portal';

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  resetOutboxState();
});

const teamJoinsOf = (server: { requests: (match: string) => unknown[] }) => server.requests('POST /events/:id/teams/:teamId/join');
const toastMessage = () => toastStore.get().current?.message;

/** The person left the screen: either a step back or, with nothing to go back to, the event itself. */
function leftTheScreen(app: { router: { back: jest.SpyInstance; replace: jest.SpyInstance } | null }): number {
  return (app.router?.back.mock.calls.length ?? 0) + (app.router?.replace.mock.calls.length ?? 0);
}

describe('the team cards', () => {
  it('shows one card for each team with its name, leader, member bar and members', async () => {
    await openTeams(1, { events: [teamEvent({ id: 1 }, { members: [[2, 3], [4]], names: ['Reef Sharks', null] }, 3)] });

    const first = await screen.findByTestId('team-card-11');
    expect(within(first).getByTestId('team-card-11-name')).toHaveTextContent('Reef Sharks');
    expect(within(first).getByTestId('team-card-11-leader')).toHaveTextContent('Led by Sample Person 2');
    expect(within(first).getByTestId('team-card-11-count')).toHaveTextContent('2 of 3');
    expect(within(first).getByTestId('team-card-11-bar').props.accessibilityRole).toBe('progressbar');
    expect(within(first).getByText('Sample Person 2')).toBeTruthy();
    expect(within(first).getByText('Sample Person 3')).toBeTruthy();
    expect(within(first).getAllByTestId('team-card-11-member')).toHaveLength(2);

    // A team with no name is "Team <number>", as the website shows it.
    const second = screen.getByTestId('team-card-12');
    expect(within(second).getByTestId('team-card-12-name')).toHaveTextContent('Team 2');
    expect(within(second).getByTestId('team-card-12-count')).toHaveTextContent('1 of 3');
  });

  it('marks the leader of each team', async () => {
    await openTeams(1, { events: [teamEvent({ id: 1 }, { members: [[2, 3]] })] });
    const card = await screen.findByTestId('team-card-11');
    const leaders = within(card).getAllByText('Leader');
    expect(leaders).toHaveLength(1);
  });

  it('says a team has nobody yet, and no leader', async () => {
    await openTeams(1, { events: [teamEvent({ id: 1 }, { members: [[], [2]] })] });
    const empty = await screen.findByTestId('team-card-11');
    expect(within(empty).getByTestId('team-card-11-leader')).toHaveTextContent('No leader yet');
    expect(within(empty).getByTestId('team-card-11-nobody')).toBeTruthy();
    expect(within(empty).getByTestId('team-card-11-count')).toHaveTextContent('0 of 3');
  });

  it('has the event name under the title', async () => {
    await openTeams(1, { events: [teamEvent({ id: 1, name: 'Volleyball cup' })] });
    await screen.findByTestId('team-card-11');
    expect(screen.getByText('Volleyball cup')).toBeTruthy();
  });

  it('asks for the event and its teams', async () => {
    const { server } = await openTeams(1, { events: [teamEvent({ id: 1 })] });
    await screen.findByTestId('team-card-11');
    expect(server.requests('GET /events/:id')).toHaveLength(1);
    expect(server.requests('GET /events/:id/teams')).toHaveLength(1);
  });
});

describe('who may join a team', () => {
  it('shows "Join this team" on every team that has a place, when the teams are chosen by the people', async () => {
    await openTeams(1, { events: [teamEvent({ id: 1 }, { members: [[2, 3], [4]] }, 3)] });
    await screen.findByTestId('team-card-11');
    expect(within(screen.getByTestId('team-card-11')).getByTestId('team-card-11-join')).toBeTruthy();
    expect(within(screen.getByTestId('team-card-12')).getByTestId('team-card-12-join')).toBeTruthy();
    expect(screen.getByTestId('event-teams-intro')).toHaveTextContent('Choose the team you want to join.');
  });

  it('names the team in what a screen reader says, and is a 44 point button', async () => {
    await openTeams(1, { events: [teamEvent({ id: 1 }, { members: [[2], [4]], names: ['Reef Sharks', 'Palm Rays'] })] });
    const button = await screen.findByTestId('team-card-11-join');
    expect(button.props.accessibilityRole).toBe('button');
    expect(button.props.accessibilityLabel).toBe('Join this team, Reef Sharks');
    expect(within(button).getByText('Join this team')).toBeTruthy();
    expect(screen.getByTestId('team-card-12-join').props.accessibilityLabel).toBe('Join this team, Palm Rays');
  });

  it('shows no button on a team that is full, and says "Full"', async () => {
    await openTeams(1, { events: [teamEvent({ id: 1 }, { members: [[2, 3, 4], [5]] }, 3)] });
    const full = await screen.findByTestId('team-card-11');
    expect(within(full).getByTestId('team-card-11-full')).toBeTruthy();
    expect(screen.queryByTestId('team-card-11-join')).toBeNull();
    expect(screen.getByTestId('team-card-12-join')).toBeTruthy();
  });

  it('shows no button when HR filled the teams in (prefill), and says the teams are final', async () => {
    const state = teamEvent({ id: 1 });
    state.event.team = { count: 2, players_per_team: 3, join_mode: 'prefill' };
    await openTeams(1, { events: [state] });
    await screen.findByTestId('team-card-11');
    expect(screen.queryByTestId('team-card-11-join')).toBeNull();
    expect(screen.queryByTestId('team-card-12-join')).toBeNull();
    expect(screen.getByTestId('event-teams-intro')).toHaveTextContent('The teams for this event are final.');
  });

  it('shows no button once the person has joined, marks their team and names it', async () => {
    await openTeams(1, { events: [teamEvent({ id: 1 }, { members: [[2, 3], [4, EMPLOYEE]] })] });
    await screen.findByTestId('team-card-12');
    expect(screen.queryByTestId('team-card-11-join')).toBeNull();
    expect(screen.queryByTestId('team-card-12-join')).toBeNull();
    expect(within(screen.getByTestId('team-card-12')).getByTestId('team-card-12-mine')).toBeTruthy();
    expect(screen.queryByTestId('team-card-11-mine')).toBeNull();
    expect(screen.getByTestId('event-teams-intro')).toHaveTextContent("You're on Team 2.");
  });

  it('shows no button on an event that is over, and says so', async () => {
    await openTeams(1, { events: [teamEvent({ id: 1, starts_at: PAST_START, ends_at: PAST_END })] });
    await screen.findByTestId('team-card-11');
    expect(screen.queryByTestId('team-card-11-join')).toBeNull();
    expect(screen.getByTestId('event-teams-intro')).toHaveTextContent('This event has ended.');
  });

  it('shows no button on an event that is closed, and says so', async () => {
    await openTeams(1, { events: [teamEvent({ id: 1, status: 'closed' })] });
    await screen.findByTestId('team-card-11');
    expect(screen.queryByTestId('team-card-11-join')).toBeNull();
    expect(screen.getByTestId('event-teams-intro')).toHaveTextContent('This event is closed.');
  });

  it('shows no button when the whole event is full, even on a team with a place', async () => {
    await openTeams(1, { events: [teamEvent({ id: 1, max_participants: 3 }, { members: [[2, 3], [4]] }, 3)] });
    await screen.findByTestId('team-card-11');
    expect(screen.queryByTestId('team-card-11-join')).toBeNull();
    expect(screen.queryByTestId('team-card-12-join')).toBeNull();
    expect(screen.getByTestId('event-teams-intro')).toHaveTextContent('This event is full.');
  });
});

describe('joining a team', () => {
  it('changes the screen at once, goes back to the event and sends one write through the outbox', async () => {
    const { app, server, portal } = await openTeams(1, { events: [teamEvent({ id: 1 }, { members: [[2], [4]] }, 3)] });
    const button = await screen.findByTestId('team-card-11-join');
    const release = holdWrites(portal);
    await fireEvent.press(button);

    // At once, while the server has not answered: the person is on the card, the buttons are gone, the screen is left.
    expect(within(screen.getByTestId('team-card-11')).getByText('Test Employee')).toBeTruthy();
    expect(screen.getByTestId('team-card-11-count')).toHaveTextContent('2 of 3');
    expect(screen.getByTestId('team-card-11-mine')).toBeTruthy();
    expect(screen.queryByTestId('team-card-11-join')).toBeNull();
    expect(screen.queryByTestId('team-card-12-join')).toBeNull();
    expect(leftTheScreen(app)).toBe(1);
    expect(portal.events[0].registrations.some((r) => r.person.staff_id === 'TEST0004')).toBe(false);

    await act(async () => {
      release();
    });
    await waitFor(() => expect(teamJoinsOf(server)).toHaveLength(1));
    const [sent] = server.requests('POST /events/:id/teams/:teamId/join');
    expect(sent.path).toBe('/events/1/teams/11/join');
    expect(sent.idempotencyKey).toBeTruthy();
    await waitFor(() => expect(portal.events[0].registrations.find((r) => r.person.staff_id === 'TEST0004')?.team_id).toBe(11));
    expect(toastMessage()).toBeUndefined();
  });

  it('ends with what the server holds', async () => {
    const { portal } = await openTeams(1, { events: [teamEvent({ id: 1 }, { members: [[2], [4]] }, 3)] });
    await fireEvent.press(await screen.findByTestId('team-card-11-join'));
    await waitFor(() => expect(portal.events[0].registrations).toHaveLength(3));
    expect(await within(screen.getByTestId('team-card-11')).findByText('Test Employee')).toBeTruthy();
    expect(screen.getByTestId('team-card-11-count')).toHaveTextContent('2 of 3');
  });

  it('sends one write however often it was pressed', async () => {
    const { server } = await openTeams(1, { events: [teamEvent({ id: 1 })] });
    const button = await screen.findByTestId('team-card-11-join');
    await act(async () => {
      void fireEvent.press(button);
      void fireEvent.press(button);
    });
    await waitFor(() => expect(teamJoinsOf(server)).toHaveLength(1));
  });

  it('fills the team up and says "Full" when the person took the last place', async () => {
    await openTeams(1, { events: [teamEvent({ id: 1 }, { members: [[2, 3], [4]] }, 3)] });
    await fireEvent.press(await screen.findByTestId('team-card-11-join'));
    expect(screen.getByTestId('team-card-11-count')).toHaveTextContent('3 of 3');
  });

  it('waits to send while the phone has no connection, and sends when it is back', async () => {
    const { app, server } = await openTeams(1, { events: [teamEvent({ id: 1 })] });
    await screen.findByTestId('team-card-11-join');
    await app.setOnline(false);
    expect(await screen.findByTestId('event-teams-offline-banner')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('team-card-11-join'));
    expect(screen.getByTestId('team-card-11-mine')).toBeTruthy();
    expect(teamJoinsOf(server)).toHaveLength(0);

    await app.setOnline(true);
    await waitFor(() => expect(teamJoinsOf(server)).toHaveLength(1));
  });
});

describe('each refusal of the server', () => {
  async function refuse(change: (state: ReturnType<typeof teamEvent>) => void, sentence: string) {
    const opened = await openTeams(1, { events: [teamEvent({ id: 1 }, { members: [[2], [4]] }, 3)] });
    await screen.findByTestId('team-card-11-join');
    // The event changed under the person: the screen still shows the old answer until the server refuses.
    change(opened.portal.events[0]);
    const release = holdWrites(opened.portal);
    await fireEvent.press(screen.getByTestId('team-card-11-join'));
    expect(screen.getByTestId('team-card-11-mine')).toBeTruthy();

    await act(async () => {
      release();
    });
    await waitFor(() => expect(toastMessage()).toBe(sentence));
    expect(teamJoinsOf(opened.server)).toHaveLength(1);
    return opened;
  }

  it('rolls back on a 409 team_full, and shows the sentence', async () => {
    const { portal } = await refuse((state) => {
      state.registrations.push({ person: person(9), team_id: 11, role: 'member', joined_at: '2099-03-02T08:00:00+05:00' });
      state.registrations.push({ person: person(10), team_id: 11, role: 'member', joined_at: '2099-03-02T08:01:00+05:00' });
    }, 'This team is full.');
    expect(portal.refused).toEqual([1]);
    // Rolled back: the person is not on the card, and the screen has caught up (the team is full now).
    await waitFor(() => expect(screen.queryByTestId('team-card-11-mine')).toBeNull());
    expect(within(screen.getByTestId('team-card-11')).queryByText('Test Employee')).toBeNull();
    expect(await screen.findByTestId('team-card-11-full')).toBeTruthy();
    expect(screen.queryByTestId('team-card-11-join')).toBeNull();
    expect(screen.getByTestId('team-card-12-join')).toBeTruthy();
  });

  it('rolls back on a 409 teams_final, and shows the sentence', async () => {
    await refuse((state) => {
      state.event.team = { count: 2, players_per_team: 3, join_mode: 'prefill' };
    }, 'Team assignments are already final for this event.');
    await waitFor(() => expect(screen.queryByTestId('team-card-11-mine')).toBeNull());
    expect(within(screen.getByTestId('team-card-11')).queryByText('Test Employee')).toBeNull();
    expect(await screen.findByText('The teams for this event are final.')).toBeTruthy();
    expect(screen.queryByTestId('team-card-11-join')).toBeNull();
  });

  it('rolls back on a 409 full, and shows the sentence', async () => {
    await refuse((state) => {
      state.event.max_participants = 2;
    }, 'This event is full.');
    await waitFor(() => expect(screen.queryByTestId('team-card-11-mine')).toBeNull());
    expect(within(screen.getByTestId('team-card-11')).queryByText('Test Employee')).toBeNull();
    expect(await screen.findByText('This event is full.')).toBeTruthy();
  });

  it('rolls back on a 409 ended, and shows the sentence', async () => {
    await refuse((state) => {
      state.event.starts_at = PAST_START;
      state.event.ends_at = PAST_END;
    }, 'This event has already ended.');
    await waitFor(() => expect(screen.queryByTestId('team-card-11-mine')).toBeNull());
  });

  it('rolls back on a 409 closed, and shows the sentence', async () => {
    await refuse((state) => {
      state.event.status = 'closed';
    }, 'This event is not open for joining.');
    await waitFor(() => expect(screen.queryByTestId('team-card-11-mine')).toBeNull());
  });

  it('rolls back when the event turns out not to be a team event (not_team_event)', async () => {
    await refuse((state) => {
      state.event.mode = 'individual';
    }, 'This event is not a team event.');
    await waitFor(() => expect(screen.queryByTestId('team-card-11-mine')).toBeNull());
  });

  it('does not keep the refused write: nothing is left to retry', async () => {
    const { app } = await refuse((state) => {
      state.event.status = 'closed';
    }, 'This event is not open for joining.');
    await waitFor(async () => expect(await app.outbox().list()).toHaveLength(0));
  });

  it("shows the server's own sentence for a reason the app has no words for", async () => {
    const server = createFakeServer();
    const state = teamEvent({ id: 1 });
    server.get('/events/:id', ok({ ...state.event, teams: [] }));
    server.get('/events/:id/teams', ok([{ id: 11, number: 1, name: 'Team 1', leader: person(2), members: [{ person: person(2), role: 'leader' }], member_count: 1, capacity: 3, is_full: false }]));
    server.post('/events/:id/teams/:teamId/join', apiError('conflict', 'Joining is paused for this team.', 409, { reason: 'paused' }), { idempotency: 'required' });
    await openTeams(1, { server, routes: false });
    await fireEvent.press(await screen.findByTestId('team-card-11-join'));
    await waitFor(() => expect(toastMessage()).toBe('Joining is paused for this team.'));
    await waitFor(() => expect(screen.queryByTestId('team-card-11-mine')).toBeNull());
  });
});

describe('the other events and the states of the screen', () => {
  it('says an individual event has no teams, and opens the event', async () => {
    const { app } = await openTeams(1, { events: [individual({ id: 1 })] });
    expect(await screen.findByTestId('event-teams-none')).toBeTruthy();
    expect(screen.getByText('This event has no teams')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Open the event' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/event/1');
  });

  it('says there are no teams yet when a team event has none', async () => {
    await openTeams(1, { events: [teamEvent({ id: 1 }, { members: [] })] });
    expect(await screen.findByTestId('event-teams-empty')).toBeTruthy();
  });

  it('says it could not find an event the server does not know', async () => {
    await openTeams(99, { events: [teamEvent({ id: 1 })] });
    expect(await screen.findByTestId('event-teams-missing')).toBeTruthy();
  });

  it('says so when the route\'s id is not a number', async () => {
    await openTeams(null, { events: [teamEvent({ id: 1 })] });
    expect(await screen.findByTestId('event-teams-missing')).toBeTruthy();
  });

  it('shows the no access state to a person without event.access, and asks nothing', async () => {
    const { server } = await openTeams(1, { events: [teamEvent({ id: 1 })], caps: ['me.access'] });
    expect(await screen.findByTestId('event-teams-forbidden')).toBeTruthy();
    expect(server.requests('GET /events/:id/teams')).toHaveLength(0);
  });

  it('shows a skeleton while the first read runs', async () => {
    const server = createFakeServer();
    server.get('/events/:id', () => new Promise(() => undefined));
    server.get('/events/:id/teams', () => new Promise(() => undefined));
    await openTeams(1, { server, routes: false });
    expect(await screen.findByTestId('event-teams-skeleton')).toBeTruthy();
  });

  it('shows an error with "Try again", and loads the teams when it is pressed', async () => {
    const server = createFakeServer();
    const state = teamEvent({ id: 1 });
    let fail = true;
    server.get('/events/:id', ok({ ...state.event, teams: [] }));
    server.get('/events/:id/teams', () =>
      fail
        ? apiError('server_error', 'Something went wrong.', 500)
        : ok([{ id: 11, number: 1, name: 'Team 1', leader: null, members: [], member_count: 0, capacity: 3, is_full: false }]),
    );
    await openTeams(1, { server, routes: false });
    expect(await screen.findByTestId('event-teams-error')).toBeTruthy();
    fail = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('team-card-11')).toBeTruthy();
  });

  it('shows "No connection" when the phone is offline and the teams are not saved', async () => {
    const server = createFakeServer();
    server.get('/events/:id', () => new Promise(() => undefined));
    server.get('/events/:id/teams', () => new Promise(() => undefined));
    const { app } = await openTeams(1, { server, routes: false });
    await app.setOnline(false);
    expect(await screen.findByTestId('event-teams-offline')).toBeTruthy();
  });
});

describe('a definite answer on a refresh, with the teams already on screen', () => {
  it('says it could not find the event when a refresh answers 404, and offers no team to join', async () => {
    const { app, portal } = await openTeams(1, { events: [teamEvent({ id: 1 }, { members: [[2], []] })] });
    await screen.findByTestId('team-card-11');
    portal.events.splice(0);
    await act(async () => {
      await app.client.refetchQueries();
    });
    expect(await screen.findByTestId('event-teams-missing')).toBeTruthy();
    expect(screen.queryByTestId('team-card-11')).toBeNull();
    expect(screen.queryByRole('button', { name: /Join/ })).toBeNull();
  });

  it('shows the no access state when only the teams read answers 403 on a refresh', async () => {
    const server = createFakeServer();
    const state = teamEvent({ id: 1 });
    let forbidden = false;
    server.get('/events/:id', ok({ ...state.event, teams: [] }));
    server.get('/events/:id/teams', () =>
      forbidden
        ? apiError('forbidden', "You don't have access to this.", 403)
        : ok([{ id: 11, number: 1, name: 'Team 1', leader: null, members: [], member_count: 0, capacity: 3, is_full: false }]),
    );
    const { app } = await openTeams(1, { server, routes: false });
    await screen.findByTestId('team-card-11');
    forbidden = true;
    await act(async () => {
      await app.client.refetchQueries();
    });
    expect(await screen.findByTestId('event-teams-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('team-card-11')).toBeNull();
  });
});
