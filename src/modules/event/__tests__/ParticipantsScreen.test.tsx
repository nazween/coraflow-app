/**
 * Who is on an event (EVT-07) through the harness: a flat list with the join times for an individual event, one block for each
 * team for a team event, the total, and the states of the screen.
 */
import { act, fireEvent, screen, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, ok } from '@/testing';

import { openParticipants } from '../testing/open';
import { EMPLOYEE, individual, person, teamEvent } from '../testing/portal';

beforeEach(() => {
  resetNetMonitor();
});

describe('an individual event', () => {
  it('lists everybody with the time they joined and their department, in the order they joined', async () => {
    await openParticipants(1, { events: [individual({ id: 1 }, [5, 2, 3])] });
    const list = await screen.findByTestId('event-participants-people');
    const rows = within(list).getAllByTestId('event-participants-people-row');
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getByText('Sample Person 5')).toBeTruthy();
    expect(within(rows[1]).getByText('Sample Person 2')).toBeTruthy();
    expect(within(rows[2]).getByText('Sample Person 3')).toBeTruthy();
    expect(within(rows[0]).getByText('Joined Sun 1 Mar, 01:15 · Housekeeping')).toBeTruthy();
    expect(within(rows[1]).getByText('Joined Sun 1 Mar, 02:15 · Front Office')).toBeTruthy();
  });

  it('says the total at the top', async () => {
    await openParticipants(1, { events: [individual({ id: 1 }, [2, 3, 4])] });
    expect(await screen.findByTestId('event-participants-total')).toHaveTextContent('3 people in all');
  });

  it('says "1 person in all" for a single person', async () => {
    await openParticipants(1, { events: [individual({ id: 1 }, [2])] });
    expect(await screen.findByTestId('event-participants-total')).toHaveTextContent('1 person in all');
  });

  it('shows the signed-in person among the rest, like anybody else', async () => {
    await openParticipants(1, { events: [individual({ id: 1 }, [2, EMPLOYEE])] });
    const list = await screen.findByTestId('event-participants-people');
    expect(within(list).getByText('Test Employee')).toBeTruthy();
  });

  it('reads a row as the name, the line under it and the staff ID', async () => {
    await openParticipants(1, { events: [individual({ id: 1 }, [2])] });
    const list = await screen.findByTestId('event-participants-people');
    expect(within(list).getByLabelText('Sample Person 2, Joined Sun 1 Mar, 01:15 · Front Office, TEST0702')).toBeTruthy();
  });

  it('leaves out the time for a person the server holds no time for', async () => {
    const server = createFakeServer();
    server.get('/events/:id/participants', ok({ mode: 'individual', participants: [{ person: person(2), joined_at: null }], total: 1 }));
    await openParticipants(1, { server, routes: false });
    expect(await screen.findByText('Front Office')).toBeTruthy();
    expect(screen.queryByText(/^Joined/)).toBeNull();
  });

  it('says nobody has joined yet', async () => {
    await openParticipants(1, { events: [individual({ id: 1 }, [])] });
    expect(await screen.findByTestId('event-participants-empty')).toBeTruthy();
    expect(screen.getByTestId('event-participants-total')).toHaveTextContent('Nobody has joined yet.');
  });
});

describe('a team event', () => {
  it('has one block for each team, with its members and how full it is', async () => {
    await openParticipants(1, { events: [teamEvent({ id: 1 }, { members: [[2, 3], [4]], names: ['Reef Sharks', null] }, 3)] });
    const first = await screen.findByTestId('event-participants-team-11');
    expect(within(first).getByText('Reef Sharks')).toBeTruthy();
    expect(within(first).getByText('2 of 3')).toBeTruthy();
    expect(within(first).getByText('Sample Person 2')).toBeTruthy();
    expect(within(first).getByText('Sample Person 3')).toBeTruthy();

    const second = screen.getByTestId('event-participants-team-12');
    expect(within(second).getByText('Team 2')).toBeTruthy();
    expect(within(second).getByText('1 of 3')).toBeTruthy();
    expect(within(second).getByText('Sample Person 4')).toBeTruthy();
    expect(within(second).queryByText('Sample Person 2')).toBeNull();
  });

  it('marks the leader of each team with a word, not a colour', async () => {
    await openParticipants(1, { events: [teamEvent({ id: 1 }, { members: [[2, 3], [4]] })] });
    const first = await screen.findByTestId('event-participants-team-11');
    const rows = within(first).getAllByTestId('event-participants-team-11-people-row');
    expect(within(rows[0]).getByText('Leader')).toBeTruthy();
    expect(within(rows[1]).queryByText('Leader')).toBeNull();
    expect(within(screen.getByTestId('event-participants-team-12')).getByText('Leader')).toBeTruthy();
  });

  it('says the total at the top', async () => {
    await openParticipants(1, { events: [teamEvent({ id: 1 }, { members: [[2, 3], [4]] })] });
    expect(await screen.findByTestId('event-participants-total')).toHaveTextContent('3 people in all');
  });

  it('says a team has nobody yet', async () => {
    await openParticipants(1, { events: [teamEvent({ id: 1 }, { members: [[], [4]] })] });
    const empty = await screen.findByTestId('event-participants-team-11');
    expect(within(empty).getByText('Nobody has joined this team.')).toBeTruthy();
  });

  it('does not call the event empty when it has teams but nobody on them: it still shows the teams', async () => {
    await openParticipants(1, { events: [teamEvent({ id: 1 }, { members: [[], []] })] });
    expect(await screen.findByTestId('event-participants-team-11')).toBeTruthy();
    expect(screen.getByTestId('event-participants-team-12')).toBeTruthy();
    expect(screen.getByTestId('event-participants-total')).toHaveTextContent('Nobody has joined yet.');
  });
});

describe('the states of the screen', () => {
  it('shows a skeleton while the first read runs', async () => {
    const server = createFakeServer();
    server.get('/events/:id/participants', () => new Promise(() => undefined));
    await openParticipants(1, { server, routes: false });
    expect(await screen.findByTestId('event-participants-skeleton')).toBeTruthy();
  });

  it('says it could not find an event the server does not know', async () => {
    await openParticipants(99, { events: [individual({ id: 1 })] });
    expect(await screen.findByTestId('event-participants-missing')).toBeTruthy();
  });

  it('says so when the route\'s id is not a number', async () => {
    await openParticipants(null, { events: [individual({ id: 1 })] });
    expect(await screen.findByTestId('event-participants-missing')).toBeTruthy();
  });

  it('shows the no access state to a person without event.access, and asks nothing', async () => {
    const { server } = await openParticipants(1, { events: [individual({ id: 1 })], caps: ['me.access'] });
    expect(await screen.findByTestId('event-participants-forbidden')).toBeTruthy();
    expect(server.requests('GET /events/:id/participants')).toHaveLength(0);
  });

  it('shows the no access state when the server answers 403', async () => {
    const server = createFakeServer();
    server.get('/events/:id/participants', apiError('forbidden', "You don't have access to this.", 403));
    await openParticipants(1, { server, routes: false });
    expect(await screen.findByTestId('event-participants-forbidden')).toBeTruthy();
  });

  it('shows an error with "Try again", and loads the list when it is pressed', async () => {
    const server = createFakeServer();
    let fail = true;
    server.get('/events/:id/participants', () =>
      fail ? apiError('server_error', 'Something went wrong.', 500) : ok({ mode: 'individual', participants: [{ person: person(2), joined_at: null }], total: 1 }),
    );
    await openParticipants(1, { server, routes: false });
    expect(await screen.findByTestId('event-participants-error')).toBeTruthy();
    fail = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Sample Person 2')).toBeTruthy();
  });

  it('shows "No connection" when the phone is offline and the list is not saved', async () => {
    const server = createFakeServer();
    server.get('/events/:id/participants', () => new Promise(() => undefined));
    const { app } = await openParticipants(1, { server, routes: false });
    await app.setOnline(false);
    expect(await screen.findByTestId('event-participants-offline')).toBeTruthy();
  });

  it('keeps the list under the offline note when the phone loses its connection', async () => {
    const { app } = await openParticipants(1, { events: [individual({ id: 1 }, [2, 3])] });
    await screen.findByTestId('event-participants-people');
    await app.setOnline(false);
    expect(await screen.findByTestId('event-participants-offline-banner')).toBeTruthy();
    expect(screen.getByTestId('event-participants-people')).toBeTruthy();
  });
});

describe('a definite answer on a refresh, with the list already on screen', () => {
  it('says it could not find the event when a refresh answers 404, and no names stay on screen', async () => {
    const { app, portal } = await openParticipants(1, { events: [individual({ id: 1 }, [2, 3])] });
    await screen.findByTestId('event-participants-people');
    portal.events.splice(0);
    await act(async () => {
      await app.client.refetchQueries();
    });
    expect(await screen.findByTestId('event-participants-missing')).toBeTruthy();
    expect(screen.queryByText('Sample Person 2')).toBeNull();
  });

  it('shows the no access state when a refresh answers 403, and no names stay on screen', async () => {
    const server = createFakeServer();
    let forbidden = false;
    server.get('/events/:id/participants', () =>
      forbidden
        ? apiError('forbidden', "You don't have access to this.", 403)
        : ok({ mode: 'individual', participants: [{ person: person(2), joined_at: null }], total: 1 }),
    );
    const { app } = await openParticipants(1, { server, routes: false });
    await screen.findByText('Sample Person 2');
    forbidden = true;
    await act(async () => {
      await app.client.refetchQueries();
    });
    expect(await screen.findByTestId('event-participants-forbidden')).toBeTruthy();
    expect(screen.queryByText('Sample Person 2')).toBeNull();
  });
});
