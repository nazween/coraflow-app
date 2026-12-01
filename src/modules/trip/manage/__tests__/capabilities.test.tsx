/**
 * What each kind of person sees of part 2 on part 1's screens: the buttons in the hub's header and the block on a trip's detail.
 * An employee sees none; a head of department sees "Manage" and, on a trip that is theirs to manage, "Edit trip" and
 * "Participants" (and none of them on a trip that is not theirs); the gate sees "Trip desk" and "Roll call".
 */
import { configure, fireEvent, screen } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';

import { openDetail, openUpcoming } from '../../testing/open';
import { CAPS, detail } from '../../testing/portal';
import { MANAGE_CAPS, SECURITY_CAPS } from '../testing/portal';

// A busy machine (several agents at once) answers slowly: wait longer than the default second before giving up.
configure({ asyncUtilTimeout: 4000 });

beforeEach(() => resetNetMonitor());

const MINE = { join: true, leave: false, manage: true, roll_call: false };
const NOT_MINE = { join: true, leave: false, manage: false, roll_call: false };
const GATE = { join: true, leave: false, manage: false, roll_call: true };

describe('the header of the trip hub', () => {
  it('has no "Manage" and no "Trip desk" for an employee', async () => {
    await openUpcoming({ trips: [detail({ id: 1 })], caps: CAPS });
    await screen.findByText('Sandbank picnic');
    expect(screen.queryByTestId('trip-hub-actions')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Manage trips' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open the trip desk' })).toBeNull();
  });

  it('has "Manage" for a head of department (trip.manage_list) and no "Trip desk"', async () => {
    const { app } = await openUpcoming({ trips: [detail({ id: 1 })], caps: MANAGE_CAPS, session: 'hod' });
    await screen.findByText('Sandbank picnic');
    await fireEvent.press(await screen.findByRole('button', { name: 'Manage trips' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/trip/manage');
    expect(screen.queryByRole('button', { name: 'Open the trip desk' })).toBeNull();
  });

  it('has "Trip desk" for the gate (trip.security) and no "Manage"', async () => {
    const { app } = await openUpcoming({ trips: [detail({ id: 1 })], caps: SECURITY_CAPS, session: 'security' });
    await screen.findByText('Sandbank picnic');
    await fireEvent.press(await screen.findByRole('button', { name: 'Open the trip desk' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/trip/security');
    expect(screen.queryByRole('button', { name: 'Manage trips' })).toBeNull();
  });

  it('has both for an Admin, who holds both capabilities', async () => {
    await openUpcoming({ trips: [detail({ id: 1 })], caps: [...MANAGE_CAPS, 'trip.security'], session: 'admin' });
    expect(await screen.findByRole('button', { name: 'Manage trips' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open the trip desk' })).toBeTruthy();
  });
});

describe('the actions on a trip', () => {
  it('has no manager or gate row for an employee, even when the trip says nothing about rights', async () => {
    await openDetail(1, { trips: [detail({ id: 1, can: NOT_MINE })], caps: CAPS });
    await screen.findByTestId('trip-detail-join-card');
    expect(screen.queryByTestId('trip-manage-actions')).toBeNull();
    expect(screen.queryByText('Edit trip')).toBeNull();
    expect(screen.queryByText('Roll call')).toBeNull();
  });

  it('has "Edit trip" and "Participants" on a trip the head of department manages, and no roll call', async () => {
    const { app } = await openDetail(1, { trips: [detail({ id: 1, can: MINE })], caps: MANAGE_CAPS, session: 'hod' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Edit trip' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/trip/1/edit');
    await fireEvent.press(screen.getByRole('button', { name: 'Participants' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/trip/1/people');
    expect(screen.queryByRole('button', { name: 'Roll call' })).toBeNull();
  });

  it('has none of the manager\'s rows for another head of department on a trip that is not theirs, though they hold trip.manage_list', async () => {
    await openDetail(1, { trips: [detail({ id: 1, can: NOT_MINE })], caps: MANAGE_CAPS, session: 'hod' });
    await screen.findByTestId('trip-detail-join-card');
    expect(screen.queryByTestId('trip-manage-actions')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit trip' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Participants' })).toBeNull();
  });

  it('has "Roll call" for the gate and nothing of the manager\'s', async () => {
    const { app } = await openDetail(1, { trips: [detail({ id: 1, can: GATE })], caps: SECURITY_CAPS, session: 'security' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Roll call' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/trip/1/roll-call');
    expect(screen.queryByRole('button', { name: 'Edit trip' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Participants' })).toBeNull();
  });
});
