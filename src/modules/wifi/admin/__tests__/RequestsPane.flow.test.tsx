/**
 * The approver's side of the WiFi screen (acceptance 1, 2, 3, 7 and 8): the control that only the approver account has, the
 * Requests pane, and Approve and Reject with the 5-second Undo: the card folds away and the count drops, the write waits in the
 * outbox, Undo cancels it so that the server never hears of it, and without Undo it is sent once the window has passed. A refusal
 * by the server puts the card back with the server's own sentence.
 *
 * The timers run on fake time, so the 5 seconds do not cost 5 real seconds.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, ok } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import { WIFI_UNDO_MS } from '../constants';
import { resetDecisions } from '../outbox';
import { deferred } from '../testing/deferred';
import { STAFF_CAPS, openApprover } from '../testing/open';

jest.mock('../../copy', () => ({ copyText: jest.fn() }));
// The spinner turns for ever on the fake clock: seconds of fake time would cost a frame every 16 ms. It is not under test here.
jest.mock('@/ui/primitives/Spinner', () => ({ Spinner: () => null }));

// The clock only moves when a test moves it (or when a `findBy` waits), so a slow machine cannot let the 5 seconds pass by itself.
const FAKE: Parameters<typeof jest.useFakeTimers>[0] = {
  doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
};

const APPROVE = 'POST /wifi/device-requests/:id/approve';
const REJECT = 'POST /wifi/device-requests/:id/reject';
const LIST = 'GET /wifi/device-requests';

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  resetDecisions();
  jest.useFakeTimers(FAKE);
});

afterEach(() => {
  jest.useRealTimers();
});

const advance = async (ms: number) => {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
};

const approveButton = (id: string) => screen.queryByRole('button', { name: id });
const ALI_APPROVE = 'Approve Ali Testson, 1 to 2 devices';
const ALI_REJECT = 'Reject Ali Testson';

describe('the control', () => {
  it('shows "My WiFi" and "Requests (3)" to the approver account, and the screen starts on My WiFi', async () => {
    await openApprover();

    expect(await screen.findByRole('radio', { name: 'My WiFi' })).toBeTruthy();
    expect(await screen.findByRole('radio', { name: 'Requests, 3 waiting' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'My WiFi' }).props.accessibilityState).toMatchObject({ checked: true });
    expect(await screen.findByTestId('wifi-code-card')).toBeTruthy();
    expect(screen.queryByTestId('wifi-requests-hint')).toBeNull();
  });

  it('shows nothing of it to a person without wifi.admin, who sees the staff view and asks for no requests', async () => {
    const { server } = await openApprover({ caps: STAFF_CAPS, portal: { isApprover: false, pendingRequests: 0 } });

    expect(await screen.findByTestId('wifi-code-card')).toBeTruthy();
    expect(screen.queryByTestId('wifi-pane-control')).toBeNull();
    expect(screen.queryByRole('radio', { name: 'My WiFi' })).toBeNull();
    expect(server.requests(LIST)).toHaveLength(0);
  });

  it('switches to the Requests pane and back', async () => {
    await openApprover();
    await screen.findByTestId('wifi-code-card');

    await fireEvent.press(screen.getByRole('radio', { name: 'Requests, 3 waiting' }));

    expect(await screen.findByTestId('wifi-requests-list')).toBeTruthy();
    expect(screen.queryByTestId('wifi-code-card')).toBeNull();

    await fireEvent.press(screen.getByRole('radio', { name: 'My WiFi' }));

    expect(await screen.findByTestId('wifi-code-card')).toBeTruthy();
    expect(screen.queryByTestId('wifi-requests-list')).toBeNull();
  });

  it('opens straight on the Requests pane from /m/wifi/requests', async () => {
    await openApprover({ start: 'requests' });

    expect(await screen.findByTestId('wifi-requests-list')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Requests, 3 waiting' }).props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.queryByTestId('wifi-code-card')).toBeNull();
  });

  it('gives the staff view on /m/wifi/requests to a person who is not the approver', async () => {
    await openApprover({ start: 'requests', caps: STAFF_CAPS, portal: { isApprover: false, pendingRequests: 0 } });

    expect(await screen.findByTestId('wifi-code-card')).toBeTruthy();
    expect(screen.queryByTestId('wifi-requests-list')).toBeNull();
  });
});

describe('the Requests pane', () => {
  it('shows the hint, one card for each request and a link to the staff WiFi codes', async () => {
    const { server } = await openApprover({ start: 'requests' });
    await screen.findByTestId('wifi-requests-list');

    expect(screen.getByText('Only the sysadmin account can approve. Approving raises the limit on the gateway.')).toBeTruthy();
    expect(screen.getByTestId('wifi-codes-link')).toBeTruthy();
    expect(screen.getByText('Staff WiFi codes')).toBeTruthy();
    expect(server.requests(LIST)[0].query).toMatchObject({ status: 'pending' });

    const card = screen.getByTestId('wifi-request-11');
    expect(within(card).getByText('Ali Testson')).toBeTruthy();
    expect(within(card).getByText('TEST0101 · Housekeeping')).toBeTruthy();
    expect(within(card).getByLabelText('From 1 to 2 devices')).toBeTruthy();
    expect(within(card).getByText('“I use a tablet for the room checklist as well as my phone.”')).toBeTruthy();
    expect(within(card).getByText('5 min ago')).toBeTruthy();
    expect(within(card).getByRole('button', { name: ALI_APPROVE })).toBeTruthy();
    expect(within(card).getByRole('button', { name: ALI_REJECT })).toBeTruthy();

    // A request made yesterday says so, and one for three devices says that.
    expect(within(screen.getByTestId('wifi-request-12')).getByText('Yesterday')).toBeTruthy();
    expect(within(screen.getByTestId('wifi-request-13')).getByLabelText('From 2 to 3 devices')).toBeTruthy();
  });

  it('keeps both buttons at 48 pt or more, and names the person on each', async () => {
    await openApprover({ start: 'requests' });
    await screen.findByTestId('wifi-requests-list');

    for (const name of [ALI_APPROVE, ALI_REJECT]) {
      const button = screen.getByRole('button', { name });
      const flat = Object.assign({}, ...[button.props.style].flat(Infinity).filter(Boolean));
      expect(flat.minHeight).toBeGreaterThanOrEqual(48);
    }
  });

  it('says "No requests waiting" when there are none', async () => {
    await openApprover({ start: 'requests', admin: { requests: [] }, portal: { pendingRequests: 0 } });

    expect(await screen.findByText('No requests waiting')).toBeTruthy();
    expect(screen.getByText('New requests show up here and on your Home.')).toBeTruthy();
    expect(screen.queryByTestId('wifi-requests-list')).toBeNull();
    // The control has no number to show.
    expect(screen.getByRole('radio', { name: 'Requests' })).toBeTruthy();
  });

  it('shows a card with the footprint of two requests while it loads', async () => {
    const held = deferred();
    await openApprover({
      start: 'requests',
      customize: (fake, admin) =>
        fake.get('/wifi/device-requests', async () => {
          await held.promise;
          return ok(admin.requests, { next_cursor: null, has_more: false });
        }),
    });

    expect(await screen.findByTestId('wifi-requests-loading')).toBeTruthy();
    expect(screen.getByLabelText('Loading requests')).toBeTruthy();
    expect(screen.queryByTestId('wifi-requests-list')).toBeNull();
    expect(screen.queryByText('No requests waiting')).toBeNull();

    held.release();
    expect(await screen.findByTestId('wifi-requests-list')).toBeTruthy();
  });

  it('says it could not load the requests, and reads them again on "Try again"', async () => {
    let broken = true;
    const { server } = await openApprover({
      start: 'requests',
      customize: (fake, admin) => {
        fake.get('/wifi/device-requests', () =>
          broken ? apiError('server_error', 'Something broke.', 500) : ok(admin.requests, { next_cursor: null, has_more: false }),
        );
      },
    });

    expect(await screen.findByTestId('wifi-requests-error')).toBeTruthy();
    expect(screen.getByText("Couldn't load requests")).toBeTruthy();
    expect(screen.queryByTestId('wifi-requests-empty')).toBeNull();

    broken = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByTestId('wifi-requests-list')).toBeTruthy();
    expect(server.requests(LIST).length).toBeGreaterThanOrEqual(2);
  });

  it('offers "Show more" when more requests wait than one page holds, and adds the next page', async () => {
    const { server } = await openApprover({ start: 'requests', admin: { pageSize: 2 } });
    await screen.findByTestId('wifi-requests-list');
    expect(screen.queryByTestId('wifi-request-11')).toBeNull();
    expect(screen.getByTestId('wifi-request-13')).toBeTruthy();
    expect(screen.getByTestId('wifi-request-12')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('wifi-requests-more'));

    expect(await screen.findByTestId('wifi-request-11')).toBeTruthy();
    expect(server.requests(LIST).map((entry) => entry.query.cursor)).toEqual([undefined, '12']);
    expect(screen.queryByTestId('wifi-requests-more')).toBeNull();
  });
});

describe('approve', () => {
  it('folds the card away at once, drops the count, and shows "Approved · Ali can use 2 devices" with Undo; nothing is sent yet', async () => {
    const { app, server } = await openApprover({ start: 'requests' });
    await screen.findByTestId('wifi-requests-list');

    await fireEvent.press(screen.getByRole('button', { name: ALI_APPROVE }));

    expect(await screen.findByText('Approved · Ali can use 2 devices')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy();
    // The card has folded: it is no longer for a screen reader or a finger, and the number went from 3 to 2.
    await waitFor(() => expect(approveButton(ALI_APPROVE)).toBeNull());
    expect(await screen.findByRole('radio', { name: 'Requests, 2 waiting' })).toBeTruthy();
    // The write waits in the outbox for the Undo window, and has not reached the server.
    const entries = await app.outbox().list({ module: 'wifi' });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ kind: 'request_approve', method: 'POST', path: '/wifi/device-requests/11/approve', state: 'pending' });
    expect(entries[0].notBefore! - Date.now()).toBeLessThanOrEqual(WIFI_UNDO_MS);
    expect(entries[0].notBefore! - Date.now()).toBeGreaterThan(WIFI_UNDO_MS - 2000);
    await advance(2_000);
    expect(server.requests(APPROVE)).toHaveLength(0);
  });

  it('takes the approval back with Undo: the entry is cancelled, the card unfolds, and the server never hears of it', async () => {
    const { app, server } = await openApprover({ start: 'requests' });
    await screen.findByTestId('wifi-requests-list');
    await fireEvent.press(screen.getByRole('button', { name: ALI_APPROVE }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Undo' }));

    expect(await screen.findByRole('button', { name: ALI_APPROVE })).toBeTruthy();
    expect(await screen.findByRole('radio', { name: 'Requests, 3 waiting' })).toBeTruthy();
    expect(await app.outbox().list({ module: 'wifi' })).toEqual([]);

    // Well past the window: still nothing.
    await advance(WIFI_UNDO_MS + 3_000);
    expect(server.requests(APPROVE)).toHaveLength(0);
    expect(server.requests(REJECT)).toHaveLength(0);
    expect(screen.getByRole('button', { name: ALI_APPROVE })).toBeTruthy();
  });

  it('sends the approval once the window has passed, with the same key as the outbox entry, and then the card is gone for good', async () => {
    const { app, server, admin } = await openApprover({ start: 'requests' });
    await screen.findByTestId('wifi-requests-list');
    await fireEvent.press(screen.getByRole('button', { name: ALI_APPROVE }));
    const [entry] = await app.outbox().list({ module: 'wifi' });

    await advance(WIFI_UNDO_MS - 1_000);
    expect(server.requests(APPROVE)).toHaveLength(0);
    await advance(2_500);

    await waitFor(() => expect(server.applied(APPROVE)).toHaveLength(1));
    const [sent] = server.requests(APPROVE);
    expect(sent.path).toBe('/wifi/device-requests/11/approve');
    expect(sent.bearer).toBe(app.token);
    expect(sent.idempotencyKey).toBe(entry.id);
    expect(admin.requests.find((item) => item.id === 11)?.status).toBe('approved');

    // The list is read again, and the approved request is not in it; the count stays at 2.
    await waitFor(() => expect(server.requests(LIST).length).toBeGreaterThanOrEqual(2));
    await waitFor(() => expect(screen.queryByTestId('wifi-request-11')).toBeNull());
    expect(screen.getByRole('radio', { name: 'Requests, 2 waiting' })).toBeTruthy();
    expect(screen.getByTestId('wifi-request-12')).toBeTruthy();
    expect(await app.outbox().list({ module: 'wifi' })).toEqual([]);
  });
});

describe('reject', () => {
  it('folds the card away and offers Undo on "Rejected"', async () => {
    const { app } = await openApprover({ start: 'requests' });
    await screen.findByTestId('wifi-requests-list');

    await fireEvent.press(screen.getByRole('button', { name: ALI_REJECT }));

    expect(await screen.findByText('Rejected')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('button', { name: ALI_REJECT })).toBeNull());
    const [entry] = await app.outbox().list({ module: 'wifi' });
    expect(entry).toMatchObject({ kind: 'request_reject', path: '/wifi/device-requests/11/reject' });
  });

  it('sends the rejection after the window, and not the approval', async () => {
    const { server, admin } = await openApprover({ start: 'requests' });
    await screen.findByTestId('wifi-requests-list');
    await fireEvent.press(screen.getByRole('button', { name: ALI_REJECT }));

    await advance(WIFI_UNDO_MS + 1_500);

    await waitFor(() => expect(server.applied(REJECT)).toHaveLength(1));
    expect(server.requests(APPROVE)).toHaveLength(0);
    expect(admin.requests.find((item) => item.id === 11)?.status).toBe('rejected');
    await waitFor(() => expect(screen.queryByTestId('wifi-request-11')).toBeNull());
  });

  it('is undone like an approval, and nothing is sent', async () => {
    const { app, server } = await openApprover({ start: 'requests' });
    await screen.findByTestId('wifi-requests-list');
    await fireEvent.press(screen.getByRole('button', { name: ALI_REJECT }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Undo' }));

    expect(await screen.findByRole('button', { name: ALI_REJECT })).toBeTruthy();
    await advance(WIFI_UNDO_MS + 2_000);
    expect(server.requests(REJECT)).toHaveLength(0);
    expect(await app.outbox().list({ module: 'wifi' })).toEqual([]);
  });
});

describe('when the server refuses', () => {
  it("puts the card back and says the server's sentence", async () => {
    const { server } = await openApprover({
      start: 'requests',
      admin: { decideFails: { status: 422, code: 'validation_failed', message: 'This request was already reviewed.' } },
    });
    await screen.findByTestId('wifi-requests-list');
    await fireEvent.press(screen.getByRole('button', { name: ALI_APPROVE }));
    await waitFor(() => expect(approveButton(ALI_APPROVE)).toBeNull());

    await advance(WIFI_UNDO_MS + 1_500);

    expect(await screen.findByText('This request was already reviewed.')).toBeTruthy();
    expect(await screen.findByRole('button', { name: ALI_APPROVE })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Requests, 3 waiting' })).toBeTruthy();
    expect(server.requests(APPROVE)).toHaveLength(1);
    // And the list was read again.
    await waitFor(() => expect(server.requests(LIST).length).toBeGreaterThanOrEqual(2));
  });

  it('puts a rejected rejection back too', async () => {
    await openApprover({
      start: 'requests',
      admin: { decideFails: { status: 404, code: 'not_found', message: "We couldn't find that request." } },
    });
    await screen.findByTestId('wifi-requests-list');
    await fireEvent.press(screen.getByRole('button', { name: ALI_REJECT }));

    await advance(WIFI_UNDO_MS + 1_500);

    expect(await screen.findByText("We couldn't find that request.")).toBeTruthy();
    expect(await screen.findByRole('button', { name: ALI_REJECT })).toBeTruthy();
  });
});

describe('without a connection', () => {
  it('keeps the list that was loaded, greys both buttons and answers "Needs a connection", with nothing queued', async () => {
    const { app } = await openApprover({ start: 'requests' });
    await screen.findByTestId('wifi-requests-list');
    await app.setOnline(false);

    const approve = await screen.findByRole('button', { name: ALI_APPROVE });
    expect(approve.props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByRole('button', { name: ALI_REJECT }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('wifi-request-11')).toBeTruthy();

    await fireEvent.press(approve);

    expect(await screen.findByText('Needs a connection')).toBeTruthy();
    expect(await app.outbox().list({ module: 'wifi' })).toEqual([]);
  });
});

describe('no access', () => {
  it('shows the no-access state when the server answers 403 to the list, and offers no link to the codes', async () => {
    await openApprover({ start: 'requests', admin: { forbidden: true } });

    expect(await screen.findByTestId('wifi-requests-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('wifi-codes-link')).toBeNull();
    expect(screen.queryByTestId('wifi-requests-list')).toBeNull();
  });
});
