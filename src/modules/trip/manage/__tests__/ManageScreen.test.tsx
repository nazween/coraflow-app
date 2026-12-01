/**
 * `/m/trip/manage`: Upcoming and History for a manager, the "New trip" button, a card that opens the same detail, and the
 * states a list has (empty, forbidden, offline).
 */
import { configure, fireEvent, screen } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, forbidden } from '@/testing';

import { CAPS, LEFT_AT, detail } from '../../testing/portal';
import { MANAGE_CAPS } from '../testing/portal';
import { openManage } from '../testing/open';

// A busy machine (several agents at once) answers slowly: wait longer than the default second before giving up.
configure({ asyncUtilTimeout: 4000 });

beforeEach(() => resetNetMonitor());

const upcoming = detail({ id: 1, name: 'Sandbank picnic', max_participants: 10 });
const closed = detail({ id: 2, name: 'Closed day out', status: 'closed', max_participants: 20, participants_count: 12 });
const past = detail({
  id: 3,
  name: 'Island walk',
  departure_at: LEFT_AT,
  return_at: '2020-01-04T17:00:00+05:00',
  departed: true,
  returned: true,
  max_participants: 8,
  participants_count: 6,
});

describe('Upcoming', () => {
  it('lists the open trips that are not over, with the places taken, and not the closed or past ones', async () => {
    await openManage({ trips: [upcoming, closed, past] });
    expect(await screen.findByText('Sandbank picnic')).toBeTruthy();
    expect(screen.getByTestId('trip-card-1-seats-text', { includeHiddenElements: true })).toHaveTextContent('2 of 10 places taken');
    expect(screen.queryByText('Closed day out')).toBeNull();
    expect(screen.queryByText('Island walk')).toBeNull();
  });

  it('opens the same detail as the hub when a card is pressed', async () => {
    const { app } = await openManage({ trips: [upcoming] });
    await fireEvent.press(await screen.findByTestId('trip-card-1'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/trip/1');
  });

  it('has "New trip" for a person who holds trip.create, and it opens the form', async () => {
    const { app } = await openManage({ trips: [upcoming] });
    await fireEvent.press(await screen.findByRole('button', { name: 'New trip' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/trip/new');
  });

  it('has no "New trip" for a person who may list but not create', async () => {
    await openManage({ trips: [upcoming], caps: [...CAPS, 'trip.manage_list'] });
    await screen.findByText('Sandbank picnic');
    expect(screen.queryByRole('button', { name: 'New trip' })).toBeNull();
  });

  it('says there is nothing planned, and how to plan something', async () => {
    await openManage({ trips: [] });
    expect(await screen.findByText('No upcoming trips')).toBeTruthy();
    expect(screen.getByText('Tap New trip to plan one.')).toBeTruthy();
  });
});

describe('History', () => {
  it('lists closed and past trips with their final numbers, and opens the same detail', async () => {
    const { app } = await openManage({ trips: [upcoming, closed, past] });
    await screen.findByText('Sandbank picnic');

    await fireEvent.press(screen.getByRole('radio', { name: 'History' }));

    expect(await screen.findByText('Closed day out')).toBeTruthy();
    expect(screen.getByText('Island walk')).toBeTruthy();
    expect(screen.queryByText('Sandbank picnic')).toBeNull();
    expect(screen.getByTestId('trip-card-2-seats-text', { includeHiddenElements: true })).toHaveTextContent('12 of 20 places taken');
    expect(screen.getByTestId('trip-card-3-seats-text', { includeHiddenElements: true })).toHaveTextContent('6 of 8 places taken');
    // The pills say why a trip is here: closed, or over.
    expect(screen.getByTestId('trip-card-2-pills-closed')).toBeTruthy();
    expect(screen.getByTestId('trip-card-3-pills-finished')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('trip-card-3'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/trip/3');
  });

  it('opens on History when the link says ?tab=history', async () => {
    await openManage({ trips: [upcoming, past], tab: 'history' });
    expect(await screen.findByText('Island walk')).toBeTruthy();
    expect(screen.queryByText('Sandbank picnic')).toBeNull();
  });

  it('says there is nothing past yet', async () => {
    await openManage({ trips: [upcoming], tab: 'history' });
    expect(await screen.findByText('No past trips yet')).toBeTruthy();
  });
});

describe('who gets the screen', () => {
  it('shows "not allowed" to a person without trip.manage_list, and asks the server for nothing', async () => {
    const { server } = await openManage({ trips: [upcoming], caps: CAPS, session: 'employee' });
    expect(await screen.findByTestId('trip-manage-forbidden')).toBeTruthy();
    expect(screen.queryByText('Sandbank picnic')).toBeNull();
    expect(server.requests('GET /trips')).toHaveLength(0);
  });

  it('shows "not allowed" when the server refuses the list, whatever the phone thought', async () => {
    // The phone holds the capability; the server's answer for `manage` is a 403 (the right was taken away meanwhile).
    const server = createFakeServer();
    server.get('/trips', forbidden());
    await openManage({ server, routes: false, caps: MANAGE_CAPS });
    expect(await screen.findByTestId('trip-manage-list-forbidden')).toBeTruthy();
  });
});
