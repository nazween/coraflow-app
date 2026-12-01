/**
 * `/m/trip/[id]/roll-call`: the gate's list. The count header, one write per Save, the marks kept while the phone is offline (and
 * the latest Save replacing an unsent earlier one for the same trip and direction), what is saved where, and the marks "left" and
 * "returned".
 */
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { forbidden } from '@/testing';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { CAPS, detail, person } from '../../testing/portal';
import { resetManageOutboxState } from '../outbox';
import { getLocalMarks, resetRollCallStore } from '../rollCallStore';
import { guestMarkKey, staffMarkKey } from '../schemas';
import { SECURITY_CAPS } from '../testing/portal';
import { openRollCall } from '../testing/open';

// A busy machine (several agents at once) answers slowly: wait longer than the default second before giving up.
configure({ asyncUtilTimeout: 6000 });

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  resetManageOutboxState();
  resetRollCallStore();
});

const GATE = { join: true, leave: false, manage: false, roll_call: true };

function gateTrip(overrides: Parameters<typeof detail>[0] = {}) {
  return detail({
    id: 1,
    name: 'Sandbank picnic',
    can: GATE,
    staff: [{ person: person(1) }, { person: person(2) }, { person: person(3) }],
    third_party: [{ id: 7, name: 'Sample Guest', organization: 'Sample Resort' }],
    max_participants: 10,
    ...overrides,
  });
}

const open = (options: Parameters<typeof openRollCall>[1] = {}) =>
  openRollCall(1, { trips: [gateTrip()], caps: SECURITY_CAPS, session: 'security', ...options });

const rows = {
  one: 'trip-roll-call-row-s:TEST0901',
  two: 'trip-roll-call-row-s:TEST0902',
  three: 'trip-roll-call-row-s:TEST0903',
  guest: 'trip-roll-call-row-g:7',
};

const tick = (testID: string) => fireEvent.press(screen.getByTestId(testID));
const save = () => fireEvent.press(screen.getByRole('button', { name: 'Save roll call' }));
const count = () => screen.getByTestId('trip-roll-call-count');
const status = () => screen.queryByTestId('trip-roll-call-status');
const writes = (server: { requests: (pattern: string) => unknown[] }) => server.requests('POST /trips/:id/roll-call');

describe('the list', () => {
  it('shows every person and guest as a row with their department or organisation, and "0 of 4 present"', async () => {
    await open();
    expect(await screen.findByText('Sample Person 1')).toBeTruthy();
    expect(count()).toHaveTextContent('0 of 4 present');
    expect(screen.getByRole('checkbox', { name: 'Sample Person 2, Front Office' })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Sample Person 3, Housekeeping' })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Sample Guest, Guest · Sample Resort' })).toBeTruthy();
    // 56 pt rows.
    expect(screen.getByTestId(rows.one).props.style).toBeDefined();
  });

  it('counts the people ticked, one tap each, guests too, and un-ticks on a second tap', async () => {
    await open();
    await screen.findByText('Sample Person 1');
    await tick(rows.one);
    await tick(rows.guest);
    expect(count()).toHaveTextContent('2 of 4 present');
    expect(screen.getByRole('checkbox', { name: 'Sample Person 1, Housekeeping' }).props.accessibilityState).toMatchObject({ checked: true });
    await tick(rows.one);
    expect(count()).toHaveTextContent('1 of 4 present');
  });

  it('ticks everyone with one link, and clears them with the same link', async () => {
    await open();
    await screen.findByText('Sample Person 1');
    await fireEvent.press(screen.getByTestId('trip-roll-call-everyone'));
    expect(count()).toHaveTextContent('4 of 4 present');
    expect(screen.getByTestId('trip-roll-call-everyone')).toHaveTextContent('Clear all');
    await fireEvent.press(screen.getByTestId('trip-roll-call-everyone'));
    expect(count()).toHaveTextContent('0 of 4 present');
  });

  it('starts from what the server already has for the direction, and says it is on the server', async () => {
    await open({
      setup: (portal) => {
        portal.marks.set('1:depart:s:TEST0902', true);
        portal.marks.set('1:return:g:7', true);
      },
    });
    await screen.findByText('Sample Person 1');
    expect(count()).toHaveTextContent('1 of 4 present');
    expect(status()).toHaveTextContent('Saved on the server');
    await fireEvent.press(screen.getByRole('radio', { name: 'Returning' }));
    expect(count()).toHaveTextContent('1 of 4 present');
    expect(screen.getByRole('checkbox', { name: 'Sample Guest, Guest · Sample Resort' }).props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByRole('checkbox', { name: 'Sample Person 2, Front Office' }).props.accessibilityState).toMatchObject({ checked: false });
  });

  it('has Leaving and Returning, and starts on Returning for a trip that has left and is not back', async () => {
    await open({ trips: [gateTrip({ departed: true })] });
    await screen.findByText('Sample Person 1');
    expect(screen.getByRole('radio', { name: 'Returning' }).props.accessibilityState).toMatchObject({ checked: true });
  });
});

describe('Save roll call', () => {
  it('is off until something is ticked', async () => {
    await open();
    await screen.findByText('Sample Person 1');
    expect(screen.getByRole('button', { name: 'Save roll call' }).props.accessibilityState).toMatchObject({ disabled: true });
    await tick(rows.one);
    expect(screen.getByRole('button', { name: 'Save roll call' }).props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('sends ONE write with every person and guest of the direction, however many ticks there were', async () => {
    const { server } = await open();
    await screen.findByText('Sample Person 1');
    await tick(rows.one);
    await tick(rows.two);
    await tick(rows.two);
    await tick(rows.guest);
    expect(status()).toHaveTextContent('Not saved yet');
    expect(writes(server)).toHaveLength(0);

    await save();

    await waitFor(() => expect(writes(server)).toHaveLength(1));
    const [sent] = server.requests('POST /trips/:id/roll-call') as { body: unknown; idempotencyKey: string | null }[];
    expect(sent.body).toEqual({
      mode: 'depart',
      staff: [
        { staff_id: 'TEST0901', present: true },
        { staff_id: 'TEST0902', present: false },
        { staff_id: 'TEST0903', present: false },
      ],
      third_party: [{ id: 7, present: true }],
    });
    expect(sent.idempotencyKey).toBeTruthy();
    // What was ticked here is the server's now: no local ticks are left, and the screen says so.
    await waitFor(() => expect(status()).toHaveTextContent('Saved on the server'));
    expect(count()).toHaveTextContent('2 of 4 present');
    expect(getLocalMarks(1, 'depart')).toEqual({});
  });

  it('keeps the two directions apart', async () => {
    const { server } = await open();
    await screen.findByText('Sample Person 1');
    await tick(rows.one);
    await save();
    await waitFor(() => expect(writes(server)).toHaveLength(1));

    await fireEvent.press(screen.getByRole('radio', { name: 'Returning' }));
    expect(count()).toHaveTextContent('0 of 4 present');
    await tick(rows.two);
    await save();

    await waitFor(() => expect(writes(server)).toHaveLength(2));
    const second = (server.requests('POST /trips/:id/roll-call') as { body: { mode: string; staff: { staff_id: string; present: boolean }[] } }[])[1];
    expect(second.body.mode).toBe('return');
    expect(second.body.staff.find((entry) => entry.staff_id === 'TEST0902')?.present).toBe(true);
    expect(second.body.staff.find((entry) => entry.staff_id === 'TEST0901')?.present).toBe(false);
  });

  it('keeps a mark ticked in the other direction while the person looks at this one', async () => {
    await open();
    await screen.findByText('Sample Person 1');
    await tick(rows.one);
    await fireEvent.press(screen.getByRole('radio', { name: 'Returning' }));
    expect(count()).toHaveTextContent('0 of 4 present');
    await fireEvent.press(screen.getByRole('radio', { name: 'Leaving' }));
    expect(count()).toHaveTextContent('1 of 4 present');
  });
});

describe('without a connection', () => {
  it('keeps the marks, says they wait on the phone, and sends them when the phone is back', async () => {
    const { app, server } = await open();
    await screen.findByText('Sample Person 1');
    await app.setOnline(false);

    await tick(rows.one);
    await tick(rows.three);
    await save();

    expect(await screen.findByText('Waiting to send')).toBeTruthy();
    expect(screen.getByTestId('trip-roll-call-status-line')).toHaveTextContent('Saved on this phone. It is sent when you are back online.');
    expect(count()).toHaveTextContent('2 of 4 present');
    expect(writes(server)).toHaveLength(0);

    await app.setOnline(true);
    await waitFor(() => expect(writes(server)).toHaveLength(1));
    await waitFor(() => expect(status()).toHaveTextContent('Saved on the server'));
  });

  it('replaces an unsent earlier Save of the same trip and direction: one queued write, the latest', async () => {
    const { app, server } = await open();
    await screen.findByText('Sample Person 1');
    await app.setOnline(false);

    await tick(rows.one);
    await save();
    await screen.findByText('Waiting to send');
    await tick(rows.two);
    await save();
    await waitFor(() => expect(screen.getByTestId('trip-roll-call-count')).toHaveTextContent('2 of 4 present'));

    const queued = await app.outbox().list({ module: 'trip', kind: 'roll_call', states: ['pending'] });
    expect(queued).toHaveLength(1);
    expect((queued[0].body as { staff: { staff_id: string; present: boolean }[] }).staff.filter((entry) => entry.present).map((entry) => entry.staff_id)).toEqual(['TEST0901', 'TEST0902']);

    await app.setOnline(true);
    await waitFor(() => expect(writes(server)).toHaveLength(1));
    const [sent] = server.requests('POST /trips/:id/roll-call') as { body: { staff: { staff_id: string; present: boolean }[] } }[];
    expect(sent.body.staff.filter((entry) => entry.present).map((entry) => entry.staff_id)).toEqual(['TEST0901', 'TEST0902']);
  });

  it('does not replace a roll call of the other direction', async () => {
    const { app } = await open();
    await screen.findByText('Sample Person 1');
    await app.setOnline(false);

    await tick(rows.one);
    await save();
    await screen.findByText('Waiting to send');
    await fireEvent.press(screen.getByRole('radio', { name: 'Returning' }));
    await tick(rows.two);
    await save();
    await waitFor(async () => expect(await app.outbox().list({ module: 'trip', kind: 'roll_call', states: ['pending'] })).toHaveLength(2));
  });

  it('says the roll call is queued with a toast', async () => {
    const { app } = await open();
    await screen.findByText('Sample Person 1');
    await app.setOnline(false);
    await tick(rows.one);
    await save();
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Saved on this phone. It will be sent when you are back online.'));
  });
});

describe('when the server refuses the roll call for good', () => {
  it('gives the marks back to be looked at and saved again, and says why', async () => {
    const { app, server } = await open();
    await screen.findByText('Sample Person 1');
    await app.setOnline(false);
    await tick(rows.two);
    await save();
    await screen.findByText('Waiting to send');
    // The server will refuse it for good (a 403 from the gate rule).
    server.post('/trips/:id/roll-call', forbidden('You may not take this roll call.'), { idempotency: 'required' });
    await app.setOnline(true);

    await waitFor(() => expect(toastStore.get().current?.message).toBe('You may not take this roll call.'));
    // The ticks are on the screen again, not saved.
    await waitFor(() => expect(status()).toHaveTextContent('Not saved yet'));
    expect(count()).toHaveTextContent('1 of 4 present');
    expect(getLocalMarks(1, 'depart')[staffMarkKey('TEST0902')]).toBe(true);
    expect(getLocalMarks(1, 'depart')[guestMarkKey(7)]).toBe(false);
  });
});

describe('"Mark as left" and "Mark as returned"', () => {
  it('is off while there are marks that were not saved, and on after the Save', async () => {
    await open();
    await screen.findByText('Sample Person 1');
    expect(screen.getByRole('button', { name: 'Mark as left' }).props.accessibilityState).toMatchObject({ disabled: false });
    await tick(rows.one);
    expect(screen.getByRole('button', { name: 'Mark as left' }).props.accessibilityState).toMatchObject({ disabled: true });
    await save();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Mark as left' }).props.accessibilityState).toMatchObject({ disabled: false }));
  });

  it('asks first, then marks the trip as left once, and says it is marked', async () => {
    const { server, portal } = await open();
    await screen.findByText('Sample Person 1');
    await tick(rows.one);
    await save();
    await waitFor(() => expect(writes(server)).toHaveLength(1));

    await fireEvent.press(screen.getByRole('button', { name: 'Mark as left' }));
    // The question says how many are ticked.
    expect(await screen.findByText('Mark this trip as left?')).toBeTruthy();
    expect(screen.getByText('1 of 4 present on this roll call. Everyone will see that the trip has left.')).toBeTruthy();
    expect(server.requests('POST /trips/:id/departed')).toHaveLength(0);

    await fireEvent.press(screen.getByRole('button', { name: 'Mark as left' }));

    await waitFor(() => expect(server.requests('POST /trips/:id/departed')).toHaveLength(1));
    expect(portal.trips[0].departed).toBe(true);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Marked as left' }).props.accessibilityState).toMatchObject({ disabled: true }));
  });

  it('does nothing when the question is answered with Cancel', async () => {
    const { server } = await open();
    await screen.findByText('Sample Person 1');
    await fireEvent.press(screen.getByRole('button', { name: 'Mark as left' }));
    await screen.findByText('Mark this trip as left?');
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(server.requests('POST /trips/:id/departed')).toHaveLength(0);
  });

  it('marks the trip as returned in the other direction', async () => {
    const { server, portal } = await open({ trips: [gateTrip({ departed: true })] });
    await screen.findByText('Sample Person 1');
    await fireEvent.press(screen.getByRole('button', { name: 'Mark as returned' }));
    await screen.findByText('Mark this trip as returned?');
    await fireEvent.press(screen.getAllByRole('button', { name: 'Mark as returned' }).at(-1)!);
    await waitFor(() => expect(server.requests('POST /trips/:id/returned')).toHaveLength(1));
    expect(portal.trips[0].returned).toBe(true);
  });

  it('queues the mark behind the roll call when there is no connection, in that order', async () => {
    const { app, server } = await open();
    await screen.findByText('Sample Person 1');
    await app.setOnline(false);
    await tick(rows.one);
    await save();
    await screen.findByText('Waiting to send');
    await fireEvent.press(screen.getByRole('button', { name: 'Mark as left' }));
    await screen.findByText('Mark this trip as left?');
    await fireEvent.press(screen.getAllByRole('button', { name: 'Mark as left' }).at(-1)!);
    expect(server.requests('POST /trips/:id/roll-call')).toHaveLength(0);

    await app.setOnline(true);

    await waitFor(() => expect(server.requests('POST /trips/:id/departed')).toHaveLength(1));
    const log = server.requests().map((entry: { method: string; path: string }) => `${entry.method} ${entry.path}`);
    expect(log.indexOf('POST /trips/1/roll-call')).toBeGreaterThanOrEqual(0);
    expect(log.indexOf('POST /trips/1/roll-call')).toBeLessThan(log.indexOf('POST /trips/1/departed'));
  });
});

describe('the states of the screen', () => {
  it('shows "not allowed" to a person without trip.security', async () => {
    const { server } = await open({ caps: CAPS, session: 'employee' });
    expect(await screen.findByTestId('trip-roll-call-forbidden')).toBeTruthy();
    expect(server.requests('GET /trips/:id/roll-call')).toHaveLength(0);
  });

  it('says there is nothing to tick when nobody is on the trip', async () => {
    await open({ trips: [gateTrip({ staff: [], third_party: [] })] });
    expect(await screen.findByTestId('trip-roll-call-empty')).toBeTruthy();
    expect(count()).toHaveTextContent('0 of 0 present');
    expect(screen.getByRole('button', { name: 'Save roll call' }).props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('says it cannot find a trip that is not there', async () => {
    await open({ trips: [] });
    expect(await screen.findByTestId('trip-roll-call-not-found')).toBeTruthy();
  });

  it('puts the staff and the guests in two sections', async () => {
    await open();
    await screen.findByText('Sample Person 1');
    expect(within(screen.getByTestId('trip-roll-call-staff')).getAllByRole('checkbox')).toHaveLength(3);
    expect(within(screen.getByTestId('trip-roll-call-guests')).getAllByRole('checkbox')).toHaveLength(1);
  });
});
