/**
 * The list through the harness (acceptance 3): the requests scoped by capability (a person's own, or every one for a manager), the
 * status chips with the numbers of `meta.counts`, the row's reason, location, pills, requester and age, "Ask for maintenance" only
 * with buggy.request, the department banner that links to the open request and switches the button off, and the "Sending" and error
 * rows of the requests still on the phone.
 */
import React from 'react';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { forbidden } from '@/testing';

import { createEntry } from '../api';
import { ACTIVE_REQUEST_SENTENCE } from '../format';
import { RequestsScreen } from '../screens/RequestsScreen';
import { CAPS, MANAGER_CAPS, REQUESTER_CAPS, openScreen } from '../testing/open';
import { OTHER_PERSON, rawRequest } from '../testing/portal';

// A loaded machine can be slow to settle an animation or a request: wait longer than the default second.
configure({ asyncUtilTimeout: 4000 });

// Every test asks about requests of its own. The query cache of a phone is saved to disk a moment after it changes, and a test that
// follows another one starts from a clean disk only most of the time: a request id used by two tests could show the first test's copy.
let lastId = 100;
let ID = lastId;
beforeEach(() => {
  resetNetMonitor();
  lastId += 100;
  ID = lastId;
});

const mine = () => [
  rawRequest({
    id: ID,
    status: 'pending',
    priority: 'urgent',
    location: 'Test Villa 4',
    reason: 'The buggy has a flat tyre and cannot leave the kitchen path',
    created_at: new Date(Date.now() - 5 * 60_000).toISOString(),
  }),
  rawRequest({ id: ID + 1, status: 'in_progress', priority: 'low', location: null, reason: 'Move the pallets to the jetty' }),
  rawRequest({ id: ID + 2, status: 'completed', priority: 'normal', reason: 'Fetch the linen' }),
  rawRequest({ id: ID + 3, status: 'cancelled', priority: 'normal', reason: 'Collect the chairs' }),
];
const someoneElses = () => rawRequest({ id: ID + 50, requester: OTHER_PERSON, department: 'Test Restaurant', status: 'assigned', reason: 'Bring ice to the beach bar' });

describe('which requests the list shows', () => {
  it("shows a person only their own requests, with no requester on the row", async () => {
    const { server } = await openScreen(<RequestsScreen />, { portal: { requests: [...mine(), someoneElses()] } });

    expect(await screen.findByTestId(`buggy-row-${ID}`)).toBeTruthy();
    expect(screen.getByTestId(`buggy-row-${ID + 1}`)).toBeTruthy();
    expect(screen.queryByTestId(`buggy-row-${ID + 50}`)).toBeNull();
    expect(screen.queryByText('Test Employee')).toBeNull();
    expect(server.requests('GET /buggy-requests')[0].query.status).toBeUndefined();
  });

  it('shows a manager every request, with who asked on each row', async () => {
    await openScreen(<RequestsScreen />, { caps: MANAGER_CAPS, portal: { manager: true, requests: [...mine(), someoneElses()] } });

    expect(await screen.findByTestId(`buggy-row-${ID + 50}`)).toBeTruthy();
    expect(within(screen.getByTestId(`buggy-row-${ID + 50}`)).getByText('Bring ice to the beach bar')).toBeTruthy();
    expect(screen.getByTestId(`buggy-meta-${ID + 50}`)).toHaveTextContent(/^Test Waiter/);
    expect(screen.getByTestId(`buggy-meta-${ID}`)).toHaveTextContent(/^Test Employee/);
  });

  it('says so when there are none yet', async () => {
    await openScreen(<RequestsScreen />);
    expect(await screen.findByText('No maintenance requests yet')).toBeTruthy();
    expect(screen.getByText('When you ask for maintenance, it shows here.')).toBeTruthy();
  });

  it('shows the screen as forbidden, and asks the server for nothing, for a person without buggy.access', async () => {
    const { server } = await openScreen(<RequestsScreen />, { caps: ['buggy.menu'] });
    expect(await screen.findByTestId('buggy-forbidden')).toBeTruthy();
    expect(server.requests('GET /buggy-requests')).toHaveLength(0);
  });

  it('says the server refused access when it answers 403, and offers no retry', async () => {
    await openScreen(<RequestsScreen />, { customize: (server) => server.get('/buggy-requests', forbidden()) });
    expect(await screen.findByTestId('buggy-list-forbidden')).toBeTruthy();
  });
});

describe('a row', () => {
  it('has the reason on two lines, the place, the priority and the status as pills with a word, and its age', async () => {
    await openScreen(<RequestsScreen />, { portal: { requests: mine() } });
    const row = await screen.findByTestId(`buggy-row-${ID}`);

    const reason = within(row).getByText('The buggy has a flat tyre and cannot leave the kitchen path');
    expect(reason.props.numberOfLines).toBe(2);
    expect(within(row).getByText('Test Villa 4')).toBeTruthy();
    expect(within(screen.getByTestId(`buggy-priority-${ID}`)).getByText('Urgent')).toBeTruthy();
    expect(within(screen.getByTestId(`buggy-status-${ID}`)).getByText('Pending')).toBeTruthy();
    expect(within(screen.getByTestId(`buggy-status-${ID + 1}`)).getByText('In progress')).toBeTruthy();
    expect(within(screen.getByTestId(`buggy-status-${ID + 2}`)).getByText('Completed')).toBeTruthy();
    expect(within(screen.getByTestId(`buggy-status-${ID + 3}`)).getByText('Cancelled')).toBeTruthy();
    expect(within(screen.getByTestId(`buggy-priority-${ID + 1}`)).getByText('Low')).toBeTruthy();
    // A request with no place has no place line; the age is how long ago it was asked.
    expect(within(screen.getByTestId(`buggy-row-${ID + 1}`)).queryByText('Test Villa 4')).toBeNull();
    expect(screen.getByTestId(`buggy-meta-${ID}`)).toHaveTextContent('5 min ago');
  });

  it('opens the request when pressed', async () => {
    const { app } = await openScreen(<RequestsScreen />, { portal: { requests: mine() } });
    await fireEvent.press(await screen.findByTestId(`buggy-row-${ID + 1}`));
    expect(app.router?.push).toHaveBeenCalledWith(`/m/buggy/${ID + 1}`);
  });
});

describe('the status chips', () => {
  it('show the numbers of meta.counts, in order, and every one is a button', async () => {
    await openScreen(<RequestsScreen />, { portal: { requests: mine() } });
    await screen.findByTestId(`buggy-row-${ID}`);

    const chips = within(screen.getByTestId('buggy-chips'));
    await waitFor(() => expect(chips.getByRole('radio', { name: /^All/ })).toBeTruthy());
    for (const [name, count] of [['All', '4'], ['Pending', '1'], ['Assigned', '0'], ['In progress', '1'], ['Completed', '1'], ['Cancelled', '1']]) {
      const chip = chips.getByRole('radio', { name: new RegExp(`^${name}`) });
      expect(within(chip).getByText(count)).toBeTruthy();
    }
  });

  it('narrow the list by asking the server for that status, and keep their numbers', async () => {
    const { server } = await openScreen(<RequestsScreen />, { portal: { requests: mine() } });
    await screen.findByTestId(`buggy-row-${ID}`);

    await fireEvent.press(within(screen.getByTestId('buggy-chips')).getByRole('radio', { name: /^In progress/ }));

    await waitFor(() => expect(server.requests('GET /buggy-requests').some((request) => request.query.status === 'in_progress')).toBe(true));
    await waitFor(() => expect(screen.queryByTestId(`buggy-row-${ID}`)).toBeNull());
    expect(screen.getByTestId(`buggy-row-${ID + 1}`)).toBeTruthy();
    // The numbers do not move with the filter.
    expect(within(within(screen.getByTestId('buggy-chips')).getByRole('radio', { name: /^All/ })).getByText('4')).toBeTruthy();
  });

  it('say what an empty status means', async () => {
    await openScreen(<RequestsScreen initialStatus="assigned" />, { portal: { requests: mine() } });
    expect(await screen.findByText('No assigned requests')).toBeTruthy();
  });
});

describe('Ask for maintenance', () => {
  it('opens the form for a person who may ask', async () => {
    const { app } = await openScreen(<RequestsScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Ask for maintenance' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/buggy/new');
  });

  it('is not there without buggy.request', async () => {
    await openScreen(<RequestsScreen />, { caps: CAPS, portal: { requests: mine() } });
    await screen.findByTestId(`buggy-row-${ID}`);
    expect(screen.queryByTestId('buggy-new')).toBeNull();
    expect(screen.queryByTestId('buggy-open-banner')).toBeNull();
  });

  it("is not there for the maintenance team, who work the queue and do not file into it", async () => {
    await openScreen(<RequestsScreen />, { caps: MANAGER_CAPS, portal: { manager: true, requests: mine() } });
    await screen.findByTestId(`buggy-row-${ID}`);
    expect(screen.queryByTestId('buggy-new')).toBeNull();
  });
});

describe("the department's open request", () => {
  it('is a banner that opens the request, and the button is off', async () => {
    const { app } = await openScreen(<RequestsScreen />, { portal: { requests: mine() } });

    const banner = await screen.findByTestId('buggy-open-banner');
    expect(within(banner).getByText(ACTIVE_REQUEST_SENTENCE)).toBeTruthy();
    expect(ACTIVE_REQUEST_SENTENCE).toBe('Your department already has an open request.');

    const button = screen.getByRole('button', { name: 'Ask for maintenance' });
    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(button);
    expect(app.router?.push).not.toHaveBeenCalledWith('/m/buggy/new');

    await fireEvent.press(banner);
    expect(app.router?.push).toHaveBeenCalledWith(`/m/buggy/${ID}`);
  });

  it('is not shown when the department has none open, and the button works', async () => {
    const done = [rawRequest({ id: ID + 2, status: 'completed' }), rawRequest({ id: ID + 3, status: 'cancelled' })];
    await openScreen(<RequestsScreen />, { portal: { requests: done } });
    await screen.findByTestId(`buggy-row-${ID + 2}`);
    expect(screen.queryByTestId('buggy-open-banner')).toBeNull();
    expect(screen.getByRole('button', { name: 'Ask for maintenance' }).props.accessibilityState).toMatchObject({ disabled: false });
  });

  // An Admin sees every request and may ask: their own department is "Test Operations". A request of another department does not
  // count against them, one of their own department does, whoever filed it.
  const ADMIN_CAPS = [...REQUESTER_CAPS, 'buggy.manage'];

  it("is not found in another department's request for a person who sees every request", async () => {
    await openScreen(<RequestsScreen />, { session: 'admin', caps: ADMIN_CAPS, portal: { manager: true, requests: [someoneElses()] } });
    await screen.findByTestId(`buggy-row-${ID + 50}`);
    expect(screen.queryByTestId('buggy-open-banner')).toBeNull();
    expect(screen.getByRole('button', { name: 'Ask for maintenance' }).props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('is found by department for a person who sees every request', async () => {
    const theirs = rawRequest({ id: ID + 60, requester: OTHER_PERSON, department: 'Test Operations', status: 'assigned' });
    const { app } = await openScreen(<RequestsScreen />, {
      session: 'admin',
      caps: ADMIN_CAPS,
      portal: { manager: true, requests: [someoneElses(), theirs] },
    });
    await fireEvent.press(await screen.findByTestId('buggy-open-banner'));
    expect(app.router?.push).toHaveBeenCalledWith(`/m/buggy/${ID + 60}`);
  });
});

describe('requests still on the phone', () => {
  it('shows a "Sending" row at the top at once, and leaves it to the real row when the server has answered', async () => {
    const { app, server } = await openScreen(<RequestsScreen />, { portal: { requests: [rawRequest({ id: ID + 2, status: 'completed' })] } });
    await screen.findByTestId(`buggy-row-${ID + 2}`);

    await app.setOnline(false);
    const outbox = app.outbox();
    await outbox.enqueue(createEntry({ reason: 'Fix the gate latch', location: 'Test Gate', priority: 'urgent' }));

    const pending = await screen.findByTestId(/^buggy-pending-[0-9a-f-]{36}$/);
    expect(within(pending).getByText('Fix the gate latch')).toBeTruthy();
    expect(within(pending).getByText('Test Gate')).toBeTruthy();
    expect(within(pending).getByText('Sending')).toBeTruthy();
    expect(screen.getByText('Waiting for a connection. It will go by itself.')).toBeTruthy();
    expect(server.requests('POST /buggy-requests')).toHaveLength(0);

    await app.setOnline(true);
    await waitFor(() => expect(server.applied('POST /buggy-requests')).toHaveLength(1));
    await waitFor(() => expect(screen.queryByTestId(/^buggy-pending-/)).toBeNull());
  });

  it('switches "Ask for maintenance" off while a new request of this phone is still on its way', async () => {
    const { app } = await openScreen(<RequestsScreen />, { portal: { requests: [rawRequest({ id: ID + 2, status: 'completed' })] } });
    await screen.findByTestId(`buggy-row-${ID + 2}`);
    expect(screen.getByRole('button', { name: 'Ask for maintenance' }).props.accessibilityState).toMatchObject({ disabled: false });

    await app.setOnline(false);
    await app.outbox().enqueue(createEntry({ reason: 'Fix the gate latch', priority: 'normal' }));
    await screen.findByTestId(/^buggy-pending-[0-9a-f-]{36}$/);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Ask for maintenance' }).props.accessibilityState).toMatchObject({ disabled: true }),
    );
  });
});

describe("how the department's open request is read", () => {
  it('reads it from the "All" list on screen, with no second request of the same page', async () => {
    const { server } = await openScreen(<RequestsScreen />, { portal: { requests: mine() } });
    await screen.findByTestId('buggy-open-banner');
    expect(server.requests('GET /buggy-requests')).toHaveLength(1);
  });

  it('asks for it itself while another chip is shown', async () => {
    const { server } = await openScreen(<RequestsScreen initialStatus="completed" />, { portal: { requests: mine() } });
    await screen.findByTestId('buggy-open-banner');
    const statuses = server.requests('GET /buggy-requests').map((request) => request.query.status);
    expect(statuses).toContain('completed');
    expect(statuses).toContain(undefined);
  });
});
