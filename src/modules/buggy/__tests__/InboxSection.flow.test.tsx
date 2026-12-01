/**
 * The Buggy requests section of the Inbox (acceptance 7): the first three pending requests and "See all", with no title and no
 * count of its own (the Inbox host draws those); every state of plan 9.6; and a change notice that makes it fetch again.
 */
import React from 'react';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, fakeNotice, fakeSocket, forbidden } from '@/testing';

import { InboxSection } from '../components/InboxSection';
import { inboxRequestsKey } from '../keys';
import { parseRequest } from '../schemas';
import { MANAGER_CAPS, openScreen } from '../testing/open';
import { OTHER_PERSON, rawRequest } from '../testing/portal';

jest.mock('pusher-js/react-native', () => jest.requireActual('@/testing/socket').pusherModule);

// A loaded machine can be slow to settle an animation or a request: wait longer than the default second.
configure({ asyncUtilTimeout: 4000 });

// Every test asks about requests of its own (see RequestDetailScreen.flow.test.tsx for why).
let lastId = 1000;
let ID = lastId;
beforeEach(() => {
  resetNetMonitor();
  lastId += 100;
  ID = lastId;
});

const pending = (offset: number, reason: string) =>
  rawRequest({ id: ID + offset, status: 'pending', reason, requester: OTHER_PERSON, department: 'Test Restaurant', priority: 'urgent' });

const open = (requests: Record<string, unknown>[], options: Parameters<typeof openScreen>[1] = {}) =>
  openScreen(<InboxSection />, { caps: MANAGER_CAPS, portal: { manager: true, requests }, ...options });

describe('the rows', () => {
  it('shows the first three pending requests, and "See all"', async () => {
    const requests = [
      pending(1, 'First one'),
      pending(2, 'Second one'),
      pending(3, 'Third one'),
      pending(4, 'Fourth one'),
      rawRequest({ id: ID + 5, status: 'assigned', reason: 'Not pending' }),
    ];
    const { server } = await open(requests);

    expect(await screen.findByText('First one')).toBeTruthy();
    expect(screen.getByText('Second one')).toBeTruthy();
    expect(screen.getByText('Third one')).toBeTruthy();
    expect(screen.queryByText('Fourth one')).toBeNull();
    expect(screen.queryByText('Not pending')).toBeNull();
    // It asks for the pending ones, three at a time.
    const asked = server.requests('GET /buggy-requests').find((request) => request.query.status === 'pending');
    expect(asked?.query).toMatchObject({ status: 'pending', limit: '3' });
    expect(screen.getByRole('button', { name: /See all/ })).toBeTruthy();
  });

  it('shows what each request is: the pills, where, and who asked', async () => {
    await open([{ ...pending(1, 'Fix the beach gate'), location: 'Test Beach' }]);
    const row = await screen.findByTestId(`buggy-row-${ID + 1}`);
    expect(within(row).getByText('Test Beach')).toBeTruthy();
    expect(within(screen.getByTestId(`buggy-status-${ID + 1}`)).getByText('Pending')).toBeTruthy();
    expect(within(screen.getByTestId(`buggy-priority-${ID + 1}`)).getByText('Urgent')).toBeTruthy();
    expect(screen.getByTestId(`buggy-meta-${ID + 1}`)).toHaveTextContent(/^Test Waiter/);
  });

  it('draws no title and no count of its own: the Inbox host does', async () => {
    await open([pending(1, 'First one'), pending(2, 'Second one')]);
    await screen.findByText('First one');
    expect(screen.queryByText('Buggy requests')).toBeNull();
    expect(screen.queryByText('2')).toBeNull();
    expect(screen.queryByRole('header')).toBeNull();
  });

  it('opens a request from its row, and the list on the Pending chip from "See all"', async () => {
    const { app } = await open([pending(1, 'First one')]);
    await fireEvent.press(await screen.findByTestId(`buggy-row-${ID + 1}`));
    expect(app.router?.push).toHaveBeenCalledWith(`/m/buggy/${ID + 1}`);

    await fireEvent.press(screen.getByTestId('buggy-inbox-see-all'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/buggy?status=pending');
  });
});

describe('the states', () => {
  it('says nothing is waiting when no request is pending', async () => {
    await open([rawRequest({ id: ID + 1, status: 'completed' })]);
    expect(await screen.findByTestId('buggy-inbox-empty')).toBeTruthy();
    expect(screen.getByText('Nothing is waiting')).toBeTruthy();
    expect(screen.queryByTestId('buggy-inbox-see-all')).toBeNull();
  });

  it('says access was refused when the server answers 403', async () => {
    await open([], { customize: (server) => server.get('/buggy-requests', forbidden()) });
    expect(await screen.findByTestId('buggy-inbox-forbidden')).toBeTruthy();
  });

  it('offers to try again when the server fails, and shows the rows when it works', async () => {
    await open([pending(1, 'First one')], {
      customize: (server) => server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /buggy-requests', times: 1 }),
    });
    await fireEvent.press(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('First one')).toBeTruthy();
  });

  it('shows the saved rows when the phone has no connection', async () => {
    const saved = parseRequest(pending(1, 'Saved on this phone'));
    const { server } = await open([], {
      offline: true,
      beforeShow: (app) => {
        app.client.setQueryData(inboxRequestsKey(), { data: [saved], meta: {} });
      },
    });
    expect(await screen.findByText('Saved on this phone')).toBeTruthy();
    expect(server.requests('GET /buggy-requests')).toHaveLength(0);
  });

  it('says it cannot load them, with a way to try again, when the phone has no connection and nothing saved', async () => {
    await open([], { offline: true });
    expect(await screen.findByTestId('buggy-inbox-offline')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});

describe('a change notice', () => {
  it('makes the section fetch again, so a new pending request shows without pulling to refresh', async () => {
    const requests = [pending(1, 'First one')];
    const { app, portal } = await open(requests, {
      noJitter: true,
      settings: { realtime: { versions: true, socket: true, host: 'relay.test', key: 'k' } },
    });
    expect(await screen.findByText('First one')).toBeTruthy();
    expect(screen.queryByText('Brand new one')).toBeNull();

    const socket = fakeSocket(app.me?.user.id ?? 0);
    socket.connect();
    await waitFor(() => expect(socket.live).toBe(true));

    portal.requests.unshift(pending(9, 'Brand new one'));
    socket.emit([fakeNotice('buggy', 'request', ID + 9, 'created')]);

    expect(await screen.findByText('Brand new one')).toBeTruthy();
    expect(screen.getByText('First one')).toBeTruthy();
  });
});
