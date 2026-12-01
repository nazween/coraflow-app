/**
 * The manage list (EVT-09) through the harness against a stand-in portal: every event for a person with event.create (past ones
 * too), "New event", a card that opens the event, the empty, error and no-access states, and a new event that waits in the outbox
 * (a row with "Waiting to send" that becomes the real event, or goes away with the server's sentence).
 */
import { AccessibilityInfo } from 'react-native';
import { configure, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, ok } from '@/testing';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { resetOutboxState } from '../../outbox';
import { resetSlots } from '../../slots';
import { PAST_END, PAST_START, individual, person } from '../../testing/portal';
import { requestCreate, resetManageState } from '../outbox';
import { openManage } from '../testing/open';
import { managed } from '../testing/portal';
import type { CreateEventBody } from '../types';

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
const BODY: CreateEventBody = { name: 'Quiz night', starts_at: '2099-04-01T19:00:00+05:00', max_participants: 30, visibility: 'Private', mode: 'individual', notify: false };
const ME = person(0, { id: 9004, staff_id: 'TEST0004' });

describe('the list', () => {
  it('shows every event, the past ones too, as cards', async () => {
    await openManage({
      events: [managed({ id: 1, name: 'Beach football' }), managed({ id: 2, name: 'Old tournament', starts_at: PAST_START, ends_at: PAST_END })],
    });
    expect(await screen.findByTestId('event-card-1')).toBeTruthy();
    expect(screen.getByTestId('event-card-2')).toBeTruthy();
    expect(screen.getByTestId('event-card-2-pills-ended')).toBeTruthy();
  });

  it('asks for the manage scope of the events', async () => {
    const { server } = await openManage({ events: [managed({ id: 1 })] });
    await screen.findByTestId('event-card-1');
    expect(server.requests('GET /events')[0].query).toMatchObject({ scope: 'manage' });
  });

  it('opens an event from its card', async () => {
    const { app } = await openManage({ events: [managed({ id: 1 })] });
    await fireEvent.press(await screen.findByTestId('event-card-1'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/event/1');
  });

  it('has "New event" in the list and in the navigation bar, and both open the form', async () => {
    const { app } = await openManage({ events: [managed({ id: 1 })] });
    await fireEvent.press(await screen.findByTestId('event-manage-new'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/event/new');
    await fireEvent.press(screen.getByTestId('event-manage-new-button'));
    expect((app.router?.push as jest.Mock).mock.calls.filter(([href]) => href === '/m/event/new')).toHaveLength(2);
  });

  it('says there are no events yet, and still offers "New event"', async () => {
    await openManage({ events: [] });
    expect(await screen.findByText('No events yet')).toBeTruthy();
    expect(screen.getByTestId('event-manage-new')).toBeTruthy();
  });

  it('says it could not load the events, and tries again', async () => {
    const server = createFakeServer();
    let fail = true;
    server.get('/events', () => (fail ? apiError('server_error', 'Nope.', 500) : ok([])));
    await openManage({ server, routes: false });
    expect(await screen.findByText("Couldn't load the events")).toBeTruthy();
    fail = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No events yet')).toBeTruthy();
  });

  it('is refused to a person without event.create, and asks the server for nothing', async () => {
    const { server } = await openManage({ session: 'employee', caps: ['event.access', 'event.menu'], events: [managed({ id: 1 })] });
    expect(await screen.findByTestId('event-manage-forbidden')).toBeTruthy();
    expect(server.requests('GET /events')).toHaveLength(0);
  });

  it('shows the offline banner with the writes still waiting', async () => {
    const { app } = await openManage({ events: [managed({ id: 1 })] });
    await screen.findByTestId('event-card-1');
    await app.setOnline(false);
    expect(await screen.findByTestId('event-manage-offline')).toBeTruthy();
    expect(screen.getByTestId('event-card-1')).toBeTruthy();
  });
});

describe('a new event that is waiting to be sent', () => {
  it('shows at the top with "Waiting to send" while the phone is offline, and becomes the real event when it is sent', async () => {
    const { app, server, portal } = await openManage({ events: [managed({ id: 1 })] });
    await screen.findByTestId('event-card-1');
    await app.setOnline(false);
    await requestCreate({ client: app.client, body: BODY, person: ME });

    const waiting = await screen.findByTestId('event-card--1');
    expect(waiting.props.accessibilityLabel).toContain('waiting to send');
    expect(screen.getByTestId('event-card--1-pending')).toBeTruthy();
    expect(screen.getByTestId('event-card--1-name')).toHaveTextContent('Quiz night');
    expect(server.requests('POST /events')).toHaveLength(0);

    await app.setOnline(true);
    await waitFor(() => expect(server.applied('POST /events')).toHaveLength(1));
    expect(server.requests('POST /events')[0].body).toEqual(BODY);
    await waitFor(() => expect(screen.queryByTestId('event-card--1')).toBeNull());
    const made = portal.events[0].event;
    expect(made.name).toBe('Quiz night');
    expect(await screen.findByTestId(`event-card-${made.id}`)).toBeTruthy();
    expect(screen.getByTestId(`event-card-${made.id}-name`)).toHaveTextContent('Quiz night');
  });

  it('does not open anything when it is pressed: it has no event yet', async () => {
    const { app } = await openManage({ events: [] });
    await screen.findByText('No events yet');
    await app.setOnline(false);
    await requestCreate({ client: app.client, body: BODY, person: ME });
    await screen.findByTestId('event-card--1');
    expect(app.router?.push).not.toHaveBeenCalled();
  });

  it('goes away, with the server\'s sentence, when the server refuses it', async () => {
    const { app, server, portal } = await openManage({ events: [managed({ id: 1 })] });
    await screen.findByTestId('event-card-1');
    await app.setOnline(false);
    await requestCreate({ client: app.client, body: { ...BODY, name: '' }, person: ME });
    await screen.findByTestId('event-card--1');

    await app.setOnline(true);
    await waitFor(() => expect(toastMessage()).toBe('The name field is required.'));
    await waitFor(() => expect(screen.queryByTestId('event-card--1')).toBeNull());
    expect(portal.events).toHaveLength(1);
    expect(server.requests('POST /events')).toHaveLength(1);
    // A refused write is not kept to be tried again.
    expect(await app.outbox().list({ module: 'event' })).toHaveLength(0);
  });

  it('sends the event once, however many times the phone retries', async () => {
    const { app, server, portal } = await openManage({ events: [] });
    await screen.findByText('No events yet');
    server.dropResponse({ match: 'POST /events' });
    await requestCreate({ client: app.client, body: BODY, person: ME });
    await waitFor(() => expect(server.requests('POST /events').length).toBeGreaterThanOrEqual(1));
    await waitFor(() => expect(server.requests('POST /events')).toHaveLength(2), { timeout: 8000 });
    const [first, second] = server.requests('POST /events');
    expect(second.idempotencyKey).toBe(first.idempotencyKey);
    expect(portal.events).toHaveLength(1);
  });
});

describe('the events of other managers', () => {
  it('are in the list too', async () => {
    await openManage({ events: [individual({ id: 5, name: 'Someone else\'s event', can: { join: true, leave: false, manage: false, broadcast: false, delete: false } })] });
    expect(await screen.findByTestId('event-card-5')).toBeTruthy();
  });
});
