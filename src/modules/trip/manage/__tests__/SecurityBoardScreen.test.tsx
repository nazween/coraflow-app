/**
 * `/m/trip/security`: the trip desk. The trips from today on, with "Departed" and "Returned" pills, and a row that opens the roll
 * call. Only the gate (trip.security) gets it.
 */
import { configure, fireEvent, screen } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';

import { CAPS, LEFT_AT, detail } from '../../testing/portal';
import { SECURITY_CAPS } from '../testing/portal';
import { openSecurity } from '../testing/open';
import { securityLabel, securityStatuses } from '../components/SecurityRow';
import { parseTrip } from '../../schemas';

// A busy machine (several agents at once) answers slowly: wait longer than the default second before giving up.
configure({ asyncUtilTimeout: 4000 });

beforeEach(() => resetNetMonitor());

const waiting = detail({ id: 1, name: 'Sandbank picnic', participants_count: 12, staff: [], max_participants: 20 });
const left = detail({ id: 2, name: 'Island walk', departed: true });
const back = detail({ id: 3, name: 'Day out', departed: true, returned: true });
const over = detail({ id: 4, name: 'Old trip', departure_at: LEFT_AT, return_at: '2020-01-04T17:00:00+05:00' });

describe('the trip desk', () => {
  it('lists the trips from today on, and not the ones that are over', async () => {
    await openSecurity({ trips: [waiting, left, back, over], caps: SECURITY_CAPS, session: 'security' });
    expect(await screen.findByText('Sandbank picnic')).toBeTruthy();
    expect(screen.getByText('Island walk')).toBeTruthy();
    expect(screen.getByText('Day out')).toBeTruthy();
    expect(screen.queryByText('Old trip')).toBeNull();
  });

  it('says on each row whether the trip has departed and whether it has returned, in words and an icon', async () => {
    await openSecurity({ trips: [waiting, left, back], caps: SECURITY_CAPS, session: 'security' });
    await screen.findByText('Sandbank picnic');
    expect(screen.getByTestId('trip-security-row-1-waiting')).toHaveTextContent('Not departed');
    expect(screen.queryByTestId('trip-security-row-1-departed')).toBeNull();
    expect(screen.getByTestId('trip-security-row-2-departed')).toHaveTextContent('Departed');
    expect(screen.queryByTestId('trip-security-row-2-returned')).toBeNull();
    expect(screen.getByTestId('trip-security-row-3-departed')).toHaveTextContent('Departed');
    expect(screen.getByTestId('trip-security-row-3-returned')).toHaveTextContent('Returned');
    expect(screen.getByTestId('trip-security-row-1-people')).toHaveTextContent('12 people');
  });

  it('opens the roll call of the trip that was pressed', async () => {
    const { app } = await openSecurity({ trips: [waiting, left], caps: SECURITY_CAPS, session: 'security' });
    await fireEvent.press(await screen.findByTestId('trip-security-row-2'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/trip/2/roll-call');
  });

  it('is one sentence for a screen reader, with the marks at the end', async () => {
    const row = parseTrip({ ...left, can: left.can })!;
    expect(securityLabel(row)).toBe('Island walk, Leaves Sat 14 Mar, 09:00, Back 17:30, Sample Sandbank, 2 people, Departed');
    expect(securityStatuses({ departed: true, returned: true, status: 'open' })).toEqual(['Departed', 'Returned']);
    expect(securityStatuses({ departed: false, returned: false, status: 'cancelled' })).toEqual(['Cancelled', 'Not departed']);
  });

  it('says there is nothing from today on', async () => {
    await openSecurity({ trips: [over], caps: SECURITY_CAPS, session: 'security' });
    expect(await screen.findByText('No trips from today on')).toBeTruthy();
  });

  it('shows "not allowed" to a person without trip.security', async () => {
    const { server } = await openSecurity({ trips: [waiting], caps: [...CAPS, 'trip.manage_list'], session: 'hod' });
    expect(await screen.findByTestId('trip-security-forbidden')).toBeTruthy();
    expect(server.requests('GET /trips')).toHaveLength(0);
  });
});
