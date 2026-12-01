/**
 * The new request through the harness (acceptance 4): the three fields, the rules, the send through the outbox (once, with its
 * Idempotency-Key, even when the answer is lost), the department's open request that stops the form, a 409 `active_request_exists`
 * that says the banner sentence, a 429 that says its own, and a refused request that reopens with what was typed.
 */
import React from 'react';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { useOutbox } from '@/lib/outbox';
import { conflict, created, rateLimited, validationFailed } from '@/testing';

import { cancelEntry, createEntry } from '../api';
import { ACTIVE_REQUEST_SENTENCE, RATE_LIMITED_SENTENCE } from '../format';
import { NewRequestScreen } from '../screens/NewRequestScreen';
import { RequestsScreen } from '../screens/RequestsScreen';
import { CAPS, openScreen } from '../testing/open';
import { rawRequest } from '../testing/portal';

// A loaded machine can be slow to settle an animation or a request: wait longer than the default second.
configure({ asyncUtilTimeout: 4000 });

beforeEach(() => resetNetMonitor());

/** Shows the form for the refused request the phone holds, once there is one: what the list's error row opens. */
function ReopenRefused() {
  const { entries } = useOutbox('buggy');
  const refused = entries.find((entry) => entry.state === 'dead');
  return refused ? <NewRequestScreen retryId={refused.id} /> : null;
}

/** Shows the form for a refused cancel, once there is one: a hand-made `/new?retry=<id>` link that names the wrong kind of write. */
function ReopenRefusedCancel() {
  const { entries } = useOutbox('buggy');
  const refused = entries.find((entry) => entry.state === 'dead' && entry.kind === 'cancel');
  return refused ? <NewRequestScreen retryId={refused.id} /> : null;
}

async function fill(reason: string, location?: string) {
  await fireEvent.changeText(await screen.findByLabelText('Reason'), reason);
  if (location !== undefined) await fireEvent.changeText(screen.getByLabelText('Location (optional)'), location);
}

const send = () => fireEvent.press(screen.getByRole('button', { name: 'Send request' }));

describe('the form', () => {
  it('has a reason, a location and a priority of Low, Normal or Urgent (Normal to start with)', async () => {
    await openScreen(<NewRequestScreen />);
    expect(await screen.findByLabelText('Reason')).toBeTruthy();
    expect(screen.getByLabelText('Location (optional)')).toBeTruthy();
    const priority = within(screen.getByTestId('buggy-priority'));
    expect(priority.getByRole('radio', { name: 'Low' })).toBeTruthy();
    expect(priority.getByRole('radio', { name: 'Normal' }).props.accessibilityState).toMatchObject({ checked: true });
    expect(priority.getByRole('radio', { name: 'Urgent' })).toBeTruthy();
    expect(screen.getByLabelText('Reason').props.maxLength).toBe(1000);
    expect(screen.getByLabelText('Location (optional)').props.maxLength).toBe(255);
  });

  it('asks for the reason before anything is sent', async () => {
    const { server } = await openScreen(<NewRequestScreen />);
    await fill('   ');
    await send();
    expect(await screen.findByText('Say what needs fixing.')).toBeTruthy();
    expect(server.requests('POST /buggy-requests')).toHaveLength(0);
  });

  it('is forbidden, and asks nothing, for a person without buggy.request', async () => {
    const { server } = await openScreen(<NewRequestScreen />, { caps: CAPS });
    expect(await screen.findByTestId('buggy-form-forbidden')).toBeTruthy();
    expect(server.requests('GET /buggy-requests')).toHaveLength(0);
  });
});

describe('sending', () => {
  it('goes through the outbox once, with its Idempotency-Key, and closes the form', async () => {
    const { app, server } = await openScreen(<NewRequestScreen />);
    await fill('  The golf buggy has a flat tyre  ', ' Test Villa 4 ');
    await fireEvent.press(within(screen.getByTestId('buggy-priority')).getByRole('radio', { name: 'Urgent' }));
    await send();

    await waitFor(() => expect(server.applied('POST /buggy-requests')).toHaveLength(1));
    const [sent] = server.requests('POST /buggy-requests');
    expect(sent.body).toEqual({ reason: 'The golf buggy has a flat tyre', location: 'Test Villa 4', priority: 'urgent' });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(sent.bearer).toBe(app.token);
    expect(await screen.findByText('Saved. Sending your request.')).toBeTruthy();
    // With nothing under the form (a test has no history) it goes to the list.
    expect(app.router?.replace).toHaveBeenCalledWith('/m/buggy');
  });

  it('leaves an empty location out of the request', async () => {
    const { server } = await openScreen(<NewRequestScreen />);
    await fill('Move the pallets');
    await send();
    await waitFor(() => expect(server.applied('POST /buggy-requests')).toHaveLength(1));
    expect(server.requests('POST /buggy-requests')[0].body).toEqual({ reason: 'Move the pallets', priority: 'normal' });
  });

  it('never makes a second request when the answer is lost: the retry carries the same key and the server replays', async () => {
    const { server } = await openScreen(<NewRequestScreen />, { customize: (s) => s.dropResponse({ match: 'POST /buggy-requests' }) });
    await fill('Fix the gate latch');
    await send();

    await waitFor(() => expect(server.requests('POST /buggy-requests').length).toBeGreaterThanOrEqual(2), { timeout: 8000 });
    const tries = server.requests('POST /buggy-requests');
    expect(new Set(tries.map((request) => request.idempotencyKey)).size).toBe(1);
    expect(server.applied('POST /buggy-requests')).toHaveLength(1);
  });

  it('works with no connection: the request waits on the phone and goes when the phone is back', async () => {
    const { app, server } = await openScreen(<NewRequestScreen />);
    await app.setOnline(false);
    await fill('Collect the broken chairs');
    await send();
    expect(await screen.findByText('Saved. Sending your request.')).toBeTruthy();
    expect(server.requests('POST /buggy-requests')).toHaveLength(0);

    await app.setOnline(true);
    await waitFor(() => expect(server.applied('POST /buggy-requests')).toHaveLength(1));
  });
});

describe('a new request of this phone still on its way', () => {
  it('says so, and the form cannot be sent until it has arrived', async () => {
    const { app, server } = await openScreen(<NewRequestScreen />);
    await screen.findByLabelText('Reason');
    await app.setOnline(false);
    await app.outbox().enqueue(createEntry({ reason: 'Fix the gate latch', priority: 'normal' }));

    expect(await screen.findByTestId('buggy-form-sending-banner')).toBeTruthy();
    expect(screen.getByText('Your last request is still being sent.')).toBeTruthy();
    await fill('One more thing');
    await send();
    expect(await app.outbox().list({ module: 'buggy' })).toHaveLength(1);

    await app.setOnline(true);
    await waitFor(() => expect(server.applied('POST /buggy-requests')).toHaveLength(1));
    await waitFor(() => expect(screen.queryByTestId('buggy-form-sending-banner')).toBeNull());
  });
});

describe("the department's open request", () => {
  it('says so, links to it, and the form cannot be sent', async () => {
    const { app, server } = await openScreen(<NewRequestScreen />, { portal: { requests: [rawRequest({ id: 301, status: 'assigned' })] } });

    const banner = await screen.findByTestId('buggy-form-open-banner');
    expect(within(banner).getByText(ACTIVE_REQUEST_SENTENCE)).toBeTruthy();
    await fireEvent.press(within(banner).getByRole('button', { name: 'Open it' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/buggy/301');

    await fill('One more thing');
    await send();
    expect(server.requests('POST /buggy-requests')).toHaveLength(0);
  });
});

describe('a link that names a refused write of another kind', () => {
  it('opens an empty form with no refusal, and sending leaves the refused cancel alone', async () => {
    const { app, server } = await openScreen(<ReopenRefusedCancel />, {
      portal: { requests: [rawRequest({ id: 311, status: 'completed' })] },
      customize: (s) => s.post('/buggy-requests/:id/cancel', conflict('in_progress', 'This request is already being worked on.'), { idempotency: 'required' }),
    });
    await app.outbox().enqueue(cancelEntry(311));

    const reason = await screen.findByLabelText('Reason');
    expect(reason.props.value).toBe('');
    expect(screen.queryByTestId('buggy-refused-banner')).toBeNull();

    await fill('Fix the gate latch');
    await send();
    await waitFor(() => expect(server.applied('POST /buggy-requests')).toHaveLength(1));
    expect(await app.outbox().list({ module: 'buggy', states: ['dead'] })).toHaveLength(1);
  });
});

describe('what the server says', () => {
  it('says the banner sentence when the server answers 409 active_request_exists (a colleague asked first)', async () => {
    // The phone did not know: the colleague's request is not in this person's own list.
    const { app, server } = await openScreen(<NewRequestScreen />, {
      customize: (s) => s.post('/buggy-requests', conflict('active_request_exists', 'Your department already has an active buggy request. Please wait.'), { idempotency: 'required' }),
    });
    await fill('The cart needs a new battery', 'Test Store');
    await send();
    await waitFor(() => expect(server.requests('POST /buggy-requests')).toHaveLength(1));
    // It is a refusal for good: said once as a toast, and kept as an error row with the same sentence.
    expect(await screen.findByText(ACTIVE_REQUEST_SENTENCE)).toBeTruthy();
    // With nothing under the form (a test has no history) it goes to the list.
    expect(app.router?.replace).toHaveBeenCalledWith('/m/buggy');
  });

  it('keeps a refused request as an error row on the list, that reopens the form with what was typed', async () => {
    const { app, server } = await openScreen(<RequestsScreen />, {
      customize: (s) => s.post('/buggy-requests', conflict('active_request_exists', 'Your department already has an active buggy request.'), { idempotency: 'required' }),
    });
    await screen.findByText('No maintenance requests yet');
    const entryId = await app.outbox().enqueue({
      module: 'buggy',
      kind: 'create',
      method: 'POST',
      path: '/buggy-requests',
      body: { reason: 'The cart needs a new battery', location: 'Test Store', priority: 'low' },
    });
    await waitFor(() => expect(server.requests('POST /buggy-requests')).toHaveLength(1));

    const row = await screen.findByTestId(`buggy-pending-${entryId}`);
    expect(within(row).getByText('Not sent')).toBeTruthy();
    expect(screen.getByTestId(`buggy-pending-${entryId}-message`)).toHaveTextContent(ACTIVE_REQUEST_SENTENCE);
    expect(within(row).getByText('The cart needs a new battery')).toBeTruthy();

    await fireEvent.press(row);
    expect(app.router?.push).toHaveBeenCalledWith(`/m/buggy/new?retry=${encodeURIComponent(entryId)}`);
  });

  it('reopens a refused request with its values and the sentence, and sending it again replaces the refused one', async () => {
    let tries = 0;
    const { app, server } = await openScreen(<ReopenRefused />, {
      customize: (s) =>
        s.post(
          '/buggy-requests',
          (req) => {
            tries += 1;
            if (tries === 1) return conflict('active_request_exists', 'Your department already has an active buggy request.');
            return created({ ...rawRequest({ id: 401, reason: (req.body as { reason: string }).reason }) });
          },
          { idempotency: 'required' },
        ),
    });
    await app.outbox().enqueue({
      module: 'buggy',
      kind: 'create',
      method: 'POST',
      path: '/buggy-requests',
      body: { reason: 'The cart needs a new battery', location: 'Test Store', priority: 'urgent' },
    });

    expect(await screen.findByDisplayValue('The cart needs a new battery')).toBeTruthy();
    expect(screen.getByDisplayValue('Test Store')).toBeTruthy();
    expect(screen.getByTestId('buggy-priority')).toBeTruthy();
    expect(within(screen.getByTestId('buggy-priority')).getByRole('radio', { name: 'Urgent' }).props.accessibilityState).toMatchObject({ checked: true });
    expect(within(screen.getByTestId('buggy-refused-banner')).getByText(ACTIVE_REQUEST_SENTENCE)).toBeTruthy();

    await fill('The cart needs a new battery and a charger');
    await send();
    await waitFor(() => expect(server.requests('POST /buggy-requests').filter((request) => request.status === 201)).toHaveLength(1));
    // The refused entry is forgotten: nothing of it is left on the phone to be shown again.
    await waitFor(async () => expect(await app.outbox().list({ module: 'buggy', states: ['dead'] })).toHaveLength(0));
    expect(server.requests('POST /buggy-requests')[1].body).toMatchObject({ reason: 'The cart needs a new battery and a charger' });
  });

  it('says its own sentence on the "Sending" row when the server answers 429, and keeps trying by itself', async () => {
    const { app, server } = await openScreen(<RequestsScreen />, {
      customize: (s) => s.failNext(rateLimited(1), { match: 'POST /buggy-requests', times: 1 }),
    });
    await screen.findByText('No maintenance requests yet');
    const entryId = await app.outbox().enqueue({
      module: 'buggy',
      kind: 'create',
      method: 'POST',
      path: '/buggy-requests',
      body: { reason: 'Bring the ladder', priority: 'normal' },
    });

    const message = await screen.findByTestId(`buggy-pending-${entryId}-message`);
    expect(message).toHaveTextContent(RATE_LIMITED_SENTENCE);
    expect(RATE_LIMITED_SENTENCE).toBe('You are sending requests too quickly. Try again in a few minutes.');
    expect(within(screen.getByTestId(`buggy-pending-${entryId}`)).getByText('Sending')).toBeTruthy();
    expect(screen.getByText('It will go again by itself.')).toBeTruthy();
    // Said once as a toast as well: the person has left the form by now.
    expect(within(await screen.findByTestId('toast')).getByText(RATE_LIMITED_SENTENCE)).toBeTruthy();

    // The refused try did not use up the request: the retry with the same key makes it, once.
    await waitFor(() => expect(server.applied('POST /buggy-requests')).toHaveLength(1), { timeout: 8000 });
  });

  it('shows a 422 as a sentence the person can act on', async () => {
    await openScreen(<NewRequestScreen />, {
      customize: (s) => s.post('/buggy-requests', validationFailed({ reason: ['The reason may not be greater than 1000 characters.'] }), { idempotency: 'required' }),
    });
    await fill('Fix it');
    await send();
    // The write is a refusal for good: the sentence of the field is said once.
    expect(await screen.findByText('The reason may not be greater than 1000 characters.')).toBeTruthy();
  });
});
