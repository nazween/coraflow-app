/**
 * The upcoming and the past events (EVT-01, EVT-02) through the harness: the cards and their states, the link to the past events,
 * the history list, the empty, error, offline and no-access states, and the button part 2 puts in the header.
 */
import React from 'react';
import { Text } from 'react-native';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, page } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import { fetchEvents, joinEntry } from '../api';
import { resetOutboxState } from '../outbox';
import { resetSlots, setHubHeaderAction } from '../slots';
import { openHistory, openUpcoming } from '../testing/open';
import { EMPLOYEE, PAST_END, PAST_START, individual, teamEvent, wireEvent } from '../testing/portal';

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  resetOutboxState();
});

afterEach(() => {
  resetSlots();
});

describe('the upcoming list', () => {
  it('shows one card for each event with its date block, name, type, place, time and places', async () => {
    await openUpcoming({
      events: [
        individual({ id: 1, name: 'Beach football', type: 'Sport', location: 'Sample Beach', max_participants: 20 }, [2, 3, 4]),
        individual({ id: 2, name: 'Quiz night', type: 'Party', location: 'Sample Lounge', starts_at: '2099-03-15T20:00:00+05:00', ends_at: null }, [2]),
      ],
    });

    const first = await screen.findByTestId('event-card-1');
    expect(within(first).getByTestId('event-card-1-name')).toHaveTextContent('Beach football');
    expect(within(first).getByTestId('event-card-1-type')).toHaveTextContent('Sport');
    expect(within(first).getByTestId('event-card-1-location')).toHaveTextContent('Sample Beach');
    expect(within(first).getByTestId('event-card-1-when')).toHaveTextContent('Sat 14 Mar, 14:00 to 16:00');
    expect(within(first).getByText('3 of 20 places taken')).toBeTruthy();
    const block = within(first).getByTestId('event-card-1-date', { includeHiddenElements: true });
    expect(within(block).getByText('14', { includeHiddenElements: true })).toBeTruthy();
    expect(within(block).getByText('MAR', { includeHiddenElements: true })).toBeTruthy();

    const second = screen.getByTestId('event-card-2');
    expect(within(second).getByTestId('event-card-2-when')).toHaveTextContent('Sun 15 Mar, 20:00');
    expect(within(second).getByText('1 of 10 places taken')).toBeTruthy();
  });

  it('reads each card as one sentence, with its statuses at the end', async () => {
    await openUpcoming({ events: [individual({ id: 1 }, [2, EMPLOYEE])] });
    const card = await screen.findByTestId('event-card-1');
    expect(card.props.accessibilityRole).toBe('button');
    expect(card.props.accessibilityLabel).toBe('Beach football, Sport, Sat 14 Mar, 14:00 to 16:00, Sample Beach, 2 of 10 places taken, Joined');
  });

  it('shows "Joined" on an event the person is on, and nothing on one they are not', async () => {
    await openUpcoming({ events: [individual({ id: 1 }, [2, EMPLOYEE]), individual({ id: 2 }, [2])] });
    expect(await screen.findByTestId('event-card-1-pills-joined')).toBeTruthy();
    expect(screen.queryByTestId('event-card-2-pills-joined')).toBeNull();
    expect(screen.queryByTestId('event-card-2-pills')).toBeNull();
  });

  it('shows "Team event" on a team event', async () => {
    await openUpcoming({ events: [teamEvent({ id: 3 }), individual({ id: 1 })] });
    const pill = await screen.findByTestId('event-card-3-pills-team');
    expect(within(pill).getByText('Team event')).toBeTruthy();
    expect(screen.queryByTestId('event-card-1-pills-team')).toBeNull();
  });

  it('shows "Full" when no place is left', async () => {
    await openUpcoming({ events: [individual({ id: 1, max_participants: 2 }, [2, 3])] });
    expect(await screen.findByTestId('event-card-1-pills-full')).toBeTruthy();
    expect(screen.getByText('2 of 2 places taken')).toBeTruthy();
  });

  it('shows a dash-free "Date to be confirmed" and a calendar icon for an event with no readable date', async () => {
    const server = createFakeServer();
    server.get('/events', page([wireEvent({ id: 1, starts_at: null, ends_at: null })]));
    await openUpcoming({ server, routes: false });
    const card = await screen.findByTestId('event-card-1');
    expect(within(card).getByTestId('event-card-1-when')).toHaveTextContent('Date to be confirmed');
    expect(within(card).queryByTestId('event-card-1-date-day')).toBeNull();
  });

  it('shows "Waiting to send" on an event with a join still on its way', async () => {
    const { app } = await openUpcoming({ events: [individual({ id: 1 })] });
    await screen.findByTestId('event-card-1');
    await app.setOnline(false);
    await act(async () => {
      await app.outbox().enqueue(joinEntry(1));
    });
    expect(await screen.findByTestId('event-card-1-pills-pending')).toBeTruthy();
    expect(screen.getByTestId('event-card-1').props.accessibilityLabel).toContain('Waiting to send');
  });

  it('does not list an event that is over, or closed', async () => {
    await openUpcoming({
      events: [individual({ id: 1, name: 'Still to come' }), individual({ id: 2, name: 'Long gone', starts_at: PAST_START, ends_at: PAST_END }), individual({ id: 3, name: 'Shut', status: 'closed' })],
    });
    expect(await screen.findByTestId('event-card-1')).toBeTruthy();
    expect(screen.queryByTestId('event-card-2')).toBeNull();
    expect(screen.queryByTestId('event-card-3')).toBeNull();
  });

  it('opens an event when its card is pressed', async () => {
    const { app } = await openUpcoming({ events: [individual({ id: 7 })] });
    await fireEvent.press(await screen.findByTestId('event-card-7'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/event/7');
  });

  it('opens the past events from the "Past events" link', async () => {
    const { app } = await openUpcoming({ events: [individual({ id: 1 })] });
    const link = await screen.findByTestId('event-past-link');
    expect(link.props.accessibilityRole).toBe('button');
    await fireEvent.press(link);
    expect(app.router?.push).toHaveBeenCalledWith('/m/event/history');
  });

  it('asks the server for the upcoming scope', async () => {
    const { server } = await openUpcoming({ events: [individual({ id: 1 })] });
    await screen.findByTestId('event-card-1');
    const requests = server.requests('GET /events');
    expect(requests).toHaveLength(1);
    expect(requests[0].query).toEqual({ scope: 'upcoming' });
  });
});

describe('the states of the upcoming list', () => {
  it('says there are no upcoming events, and still offers the past ones', async () => {
    await openUpcoming({ events: [] });
    expect(await screen.findByText('No upcoming events')).toBeTruthy();
    expect(screen.getByTestId('event-past-link')).toBeTruthy();
  });

  it('shows skeleton cards while the first page loads', async () => {
    const server = createFakeServer();
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.get('/events', async () => {
      await held;
      return page([wireEvent({ id: 1 })]);
    });
    await openUpcoming({ server, routes: false });
    expect(await screen.findByTestId('event-list-skeleton')).toBeTruthy();
    await act(async () => {
      release();
    });
    expect(await screen.findByTestId('event-card-1')).toBeTruthy();
    expect(screen.queryByTestId('event-list-skeleton')).toBeNull();
  });

  it('shows an error with "Try again", and loads the list when it is pressed', async () => {
    const server = createFakeServer();
    let fail = true;
    server.get('/events', () => (fail ? apiError('server_error', 'Something went wrong.', 500) : page([wireEvent({ id: 1 })])));
    await openUpcoming({ server, routes: false });

    expect(await screen.findByTestId('event-list-error')).toBeTruthy();
    expect(screen.getByText("Couldn't load the events")).toBeTruthy();
    fail = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('event-card-1')).toBeTruthy();
  });

  it('shows the offline note over the cards that are already there', async () => {
    const { app } = await openUpcoming({ events: [individual({ id: 1 })] });
    await screen.findByTestId('event-card-1');
    expect(screen.queryByTestId('event-upcoming-offline')).toBeNull();
    await app.setOnline(false);
    expect(await screen.findByTestId('event-upcoming-offline')).toBeTruthy();
    expect(screen.getByTestId('event-card-1')).toBeTruthy();
  });

  it('shows the no access state to a person without event.access, and asks nothing', async () => {
    const { server } = await openUpcoming({ events: [individual({ id: 1 })], caps: ['me.access'] });
    expect(await screen.findByTestId('event-upcoming-forbidden')).toBeTruthy();
    expect(server.requests('GET /events')).toHaveLength(0);
  });

  it('shows the no access state when the server answers 403', async () => {
    const server = createFakeServer();
    server.get('/events', apiError('forbidden', "You don't have access to this.", 403));
    await openUpcoming({ server, routes: false });
    expect(await screen.findByTestId('event-list-forbidden')).toBeTruthy();
  });

  it('leaves out a row it cannot read and shows the rest', async () => {
    const server = createFakeServer();
    server.get('/events', page([{ id: 'x' }, wireEvent({ id: 2, name: 'Readable' })]));
    await openUpcoming({ server, routes: false });
    expect(await screen.findByTestId('event-card-2')).toBeTruthy();
  });
});

describe('the button of part 2 in the header', () => {
  it('has none by default', async () => {
    await openUpcoming({ events: [individual({ id: 1 })] });
    await screen.findByTestId('event-card-1');
    expect(screen.queryByTestId('part2-manage')).toBeNull();
  });

  it('draws the registered component in the navigation bar, and drops it when it is taken away', async () => {
    function Manage() {
      return <Text testID="part2-manage">Manage</Text>;
    }
    setHubHeaderAction(Manage);
    await openUpcoming({ events: [individual({ id: 1 })] });
    const nav = await screen.findByTestId('event-upcoming-nav');
    expect(within(nav).getByTestId('part2-manage')).toBeTruthy();

    await act(async () => {
      setHubHeaderAction(null);
    });
    expect(screen.queryByTestId('part2-manage')).toBeNull();
  });
});

describe('the history list', () => {
  const events = () => [
    individual({ id: 1, name: 'Still to come' }),
    individual({ id: 2, name: 'Long gone', starts_at: PAST_START, ends_at: PAST_END }, [2, EMPLOYEE]),
    individual({ id: 3, name: 'Shut early', status: 'closed' }),
  ];

  it('lists the events that are over or closed, with "Ended" and "Closed"', async () => {
    const { server } = await openHistory({ events: events() });
    expect(await screen.findByTestId('event-card-2')).toBeTruthy();
    expect(screen.getByTestId('event-card-3')).toBeTruthy();
    expect(screen.queryByTestId('event-card-1')).toBeNull();
    expect(within(screen.getByTestId('event-card-2')).getByTestId('event-card-2-pills-ended')).toBeTruthy();
    expect(within(screen.getByTestId('event-card-3')).getByTestId('event-card-3-pills-closed')).toBeTruthy();
    expect(server.requests('GET /events')[0].query).toEqual({ scope: 'history' });
  });

  it('shows what the person did: "Joined" on an event they were on', async () => {
    await openHistory({ events: events() });
    expect(await screen.findByTestId('event-card-2-pills-joined')).toBeTruthy();
    expect(screen.queryByTestId('event-card-3-pills-joined')).toBeNull();
  });

  it('has the title "Past events" and no link to itself', async () => {
    await openHistory({ events: events() });
    await screen.findByTestId('event-card-2');
    expect(screen.getByTestId('event-history-nav')).toBeTruthy();
    expect(screen.queryByTestId('event-past-link')).toBeNull();
  });

  it('opens an event when its card is pressed', async () => {
    const { app } = await openHistory({ events: events() });
    await fireEvent.press(await screen.findByTestId('event-card-2'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/event/2');
  });

  it('says there are no past events', async () => {
    await openHistory({ events: [individual({ id: 1 })] });
    expect(await screen.findByText('No past events')).toBeTruthy();
  });

  it('shows an error with "Try again"', async () => {
    const server = createFakeServer();
    server.get('/events', apiError('server_error', 'Something went wrong.', 500));
    await openHistory({ server, routes: false });
    expect(await screen.findByTestId('event-history-list-error')).toBeTruthy();
    expect(screen.getByText("Couldn't load the past events")).toBeTruthy();
  });

  it('shows the no access state to a person without event.access', async () => {
    const { server } = await openHistory({ events: events(), caps: ['me.access'] });
    expect(await screen.findByTestId('event-history-forbidden')).toBeTruthy();
    expect(server.requests('GET /events')).toHaveLength(0);
  });

  it('shows the offline note when the phone loses its connection', async () => {
    const { app } = await openHistory({ events: events() });
    await screen.findByTestId('event-card-2');
    await app.setOnline(false);
    expect(await screen.findByTestId('event-history-offline')).toBeTruthy();
  });
});

describe('the call of the list', () => {
  it('sends the scope and the cursor, and answers the rows with the cursor of the next page', async () => {
    const server = createFakeServer();
    server.get('/events', (request) =>
      page(request.query.cursor === 'c2' ? [wireEvent({ id: 2 })] : [wireEvent({ id: 1 })], request.query.cursor === 'c2' ? null : 'c2'),
    );
    await openUpcoming({ server, routes: false });
    await screen.findByTestId('event-card-1');

    const first = await fetchEvents('upcoming', undefined);
    expect(first.data.map((event) => event.id)).toEqual([1]);
    expect(first.meta?.next_cursor).toBe('c2');

    const second = await fetchEvents('history', 'c2');
    expect(second.data.map((event) => event.id)).toEqual([2]);
    expect(second.meta?.has_more).toBe(false);

    await waitFor(() => expect(server.requests('GET /events').some((request) => request.query.cursor === 'c2' && request.query.scope === 'history')).toBe(true));
  });
});
