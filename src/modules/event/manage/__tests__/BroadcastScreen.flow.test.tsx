/**
 * Telling staff about an event again (EVT-13) through the harness against a stand-in portal: the four ways and the sentence of
 * what will happen, a question that names the way before anything is sent, a direct call with an Idempotency-Key (never the
 * outbox), the counts afterwards, the button that is off while it runs, no Undo, a refusal with no connection ("Connect to send
 * this."), a second broadcast inside a minute ("This was sent a moment ago."), a retry after a lost answer that cannot tell
 * everybody twice, and who may open the screen.
 */
import { AccessibilityInfo } from 'react-native';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { forbidden } from '@/testing';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { resetOutboxState } from '../../outbox';
import { resetSlots } from '../../slots';
import { holdWrites, individual } from '../../testing/portal';
import { resetManageState } from '../outbox';
import { openBroadcast } from '../testing/open';
import { MANAGE_CAN, managed } from '../testing/portal';

// A loaded machine (many test runs at once) can be slow to settle an animation or a request: wait longer than the default second.
configure({ asyncUtilTimeout: 15000 });

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  resetOutboxState();
  resetManageState();
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  resetSlots();
  jest.restoreAllMocks();
});

const toastMessage = () => toastStore.get().current?.message;
const send = () => fireEvent.press(screen.getByTestId('event-broadcast-send'));
const confirmYes = async () => fireEvent.press(await screen.findByTestId('action-sheet-action-0'));
const sends = (server: { requests: (match: string) => unknown[] }) => server.requests('POST /events/:id/broadcast');

describe('the screen', () => {
  it('names the event, offers the four ways with "In the app" chosen, and says in one sentence what will happen', async () => {
    await openBroadcast(1, { events: [managed()] });
    expect(await screen.findByTestId('event-broadcast-name')).toHaveTextContent('Beach football');
    for (const label of ['In the app', 'WhatsApp', 'Email', 'WhatsApp and email']) expect(screen.getByRole('radio', { name: label })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'In the app', checked: true })).toBeTruthy();
    expect(screen.getByTestId('event-broadcast-sentence')).toHaveTextContent('Everyone gets a notification in CoraFlow.');
  });

  it('changes the sentence with the way', async () => {
    await openBroadcast(1, { events: [managed()] });
    await screen.findByTestId('event-broadcast-name');
    const sentence = () => screen.getByTestId('event-broadcast-sentence');
    await fireEvent.press(screen.getByRole('radio', { name: 'WhatsApp' }));
    expect(sentence()).toHaveTextContent('Every active staff member gets a WhatsApp message with a personal link.');
    await fireEvent.press(screen.getByRole('radio', { name: 'Email' }));
    expect(sentence()).toHaveTextContent('Every active staff member gets an email with a personal link.');
    await fireEvent.press(screen.getByRole('radio', { name: 'WhatsApp and email' }));
    expect(sentence()).toHaveTextContent('Every active staff member gets a WhatsApp message and an email, each with a personal link.');
  });
});

describe('sending', () => {
  it('asks first, naming the way and what will happen, and sends nothing when the answer is "Not now"', async () => {
    const { server } = await openBroadcast(1, { events: [managed()] });
    await screen.findByTestId('event-broadcast-name');
    await fireEvent.press(screen.getByRole('radio', { name: 'WhatsApp' }));
    await send();
    expect(await screen.findByText('Tell staff by WhatsApp?')).toBeTruthy();
    expect(screen.getByText("Every active staff member gets a WhatsApp message with a personal link. This can't be undone.")).toBeTruthy();
    await fireEvent.press(screen.getByTestId('action-sheet-cancel'));
    await waitFor(() => expect(screen.queryByText('Tell staff by WhatsApp?')).toBeNull());
    expect(sends(server)).toHaveLength(0);
  });

  it('sends the channel once, directly, with a key and not through the outbox, and shows what the server did', async () => {
    const { server, portal, app } = await openBroadcast(1, { events: [managed()] });
    portal.broadcastResult = { queued: 7, invites_created: 5, whatsapp_sent: 3, emails_queued: 4 };
    await screen.findByTestId('event-broadcast-name');
    await fireEvent.press(screen.getByRole('radio', { name: 'WhatsApp and email' }));
    await send();
    await confirmYes();

    const result = await screen.findByTestId('event-broadcast-result');
    expect(within(result).getByText('3 WhatsApp messages sent.')).toBeTruthy();
    expect(within(result).getByText('4 emails queued.')).toBeTruthy();
    expect(within(result).getByText('5 personal links made.')).toBeTruthy();
    expect(sends(server)).toHaveLength(1);
    const [sent] = server.requests('POST /events/:id/broadcast');
    expect(sent.body).toEqual({ channel: 'both' });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(portal.broadcasts).toEqual([{ id: 1, channel: 'both' }]);
    // Never queued for later: the outbox never held it.
    expect(await app.outbox().list()).toHaveLength(0);
  });

  it('says the app channel in one line, and has no Undo and no toast', async () => {
    await openBroadcast(1, { events: [managed()] });
    await screen.findByTestId('event-broadcast-name');
    await send();
    await confirmYes();
    expect(await screen.findByText('The notification is on its way to everyone.')).toBeTruthy();
    expect(toastStore.get().current).toBeFalsy();
    expect(screen.queryByRole('button', { name: /Undo/i })).toBeNull();
  });

  it('goes back with Done', async () => {
    const { app } = await openBroadcast(1, { events: [managed()] });
    await screen.findByTestId('event-broadcast-name');
    await send();
    await confirmYes();
    await fireEvent.press(await screen.findByTestId('event-broadcast-done'));
    expect(app.router?.replace).toHaveBeenCalledWith('/m/event/1');
    // The send button is gone once it was sent: a second tap cannot tell everybody twice.
    expect(screen.queryByTestId('event-broadcast-send')).toBeNull();
  });

  it('turns the button off while it runs, and a second tap sends nothing more', async () => {
    const { server, portal, app } = await openBroadcast(1, { events: [managed()] });
    await screen.findByTestId('event-broadcast-name');
    const release = holdWrites(portal);
    await send();
    await confirmYes();
    await waitFor(() => expect(screen.getByTestId('event-broadcast-send').props.accessibilityState).toMatchObject({ disabled: true, busy: true }));
    // The question that was just answered is still leaving; a second tap must not open another one.
    await waitFor(() => expect(screen.queryByTestId('action-sheet')).toBeNull());
    await send();
    await app.flush();
    expect(screen.queryByTestId('action-sheet')).toBeNull();
    release();
    await screen.findByTestId('event-broadcast-result');
    expect(sends(server)).toHaveLength(1);
  });
});

describe('without a connection', () => {
  it('refuses with "Connect to send this.", asks nothing and sends nothing, and keeps nothing for later', async () => {
    const { server, app } = await openBroadcast(1, { events: [managed()] });
    await screen.findByTestId('event-broadcast-name');
    await app.setOnline(false);
    await send();
    expect(await screen.findByTestId('event-broadcast-refusal')).toHaveTextContent('Connect to send this.');
    expect(toastMessage()).toBe('Connect to send this.');
    expect(screen.queryByText(/Tell staff by/)).toBeNull();
    expect(sends(server)).toHaveLength(0);
    expect(await app.outbox().list()).toHaveLength(0);

    // Nothing fires by surprise when the connection comes back.
    await app.setOnline(true);
    await app.flush();
    expect(sends(server)).toHaveLength(0);
    expect(await app.outbox().list()).toHaveLength(0);
  });

  it('shows the offline banner', async () => {
    const { app } = await openBroadcast(1, { events: [managed()] });
    await screen.findByTestId('event-broadcast-name');
    await app.setOnline(false);
    expect(await screen.findByTestId('event-broadcast-offline-banner')).toBeTruthy();
  });

  it('clears the refusal when the way is changed', async () => {
    const { app } = await openBroadcast(1, { events: [managed()] });
    await screen.findByTestId('event-broadcast-name');
    await app.setOnline(false);
    await send();
    await screen.findByTestId('event-broadcast-refusal');
    await fireEvent.press(screen.getByRole('radio', { name: 'Email' }));
    expect(screen.queryByTestId('event-broadcast-refusal')).toBeNull();
  });
});

describe('a second broadcast', () => {
  it('is refused by the server inside a minute, and the screen says "This was sent a moment ago."', async () => {
    const { server, portal } = await openBroadcast(1, { events: [managed()] });
    portal.locked.add(1);
    await screen.findByTestId('event-broadcast-name');
    await send();
    await confirmYes();
    expect(await screen.findByTestId('event-broadcast-refusal')).toHaveTextContent('This was sent a moment ago.');
    expect(screen.queryByTestId('event-broadcast-result')).toBeNull();
    expect(sends(server)).toHaveLength(1);
    // The button is back, for another try.
    expect(screen.getByTestId('event-broadcast-send').props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('sends a new request with a new key once the minute is over: the refused key is not used again', async () => {
    const { server, portal } = await openBroadcast(1, { events: [managed()] });
    portal.locked.add(1);
    await screen.findByTestId('event-broadcast-name');
    await send();
    await confirmYes();
    expect(await screen.findByTestId('event-broadcast-refusal')).toHaveTextContent('This was sent a moment ago.');

    // The lock has gone: the same key would only replay the stored 409.
    portal.locked.clear();
    await send();
    await confirmYes();
    await screen.findByTestId('event-broadcast-result');
    const requests = sends(server) as { idempotencyKey: string | null; replayed: boolean }[];
    expect(requests).toHaveLength(2);
    expect(requests[1].idempotencyKey).toBeTruthy();
    expect(requests[1].idempotencyKey).not.toBe(requests[0].idempotencyKey);
    expect(requests[1].replayed).toBe(false);
    expect(portal.broadcasts).toEqual([{ id: 1, channel: 'app' }]);
  });

  it('shows the server\'s own sentence for any other refusal', async () => {
    const { server } = await openBroadcast(1, { events: [managed()] });
    server.post('/events/:id/broadcast', forbidden('Only the person who made it can tell staff.'), { idempotency: 'required' });
    await screen.findByTestId('event-broadcast-name');
    await send();
    await confirmYes();
    await waitFor(() => expect(toastMessage()).toBe('Only the person who made it can tell staff.'));
    expect(screen.queryByTestId('event-broadcast-result')).toBeNull();
    expect(screen.queryByTestId('event-broadcast-refusal')).toBeNull();
  });
});

describe('a try that gets no answer', () => {
  it('is repeated with the same key, so the server answers with the first result and tells nobody twice', async () => {
    const { server, portal } = await openBroadcast(1, { events: [managed()] });
    await screen.findByTestId('event-broadcast-name');
    server.dropResponse({ match: 'POST /events/:id/broadcast' });
    await send();
    await confirmYes();
    await waitFor(() => expect(toastMessage()).toBeTruthy());
    expect(screen.queryByTestId('event-broadcast-result')).toBeNull();

    await send();
    await confirmYes();
    await screen.findByTestId('event-broadcast-result');
    const requests = sends(server) as { idempotencyKey: string | null; replayed?: boolean }[];
    expect(requests).toHaveLength(2);
    expect(requests[1].idempotencyKey).toBe(requests[0].idempotencyKey);
    expect(portal.broadcasts).toHaveLength(1);
  });

  it('uses another key for another way of telling', async () => {
    const { server } = await openBroadcast(1, { events: [managed()] });
    await screen.findByTestId('event-broadcast-name');
    server.dropResponse({ match: 'POST /events/:id/broadcast' });
    await send();
    await confirmYes();
    await waitFor(() => expect(toastMessage()).toBeTruthy());

    await fireEvent.press(screen.getByRole('radio', { name: 'Email' }));
    await send();
    await confirmYes();
    await waitFor(() => expect(sends(server)).toHaveLength(2));
    const requests = sends(server) as { idempotencyKey: string | null }[];
    expect(requests[1].idempotencyKey).not.toBe(requests[0].idempotencyKey);
  });
});

describe('who may open it', () => {
  it('is refused to a person without event.create', async () => {
    await openBroadcast(1, { events: [managed()], session: 'employee', caps: ['event.access', 'event.menu'] });
    expect(await screen.findByTestId('event-broadcast-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('event-broadcast-send')).toBeNull();
  });

  it('is refused when the event says the person may not broadcast it', async () => {
    await openBroadcast(1, { events: [managed({ can: { ...MANAGE_CAN, broadcast: false } })] });
    expect(await screen.findByTestId('event-broadcast-forbidden')).toBeTruthy();
  });

  it('is refused for a head of department who did not make the event', async () => {
    await openBroadcast(1, { session: 'hod', events: [individual({ id: 1, can: { join: true, leave: false, manage: false, broadcast: false, delete: false } })] });
    expect(await screen.findByTestId('event-broadcast-forbidden')).toBeTruthy();
  });

  it('says the event cannot be found for a route that is not an event, and for one the server does not know', async () => {
    await openBroadcast(null, { events: [managed()] });
    expect(await screen.findByTestId('event-broadcast-missing')).toBeTruthy();
  });

  it('says the event cannot be found when the server does not know it', async () => {
    await openBroadcast(99, { events: [managed()] });
    expect(await screen.findByTestId('event-broadcast-missing')).toBeTruthy();
  });
});
