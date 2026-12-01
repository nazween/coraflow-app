import { act, screen, waitFor } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, forbidden, renderWithApp, validationFailed, type FakeServer } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import { findEntry } from '../cache';
import manifest from '../module';
import { requestCreate, requestDelete, requestUpdate, resetOutboxState, sentenceOf } from '../outbox';
import { buildBody, changedFields, emptyFormValues, entryToFormValues } from '../schemas';
import { CalendarScreen } from '../screens/CalendarScreen';
import { pinToday, unpinToday } from '../testing/clock';
import { MANAGE_CAPS, entry, installCalendarRoutes } from '../testing/fixtures';
import type { CalendarEntry } from '../types';

beforeEach(() => {
  pinToday();
  resetNetMonitor();
  resetOutboxState();
  resetToasts();
});
afterEach(() => {
  jest.restoreAllMocks();
  unpinToday();
});

async function open(server: FakeServer) {
  return renderWithApp(<CalendarScreen />, { session: 'hrHod', caps: MANAGE_CAPS, server, manifests: [manifest] });
}

const newBody = (title: string, date = '2026-11-22') =>
  buildBody({ ...emptyFormValues(date), title, description: 'Test description.', location: 'Test Hall', color: '#d1403f' });

describe('a new entry', () => {
  it('shows at once as "Waiting to send" with no connection, and is replaced by the real one when it is sent', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, []);
    const app = await open(server);
    await screen.findByText('Nothing is planned on this day.');
    await app.setOnline(false);

    await act(async () => {
      await requestCreate({ client: app.client, body: newBody('Test Quiz'), creatorName: 'Test Manager' });
    });
    expect(await screen.findByText('Test Quiz')).toBeTruthy();
    expect(screen.getByText('Waiting to send')).toBeTruthy();
    // The dot is there, in the entry's colour, before the server has heard of it.
    expect(screen.getByTestId('month-grid-dots-2026-11-22')).toBeTruthy();
    expect(server.requests('POST /calendar')).toHaveLength(0);

    await app.setOnline(true);
    await waitFor(() => expect(server.applied('POST /calendar')).toHaveLength(1));
    await waitFor(() => expect(screen.queryByText('Waiting to send')).toBeNull());
    // One row, with the server's id: the temporary one is gone.
    expect(screen.getAllByText('Test Quiz')).toHaveLength(1);
    expect(await screen.findByTestId('calendar-row-501')).toBeTruthy();
  });

  it('keeps two waiting rows when the app restarted between two adds made offline', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, []);
    const app = await open(server);
    await screen.findByText('Nothing is planned on this day.');
    await app.setOnline(false);

    await act(async () => {
      await requestCreate({ client: app.client, body: newBody('Test Quiz'), creatorName: 'Test Manager' });
    });
    // A restart starts the id counter again, but the cached months (with the waiting row) stay on the phone.
    resetOutboxState();
    await act(async () => {
      await requestCreate({ client: app.client, body: newBody('Test Bingo'), creatorName: 'Test Manager' });
    });
    expect(await screen.findByText('Test Quiz')).toBeTruthy();
    expect(screen.getByText('Test Bingo')).toBeTruthy();
    expect(screen.getAllByText('Waiting to send')).toHaveLength(2);
    expect(screen.getByTestId('calendar-row--1')).toBeTruthy();
    expect(screen.getByTestId('calendar-row--2')).toBeTruthy();
  });

  it("is taken off the calendar again, with the server's sentence in a toast, when the server refuses it with a 403", async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, []);
    server.failNext(forbidden("You don't have access to this."), { match: 'POST /calendar' });
    const app = await open(server);
    await screen.findByText('Nothing is planned on this day.');

    await act(async () => {
      await requestCreate({ client: app.client, body: newBody('Test Quiz'), creatorName: 'Test Manager' });
    });
    expect(await screen.findByText("You don't have access to this.")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Test Quiz')).toBeNull());
    expect(screen.queryByTestId('month-grid-dots-2026-11-22')).toBeNull();
    expect(screen.getByText('Nothing is planned on this day.')).toBeTruthy();
    // Only one try was made: a refusal is final and is not sent again.
    expect(server.requests('POST /calendar')).toHaveLength(1);
  });

  it("is taken off the calendar again with the first field's sentence when the server answers 422", async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, []);
    server.failNext(validationFailed({ title: ['That title is not allowed.'] }), { match: 'POST /calendar' });
    const app = await open(server);
    await screen.findByText('Nothing is planned on this day.');

    await act(async () => {
      await requestCreate({ client: app.client, body: newBody('Test Quiz') });
    });
    expect(await screen.findByText('That title is not allowed.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Test Quiz')).toBeNull());
  });

  it('is not added twice when the phone sends it again after a lost answer', async () => {
    const server = createFakeServer();
    const state = installCalendarRoutes(server, []);
    server.dropResponse({ match: 'POST /calendar' });
    const app = await open(server);
    await screen.findByText('Nothing is planned on this day.');

    await act(async () => {
      await requestCreate({ client: app.client, body: newBody('Test Quiz') });
    });
    // The first try is applied but its answer is lost; the retry carries the same key and gets the first answer back.
    await waitFor(() => expect(server.requests('POST /calendar').length).toBeGreaterThanOrEqual(2), { timeout: 8000 });
    expect(server.applied('POST /calendar')).toHaveLength(1);
    expect(new Set(server.requests('POST /calendar').map((request) => request.idempotencyKey)).size).toBe(1);
    expect(state.entries).toHaveLength(1);
    await waitFor(() => expect(screen.getAllByText('Test Quiz')).toHaveLength(1));
  });
});

describe('an edit', () => {
  const original = () => [entry(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga Night' })];

  it("shows the new title at once and keeps the server's answer when it is accepted", async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, original());
    const app = await open(server);
    await screen.findByText('Test Yoga Night');
    const before = findEntry(app.client, 101) as CalendarEntry;

    await act(async () => {
      await requestUpdate({ client: app.client, entry: before, body: changedFields(before, { ...entryToFormValues(before), title: 'Test Yoga Deluxe' }) });
    });
    expect(await screen.findByText('Test Yoga Deluxe')).toBeTruthy();
    await waitFor(() => expect(server.applied('PATCH /calendar/:id')).toHaveLength(1));
    expect(server.requests('PATCH /calendar/:id')[0].body).toEqual({ title: 'Test Yoga Deluxe' });
    expect(screen.getByText('Test Yoga Deluxe')).toBeTruthy();
  });

  it('moves the dot to the new day at once, and back when the server refuses', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, original());
    server.failNext(forbidden("You don't have access to this."), { match: 'PATCH /calendar/:id' });
    const app = await open(server);
    await screen.findByTestId('month-grid-dots-2026-11-22');
    const before = findEntry(app.client, 101) as CalendarEntry;

    await act(async () => {
      await requestUpdate({
        client: app.client,
        entry: before,
        body: { starts_at: '2026-11-25T16:00:00+05:00', ends_at: '2026-11-25T17:00:00+05:00' },
      });
    });
    expect(await screen.findByText("You don't have access to this.")).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('month-grid-dots-2026-11-22')).toBeTruthy());
    expect(screen.queryByTestId('month-grid-dots-2026-11-25')).toBeNull();
    expect(findEntry(app.client, 101)).toMatchObject({ title: 'Test Yoga Night', starts_at: '2026-11-22T16:00:00+05:00' });
  });

  it('puts the old title back, and says why, when the server refuses it', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, original());
    server.failNext(forbidden("You don't have access to this."), { match: 'PATCH /calendar/:id' });
    const app = await open(server);
    await screen.findByText('Test Yoga Night');
    const before = findEntry(app.client, 101) as CalendarEntry;

    await act(async () => {
      await requestUpdate({ client: app.client, entry: before, body: { title: 'Test Yoga Deluxe' } });
    });
    expect(await screen.findByText("You don't have access to this.")).toBeTruthy();
    await waitFor(() => expect(screen.getByText('Test Yoga Night')).toBeTruthy());
    expect(screen.queryByText('Test Yoga Deluxe')).toBeNull();
  });
});

describe('a delete', () => {
  it('takes the row off at once and sends one delete', async () => {
    const server = createFakeServer();
    const state = installCalendarRoutes(server, [entry(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga Night' })]);
    const app = await open(server);
    await screen.findByText('Test Yoga Night');
    const row = findEntry(app.client, 101) as CalendarEntry;

    await act(async () => {
      await requestDelete({ client: app.client, entry: row });
    });
    await waitFor(() => expect(screen.queryByText('Test Yoga Night')).toBeNull());
    expect(screen.queryByTestId('month-grid-dots-2026-11-22')).toBeNull();
    await waitFor(() => expect(server.applied('DELETE /calendar/:id')).toHaveLength(1));
    expect(state.entries).toHaveLength(0);
  });

  it('keeps the row gone when the server cannot find it any more: that is what the person wanted', async () => {
    const server = createFakeServer();
    const state = installCalendarRoutes(server, [entry(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga Night' })]);
    const app = await open(server);
    await screen.findByText('Test Yoga Night');
    const row = findEntry(app.client, 101) as CalendarEntry;
    // Somebody else deleted it first.
    state.entries.length = 0;

    await act(async () => {
      await requestDelete({ client: app.client, entry: row });
    });
    expect(await screen.findByText("We couldn't find that.")).toBeTruthy();
    expect(screen.queryByText('Test Yoga Night')).toBeNull();
  });
});

describe("the server's sentence", () => {
  it('is the first field message of a 422, else the message, else a plain fallback', () => {
    expect(sentenceOf({ message: 'Please check the form.', fields: { title: ['The title field is required.'] } })).toBe('The title field is required.');
    expect(sentenceOf({ message: "You don't have access to this." })).toBe("You don't have access to this.");
    expect(sentenceOf({ message: '  ' })).toBe("That didn't go through. Try again.");
    expect(sentenceOf({})).toBe("That didn't go through. Try again.");
    expect(sentenceOf({ fields: { title: [] } })).toBe("That didn't go through. Try again.");
  });
});
