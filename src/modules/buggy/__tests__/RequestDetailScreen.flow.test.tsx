/**
 * The request detail through the harness (acceptance 5 and 6): who asked, the facts, the progress line for every status (a
 * cancelled request ends in a rejected step), Cancel by what the record allows (it asks first, shows at once and is put back with
 * the server's sentence on a 409), and the manager's sheet (status, assignee from the detail's list, notes, one PATCH with only what
 * changed, a 409 `active_request_exists` said as its sentence).
 */
import React from 'react';
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, conflict, forbidden, type ScreenHarness } from '@/testing';

import { requestDetailKey, requestListKey } from '../keys';
import { parseRequest } from '../schemas';
import { OFFLINE_EMPTY_MESSAGE, OFFLINE_SHARED_MESSAGE, RequestDetailScreen } from '../screens/RequestDetailScreen';
import { CAPS, MANAGER_CAPS, openScreen } from '../testing/open';
import { GARDENERS, OTHER_PERSON, rawRequest } from '../testing/portal';

// A loaded machine can be slow to settle an animation or a request: wait longer than the default second.
configure({ asyncUtilTimeout: 4000 });

// Every test asks about a request of its own. The query cache of a phone is saved to disk a moment after it changes, and a test that
// follows another one starts from a clean disk only most of the time: a request id used by two tests could show the first test's copy.
let lastId = 600;
let ID = lastId;
beforeEach(() => {
  resetNetMonitor();
  lastId += 10;
  ID = lastId;
});

const statusPill = () => within(screen.getByTestId('person-header')).getByTestId('status-pill');

describe('what the detail shows', () => {
  it('shows who asked, where, why and how urgent, with the assignee and the notes', async () => {
    await openScreen(<RequestDetailScreen id={ID} />, {
      portal: {
        requests: [
          rawRequest({
            id: ID,
            status: 'assigned',
            priority: 'urgent',
            location: 'Test Villa 4',
            reason: 'The buggy has a flat tyre',
            assigned_to: GARDENERS[0],
            notes: 'Parts are on the way',
          }),
        ],
      },
    });

    expect(await screen.findByText('Test Employee')).toBeTruthy();
    expect(screen.getByText('Test Kitchen · Test Cook · TEST0004')).toBeTruthy();
    expect(within(statusPill()).getByText('Assigned')).toBeTruthy();

    const facts = within(screen.getByTestId('facts-card'));
    expect(facts.getByText('Test Kitchen')).toBeTruthy();
    expect(facts.getByText('Test Villa 4')).toBeTruthy();
    expect(facts.getByText('The buggy has a flat tyre')).toBeTruthy();
    expect(facts.getByText('Urgent')).toBeTruthy();
    expect(facts.getByText('Fri 20 Nov 2026, 09:00')).toBeTruthy();
    expect(facts.getByText('Test Gardener One')).toBeTruthy();
    expect(facts.getByText('Parts are on the way')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Maintenance request' })).toBeTruthy();
  });

  it('leaves out the place, the assignee and the notes a request does not have', async () => {
    await openScreen(<RequestDetailScreen id={ID} />, { portal: { requests: [rawRequest({ id: ID, location: null })] } });
    await screen.findByText('Test Employee');
    const facts = within(screen.getByTestId('facts-card'));
    expect(facts.queryByText('Location')).toBeNull();
    expect(facts.queryByText('Assigned to')).toBeNull();
    expect(facts.queryByText('Notes')).toBeNull();
  });

  it('opens at once with what the list row knew, and shows the answer when it comes', async () => {
    const row = parseRequest(rawRequest({ id: ID, reason: 'What the row knew' }));
    await openScreen(<RequestDetailScreen id={ID} />, {
      portal: { requests: [rawRequest({ id: ID, reason: 'What the server says now' })] },
      beforeShow: (app) => {
        app.client.setQueryData(requestListKey('all'), { pages: [{ data: [row], meta: {} }], pageParams: [undefined] });
      },
    });
    expect(await screen.findByText('What the server says now')).toBeTruthy();
  });
});

describe('the progress line', () => {
  const STEPS = ['pending', 'assigned', 'in_progress', 'completed'] as const;
  const LABELS: Record<(typeof STEPS)[number], string> = { pending: 'Pending', assigned: 'Assigned', in_progress: 'In progress', completed: 'Completed' };

  it.each([
    ['pending', ['now', 'waiting', 'waiting', 'waiting']],
    ['assigned', ['done', 'now', 'waiting', 'waiting']],
    ['in_progress', ['done', 'done', 'now', 'waiting']],
    ['completed', ['done', 'done', 'done', 'done']],
  ] as const)('is Pending, Assigned, In progress, Completed for a %s request', async (status, states) => {
    await openScreen(<RequestDetailScreen id={ID} />, {
      portal: { requests: [rawRequest({ id: ID, status, completed_at: status === 'completed' ? '2026-11-21T10:30:00+05:00' : null, assigned_to: status === 'pending' ? null : GARDENERS[1] })] },
    });
    await screen.findByText('Test Employee');

    STEPS.forEach((step, index) => {
      const row = screen.getByTestId(`route-step-${step}`);
      expect(within(row).getByText(LABELS[step])).toBeTruthy();
      const caption = { done: 'Approved', now: 'Waiting for a decision', waiting: 'Not started yet' }[states[index]];
      expect(within(row).getByText(new RegExp(`^${caption}`))).toBeTruthy();
    });
    expect(screen.queryByTestId('route-step-cancelled')).toBeNull();
    // The words a screen reader hears do not speak of approvals.
    const first = screen.getByTestId('route-step-pending');
    expect(first.props.accessibilityLabel).toMatch(/^Pending: (done|where it is now)/);
    expect(first.props.accessibilityLabel).not.toMatch(/approved/i);
  });

  it('shows the moment it was asked and the moment it was completed, in Maldives time', async () => {
    await openScreen(<RequestDetailScreen id={ID} />, {
      portal: { requests: [rawRequest({ id: ID, status: 'completed', completed_at: '2026-11-21T10:30:00+05:00' })] },
    });
    await screen.findByText('Test Employee');
    expect(within(screen.getByTestId('route-step-pending')).getByText(/Fri 20 Nov 2026, 09:00/)).toBeTruthy();
    expect(within(screen.getByTestId('route-step-completed')).getByText(/Sat 21 Nov 2026, 10:30/)).toBeTruthy();
  });

  it('names who the request was assigned to', async () => {
    await openScreen(<RequestDetailScreen id={ID} />, { portal: { requests: [rawRequest({ id: ID, status: 'assigned', assigned_to: GARDENERS[2] })] } });
    await screen.findByText('Test Employee');
    expect(within(screen.getByTestId('route-step-assigned')).getByText('Assigned to Test Gardener Three')).toBeTruthy();
  });

  it('draws a cancelled request as the steps it reached, then Cancelled as a rejected step', async () => {
    await openScreen(<RequestDetailScreen id={ID} />, { portal: { requests: [rawRequest({ id: ID, status: 'cancelled' })] } });
    await screen.findByText('Test Employee');

    expect(within(screen.getByTestId('route-step-pending')).getByText(/^Approved/)).toBeTruthy();
    const cancelled = screen.getByTestId('route-step-cancelled');
    expect(within(cancelled).getByText('Cancelled')).toBeTruthy();
    expect(within(cancelled).getByText('Rejected')).toBeTruthy();
    expect(cancelled.props.accessibilityLabel).toBe('Cancelled: the request was cancelled');
    expect(screen.queryByTestId('route-step-in_progress')).toBeNull();
    expect(screen.queryByTestId('route-step-completed')).toBeNull();
    expect(within(statusPill()).getByText('Cancelled')).toBeTruthy();
  });
});

describe('Cancel request', () => {
  const seedList = (app: ScreenHarness, requests: Record<string, unknown>[]) => {
    app.client.setQueryData(requestListKey('all'), {
      pages: [{ data: requests.map((request) => parseRequest(request)), meta: {} }],
      pageParams: [undefined],
    });
    app.client.setQueryData(requestDetailKey(ID), { data: parseRequest(requests[0]), meta: {} });
  };
  const listStatuses = (app: ScreenHarness) =>
    (app.client.getQueryData(requestListKey('all')) as { pages: { data: { id: number; status: string }[] }[] }).pages[0].data.map(
      (row) => `${row.id}:${row.status}`,
    );

  it.each([
    ['pending', true],
    ['assigned', true],
    ['in_progress', false],
    ['completed', false],
    ['cancelled', false],
  ] as const)('is there for a %s request only when the record says can.cancel (%s)', async (status, shown) => {
    await openScreen(<RequestDetailScreen id={ID} />, { portal: { requests: [rawRequest({ id: ID, status })] } });
    await screen.findByText('Test Employee');
    expect(screen.queryByTestId('buggy-cancel') !== null).toBe(shown);
  });

  it('asks first, then sends the cancel through the outbox, and the request shows as cancelled at once', async () => {
    const requests = [rawRequest({ id: ID, status: 'pending' }), rawRequest({ id: ID + 1 })];
    const { app, server } = await openScreen(<RequestDetailScreen id={ID} />, {
      portal: { requests },
      beforeShow: (opened) => seedList(opened, requests),
    });
    await fireEvent.press(await screen.findByTestId('buggy-cancel'));

    // The question comes first: nothing is sent until the person agrees.
    expect(await screen.findByText('Cancel this request?')).toBeTruthy();
    expect(server.requests('POST /buggy-requests/:id/cancel')).toHaveLength(0);
    expect(listStatuses(app)).toEqual([`${ID}:pending`, `${ID + 1}:pending`]);

    await fireEvent.press(screen.getByRole('button', { name: 'Yes, cancel it' }));

    await waitFor(() => expect(within(statusPill()).getByText('Cancelled')).toBeTruthy());
    await waitFor(() => expect(server.applied('POST /buggy-requests/:id/cancel')).toHaveLength(1));
    const [sent] = server.requests('POST /buggy-requests/:id/cancel');
    expect(sent.path).toBe(`/buggy-requests/${ID}/cancel`);
    expect(sent.idempotencyKey).toBeTruthy();
    // The Cancel row goes with the status.
    await waitFor(() => expect(screen.queryByTestId('buggy-cancel')).toBeNull());
  });

  it('does nothing when the person keeps the request', async () => {
    const requests = [rawRequest({ id: ID })];
    const { app, server } = await openScreen(<RequestDetailScreen id={ID} />, {
      portal: { requests },
      beforeShow: (opened) => seedList(opened, requests),
    });
    await fireEvent.press(await screen.findByTestId('buggy-cancel'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Keep it' }));
    expect(server.requests('POST /buggy-requests/:id/cancel')).toHaveLength(0);
    expect(listStatuses(app)).toEqual([`${ID}:pending`]);
  });

  it("puts the request back, and says 'This request is already being worked on.', when the server answers 409 in_progress", async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const requests = [rawRequest({ id: ID, status: 'assigned', assigned_to: GARDENERS[0] })];
    const { app, server } = await openScreen(<RequestDetailScreen id={ID} />, {
      portal: { requests },
      customize: (s) =>
        s.post(
          '/buggy-requests/:id/cancel',
          async () => {
            await held;
            return conflict('in_progress', 'The server says it is being worked on.');
          },
          { idempotency: 'required' },
        ),
      beforeShow: (opened) => seedList(opened, requests),
    });
    await fireEvent.press(await screen.findByTestId('buggy-cancel'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Yes, cancel it' }));

    // It shows as cancelled while the server has not answered...
    await waitFor(() => expect(server.requests('POST /buggy-requests/:id/cancel')).toHaveLength(1));
    expect(listStatuses(app)).toEqual([`${ID}:cancelled`]);

    // ...and is back, with the plan's own sentence on screen, when the server refuses it.
    release();
    expect(await screen.findByText('This request is already being worked on.')).toBeTruthy();
    await waitFor(() => expect(listStatuses(app)).toEqual([`${ID}:assigned`]));
    await waitFor(() => expect(within(statusPill()).getByText('Assigned')).toBeTruthy());
    expect(screen.getByTestId('buggy-cancel')).toBeTruthy();
  });

  it('puts it back too when the request changed in the meantime (409 stale)', async () => {
    const requests = [rawRequest({ id: ID })];
    const { app } = await openScreen(<RequestDetailScreen id={ID} />, {
      portal: { requests },
      customize: (s) => s.post('/buggy-requests/:id/cancel', conflict('stale', 'That request changed while you were looking at it.', 'stale'), { idempotency: 'required' }),
      beforeShow: (opened) => seedList(opened, requests),
    });
    await fireEvent.press(await screen.findByTestId('buggy-cancel'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Yes, cancel it' }));
    expect(await screen.findByText('That request changed while you were looking at it.')).toBeTruthy();
    await waitFor(() => expect(listStatuses(app)).toEqual([`${ID}:pending`]));
  });
});

describe("the manager's sheet", () => {
  const managing = (requests: Record<string, unknown>[], options: Parameters<typeof openScreen>[1] = {}) =>
    openScreen(<RequestDetailScreen id={ID} />, { caps: MANAGER_CAPS, portal: { manager: true, requests }, ...options });

  it('is there for a record with can.manage, and not for anyone else', async () => {
    await openScreen(<RequestDetailScreen id={ID} />, { portal: { requests: [rawRequest({ id: ID })] } });
    await screen.findByText('Test Employee');
    expect(screen.queryByTestId('buggy-update')).toBeNull();
  });

  it('offers the five statuses, the people of the detail, and the notes', async () => {
    await managing([rawRequest({ id: ID, status: 'pending', notes: 'Seen by the team' })]);
    await fireEvent.press(await screen.findByTestId('buggy-update'));

    const sheet = within(await screen.findByTestId('buggy-manage'));
    for (const name of ['Pending', 'Assigned', 'In progress', 'Completed', 'Cancelled']) {
      expect(sheet.getByRole('radio', { name })).toBeTruthy();
    }
    expect(sheet.getByRole('radio', { name: 'Pending' }).props.accessibilityState).toMatchObject({ checked: true });
    expect(sheet.getByDisplayValue('Seen by the team')).toBeTruthy();

    await fireEvent.press(sheet.getByTestId('buggy-manage-assignee'));
    const people = within(await screen.findByTestId('buggy-manage-assignees'));
    for (const person of GARDENERS) expect(people.getByRole('checkbox', { name: new RegExp(person.name) })).toBeTruthy();
  });

  it('sends one PATCH with the status, the assignee and the new notes, and the detail shows them at once', async () => {
    const { server } = await managing([rawRequest({ id: ID, status: 'pending' })]);
    await fireEvent.press(await screen.findByTestId('buggy-update'));

    const sheet = within(await screen.findByTestId('buggy-manage'));
    await fireEvent.press(sheet.getByRole('radio', { name: 'Assigned' }));
    await fireEvent.press(sheet.getByTestId('buggy-manage-assignee'));
    await fireEvent.press(await screen.findByRole('checkbox', { name: /Test Gardener Two/ }));
    await fireEvent.changeText(screen.getByLabelText('Notes'), 'Bring the trailer');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(server.applied('PATCH /buggy-requests/:id')).toHaveLength(1));
    const [sent] = server.requests('PATCH /buggy-requests/:id');
    expect(sent.path).toBe(`/buggy-requests/${ID}`);
    expect(sent.body).toEqual({ status: 'assigned', assigned_to: 9022, notes: 'Bring the trailer' });
    expect(sent.idempotencyKey).toBeTruthy();

    await waitFor(() => expect(within(statusPill()).getByText('Assigned')).toBeTruthy());
    const facts = within(screen.getByTestId('facts-card'));
    expect(facts.getByText('Test Gardener Two')).toBeTruthy();
    expect(facts.getByText('Bring the trailer')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('buggy-manage')).toBeNull());
  });

  it('sends only the status when only the status was changed', async () => {
    const { server } = await managing([rawRequest({ id: ID, status: 'assigned', assigned_to: GARDENERS[0], notes: 'Seen' })]);
    await fireEvent.press(await screen.findByTestId('buggy-update'));
    const sheet = within(await screen.findByTestId('buggy-manage'));
    await fireEvent.press(sheet.getByRole('radio', { name: 'In progress' }));
    await fireEvent.press(sheet.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(server.applied('PATCH /buggy-requests/:id')).toHaveLength(1));
    expect(server.requests('PATCH /buggy-requests/:id')[0].body).toEqual({ status: 'in_progress' });
  });

  it('sends nothing when nothing was changed, and closes', async () => {
    const { server } = await managing([rawRequest({ id: ID, status: 'pending' })]);
    await fireEvent.press(await screen.findByTestId('buggy-update'));
    await fireEvent.press(within(await screen.findByTestId('buggy-manage')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByTestId('buggy-manage')).toBeNull());
    expect(server.requests('PATCH /buggy-requests/:id')).toHaveLength(0);
  });

  it('completing a request is a status like the others, and the Cancel row goes with it', async () => {
    const { server } = await managing([rawRequest({ id: ID, status: 'in_progress', can: { cancel: false, manage: true } })]);
    await fireEvent.press(await screen.findByTestId('buggy-update'));
    const sheet = within(await screen.findByTestId('buggy-manage'));
    await fireEvent.press(sheet.getByRole('radio', { name: 'Completed' }));
    await fireEvent.press(sheet.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(server.requests('PATCH /buggy-requests/:id')[0].body).toEqual({ status: 'completed' }));
    await waitFor(() => expect(within(statusPill()).getByText('Completed')).toBeTruthy());
    await waitFor(() => expect(within(screen.getByTestId('route-step-completed')).getByText(/Sat 21 Nov 2026, 10:30/)).toBeTruthy());
  });

  it("puts the request back and says the sentence when the server answers 409 active_request_exists", async () => {
    // The request of this department was cancelled and another one is open now: moving it back to pending would make two.
    const { server } = await managing(
      [rawRequest({ id: ID, status: 'cancelled' }), rawRequest({ id: ID + 1, status: 'assigned' })],
      {
        customize: (s) =>
          s.patch('/buggy-requests/:id', conflict('active_request_exists', 'That department already has another active request.'), { idempotency: 'required' }),
      },
    );
    await fireEvent.press(await screen.findByTestId('buggy-update'));
    const sheet = within(await screen.findByTestId('buggy-manage'));
    await fireEvent.press(sheet.getByRole('radio', { name: 'Pending' }));
    await fireEvent.press(sheet.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(server.requests('PATCH /buggy-requests/:id')).toHaveLength(1));
    expect(await screen.findByText('That department already has another active request.')).toBeTruthy();
    await waitFor(() => expect(within(statusPill()).getByText('Cancelled')).toBeTruthy());
  });

  it('says a plain sentence of its own when the 409 comes with no words', async () => {
    await managing([rawRequest({ id: ID, status: 'cancelled' })], {
      customize: (s) => s.patch('/buggy-requests/:id', conflict('active_request_exists', ' '), { idempotency: 'required' }),
    });
    await fireEvent.press(await screen.findByTestId('buggy-update'));
    const sheet = within(await screen.findByTestId('buggy-manage'));
    await fireEvent.press(sheet.getByRole('radio', { name: 'Pending' }));
    await fireEvent.press(sheet.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('That department already has another open request.')).toBeTruthy();
  });

  it('starts over each time it opens', async () => {
    await managing([rawRequest({ id: ID, status: 'pending' })]);
    await fireEvent.press(await screen.findByTestId('buggy-update'));
    await fireEvent.press(within(await screen.findByTestId('buggy-manage')).getByRole('radio', { name: 'Completed' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByTestId('buggy-manage')).toBeNull());

    await fireEvent.press(screen.getByTestId('buggy-update'));
    expect(within(await screen.findByTestId('buggy-manage')).getByRole('radio', { name: 'Pending' }).props.accessibilityState).toMatchObject({ checked: true });
  });
});

describe('the other states', () => {
  it('is forbidden, and asks nothing, for a person without buggy.access', async () => {
    const { server } = await openScreen(<RequestDetailScreen id={ID} />, { caps: ['buggy.menu'] });
    expect(await screen.findByTestId('buggy-detail-forbidden')).toBeTruthy();
    expect(server.requests('GET /buggy-requests/:id')).toHaveLength(0);
  });

  it('says it cannot find a request whose id is not a number', async () => {
    const { server } = await openScreen(<RequestDetailScreen id={null} />);
    expect(await screen.findByText("We couldn't find that request")).toBeTruthy();
    expect(server.requests('GET /buggy-requests/:id')).toHaveLength(0);
  });

  it('says it cannot find a request the server does not know (404)', async () => {
    const { server } = await openScreen(<RequestDetailScreen id={ID} />, { portal: { requests: [rawRequest({ id: ID + 1 })] } });
    expect(await screen.findByText("We couldn't find that request")).toBeTruthy();
    expect(screen.getByText('It may have been cancelled.')).toBeTruthy();
    expect(server.requests('GET /buggy-requests/:id')).toHaveLength(1);
  });

  it('does not show an old copy as if it were live once the server says the request is gone', async () => {
    const { app } = await openScreen(<RequestDetailScreen id={ID} />, { portal: { requests: [] } });
    await screen.findByText("We couldn't find that request");

    // The phone still holds a copy of it (saved before the request was cancelled and removed).
    await act(async () => {
      app.client.setQueryData(requestDetailKey(ID), { data: parseRequest(rawRequest({ id: ID })), meta: {} });
    });
    expect(await screen.findByTestId('buggy-cancel')).toBeTruthy();

    await act(async () => {
      await app.client.refetchQueries({ queryKey: requestDetailKey(ID) });
    });
    expect(await screen.findByText("We couldn't find that request")).toBeTruthy();
    expect(screen.queryByTestId('buggy-cancel')).toBeNull();
  });

  it('says access was refused when the server answers 403', async () => {
    await openScreen(<RequestDetailScreen id={ID} />, { customize: (s) => s.get('/buggy-requests/:id', forbidden()) });
    expect(await screen.findByTestId('buggy-detail-forbidden')).toBeTruthy();
  });

  it('offers to try again when the server fails', async () => {
    await openScreen(<RequestDetailScreen id={ID} />, {
      portal: { requests: [rawRequest({ id: ID })] },
      customize: (s) => s.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /buggy-requests/:id', times: 1 }),
    });
    await fireEvent.press(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Test Employee')).toBeTruthy();
  });

  it('shows the saved request under an offline note when the phone has no connection', async () => {
    const saved = parseRequest(rawRequest({ id: ID, reason: 'Saved on this phone' }));
    const { server } = await openScreen(<RequestDetailScreen id={ID} />, {
      offline: true,
      beforeShow: (app) => {
        app.client.setQueryData(requestDetailKey(ID), { data: saved, meta: {} });
      },
    });
    expect(await screen.findByText('Saved on this phone')).toBeTruthy();
    expect(screen.getByTestId('buggy-detail-offline-banner')).toBeTruthy();
    expect(server.requests('GET /buggy-requests/:id')).toHaveLength(0);
  });

  it('says what an offline phone without the request is missing', async () => {
    await openScreen(<RequestDetailScreen id={ID} />, { offline: true });
    expect(await screen.findByText(OFFLINE_EMPTY_MESSAGE)).toBeTruthy();
  });

  it('says a shared phone keeps nothing', async () => {
    await openScreen(<RequestDetailScreen id={ID} />, { offline: true, shared: true, session: 'security' });
    expect(await screen.findByText(OFFLINE_SHARED_MESSAGE)).toBeTruthy();
  });

  it('shows another requester as their own request does', async () => {
    await openScreen(<RequestDetailScreen id={ID} />, {
      caps: [...CAPS, 'buggy.manage'],
      portal: { manager: true, requests: [rawRequest({ id: ID, requester: OTHER_PERSON, department: 'Test Restaurant' })] },
    });
    expect(await screen.findByText('Test Waiter')).toBeTruthy();
    expect(screen.getByText('Test Restaurant · Test Waiter · TEST0031')).toBeTruthy();
  });
});
