import { act, screen, waitFor } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, forbidden, renderWithApp, validationFailed, type FakeServer } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import { findActivity } from '../cache';
import manifest from '../module';
import { requestCreate, requestDelete, requestMove, requestUpdate, resetOutboxState, sentenceOf } from '../outbox';
import { buildBody, emptyFormValues } from '../schemas';
import { ActivitiesScreen } from '../screens/ActivitiesScreen';
import { resetSlots } from '../slots';
import { pinToday, unpinToday } from '../testing/clock';
import { MANAGE_CAPS, installActivityRoutes, timed } from '../testing/fixtures';
import type { Activity } from '../types';

beforeEach(() => {
  pinToday();
  resetNetMonitor();
  resetOutboxState();
  resetSlots();
  resetToasts();
});
afterEach(() => {
  jest.restoreAllMocks();
  unpinToday();
});

async function open(server: FakeServer) {
  const app = await renderWithApp(<ActivitiesScreen />, { session: 'hod', caps: MANAGE_CAPS, server, manifests: [manifest] });
  return app;
}

const newBody = (title: string, date = '2026-11-22') => buildBody({ ...emptyFormValues(date), title, start_time: '18:00', end_time: '19:00' });

describe('a new activity', () => {
  it('shows at once as "Waiting to send" with no connection, cannot be opened, and is replaced by the real one when it is sent', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, []);
    const app = await open(server);
    await screen.findByText('Nothing is planned on this day.');
    await app.setOnline(false);

    await act(async () => {
      await requestCreate({ client: app.client, body: newBody('Test Quiz'), person: null });
    });
    expect(await screen.findByText('Test Quiz')).toBeTruthy();
    expect(screen.getByText('Waiting to send')).toBeTruthy();
    expect(screen.getByTestId('month-grid-dots-2026-11-22')).toBeTruthy();
    // A row that has not reached the server is plain content: there is nothing to open yet.
    expect(screen.queryByRole('button', { name: /^Test Quiz/ })).toBeNull();
    expect(server.requests('POST /activities')).toHaveLength(0);

    await app.setOnline(true);
    await waitFor(() => expect(server.applied('POST /activities')).toHaveLength(1));
    await waitFor(() => expect(screen.queryByText('Waiting to send')).toBeNull());
    // One row, with the server's id: the temporary one is gone.
    expect(screen.getAllByText('Test Quiz')).toHaveLength(1);
    expect(await screen.findByTestId('activity-row-501')).toBeTruthy();
  });

  it('gets a temporary id of its own after a restart, while an earlier create still waits in the kept cache', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, []);
    const app = await open(server);
    await screen.findByText('Nothing is planned on this day.');
    await app.setOnline(false);

    await act(async () => {
      await requestCreate({ client: app.client, body: newBody('Test Quiz'), person: null });
    });
    expect(await screen.findByText('Test Quiz')).toBeTruthy();
    // The app starts again: what the handlers held in memory is gone, the cache (kept on the phone) is not.
    resetOutboxState();
    await act(async () => {
      await requestCreate({ client: app.client, body: newBody('Test Movie'), person: null });
    });
    expect(await screen.findByText('Test Movie')).toBeTruthy();
    expect(screen.getByText('Test Quiz')).toBeTruthy();
    expect(screen.getAllByText('Waiting to send')).toHaveLength(2);
  });

  it('is taken off the calendar again, with the server\'s sentence in a toast, when the server refuses it', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, []);
    server.failNext(validationFailed({ title: ['That title is not allowed.'] }), { match: 'POST /activities' });
    const app = await open(server);
    await screen.findByText('Nothing is planned on this day.');

    await act(async () => {
      await requestCreate({ client: app.client, body: newBody('Test Quiz'), person: null });
    });
    expect(await screen.findByText('That title is not allowed.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Test Quiz')).toBeNull());
    expect(screen.queryByTestId('month-grid-dots-2026-11-22')).toBeNull();
    expect(screen.getByText('Nothing is planned on this day.')).toBeTruthy();
  });
});

describe('an edit', () => {
  const original = () => [timed(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga' })];

  it('shows the new title at once and keeps the server\'s answer when it is accepted', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, original());
    const app = await open(server);
    await screen.findByText('Test Yoga');
    const before = findActivity(app.client, 101) as Activity;

    await act(async () => {
      await requestUpdate({
        client: app.client,
        activity: before,
        body: buildBody({ title: 'Test Yoga Deluxe', date: '2026-11-22', is_all_day: false, start_time: '16:00', end_time: '17:00', location: 'Test Hall', description: '', track_attendance: false }),
      });
    });
    expect(await screen.findByText('Test Yoga Deluxe')).toBeTruthy();
    await waitFor(() => expect(server.applied('PATCH /activities/:id')).toHaveLength(1));
    expect(screen.getByText('Test Yoga Deluxe')).toBeTruthy();
  });

  it('puts the old title back, and says why, when the server refuses it', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, original());
    server.failNext(forbidden("You don't have access to this."), { match: 'PATCH /activities/:id' });
    const app = await open(server);
    await screen.findByText('Test Yoga');
    const before = findActivity(app.client, 101) as Activity;

    await act(async () => {
      await requestUpdate({
        client: app.client,
        activity: before,
        body: buildBody({ title: 'Test Yoga Deluxe', date: '2026-11-22', is_all_day: false, start_time: '16:00', end_time: '17:00', location: '', description: '', track_attendance: false }),
      });
    });
    expect(await screen.findByText("You don't have access to this.")).toBeTruthy();
    await waitFor(() => expect(screen.getByText('Test Yoga')).toBeTruthy());
    expect(screen.queryByText('Test Yoga Deluxe')).toBeNull();
    expect(findActivity(app.client, 101)).toMatchObject({ title: 'Test Yoga', location: 'Test Hall' });
  });
});

describe('a delete', () => {
  it('takes the row off at once and sends one delete', async () => {
    const server = createFakeServer();
    const state = installActivityRoutes(server, [timed(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga' })]);
    const app = await open(server);
    await screen.findByText('Test Yoga');
    const row = findActivity(app.client, 101) as Activity;

    await act(async () => {
      await requestDelete({ client: app.client, activity: row });
    });
    await waitFor(() => expect(screen.queryByText('Test Yoga')).toBeNull());
    expect(screen.queryByTestId('month-grid-dots-2026-11-22')).toBeNull();
    await waitFor(() => expect(server.applied('DELETE /activities/:id')).toHaveLength(1));
    expect(state.activities).toHaveLength(0);
  });

  it('brings the row back, and says why, when the server refuses it', async () => {
    const server = createFakeServer();
    const state = installActivityRoutes(server, [timed(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga' })]);
    server.failNext(forbidden("You don't have access to this."), { match: 'DELETE /activities/:id' });
    const app = await open(server);
    await screen.findByText('Test Yoga');
    const row = findActivity(app.client, 101) as Activity;

    await act(async () => {
      await requestDelete({ client: app.client, activity: row });
    });
    expect(await screen.findByText("You don't have access to this.")).toBeTruthy();
    await waitFor(() => expect(screen.getByText('Test Yoga')).toBeTruthy());
    expect(screen.getByTestId('month-grid-dots-2026-11-22')).toBeTruthy();
    expect(state.activities).toHaveLength(1);
  });

  it('keeps the row gone when the server cannot find it any more: that is what the person wanted', async () => {
    const server = createFakeServer();
    const state = installActivityRoutes(server, [timed(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga' })]);
    const app = await open(server);
    await screen.findByText('Test Yoga');
    const row = findActivity(app.client, 101) as Activity;
    // Somebody else deleted it first.
    state.activities.length = 0;

    await act(async () => {
      await requestDelete({ client: app.client, activity: row });
    });
    expect(await screen.findByText("We couldn't find that.")).toBeTruthy();
    expect(screen.queryByText('Test Yoga')).toBeNull();
  });
});

describe('a move', () => {
  it('is not sent twice when the phone sends it again after a lost answer', async () => {
    const server = createFakeServer();
    const state = installActivityRoutes(server, [timed(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga' })]);
    server.dropResponse({ match: 'POST /activities/:id/move' });
    const app = await open(server);
    await screen.findByText('Test Yoga');
    const row = findActivity(app.client, 101) as Activity;

    await act(async () => {
      await requestMove({
        client: app.client,
        activity: row,
        body: { start: '2026-11-25T16:00:00+05:00', end: '2026-11-25T17:00:00+05:00', all_day: false },
      });
    });
    // The first try is applied but its answer is lost; the retry carries the same key and gets the first answer back.
    await waitFor(() => expect(server.requests('POST /activities/:id/move').length).toBeGreaterThanOrEqual(2), { timeout: 8000 });
    expect(server.applied('POST /activities/:id/move')).toHaveLength(1);
    const keys = new Set(server.requests('POST /activities/:id/move').map((request) => request.idempotencyKey));
    expect(keys.size).toBe(1);
    expect(state.activities[0].start_at).toBe('2026-11-25T16:00:00+05:00');
  });
});

describe('the server\'s sentence', () => {
  it('is the first field message of a 422, else the message, else a plain fallback', () => {
    expect(sentenceOf({ message: 'Please check the form.', fields: { title: ['The title field is required.'] } })).toBe('The title field is required.');
    expect(sentenceOf({ message: "You don't have access to this." })).toBe("You don't have access to this.");
    expect(sentenceOf({ message: '  ' })).toBe("That didn't go through. Try again.");
    expect(sentenceOf({})).toBe("That didn't go through. Try again.");
    expect(sentenceOf({ fields: { title: [] } })).toBe("That didn't go through. Try again.");
  });
});
