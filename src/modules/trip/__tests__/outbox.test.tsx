/**
 * The outbox side of joining and leaving: the handlers when no screen is mounted, the entry of each write, and the entry that
 * waits on a phone without a connection, shown on a card as "Waiting to send".
 */
import { QueryClient } from '@tanstack/react-query';
import { configure, screen, waitFor } from '@testing-library/react-native';

import type { OutboxEntry } from '@/lib/outbox';
import { resetNetMonitor } from '@/lib/net';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { joinEntry, joinPath, leaveEntry } from '../api';
import { participantsKey, tripDetailKey, tripListKey } from '../keys';
import { parseTripDetail } from '../schemas';
import { NOT_SAVED_MESSAGE, REFUSED_FALLBACK, bindTripClient, joinHandler, leaveHandler, requestMembership, resetOutboxState, tripIdOf } from '../outbox';
import { openUpcoming } from '../testing/open';
import { detail } from '../testing/portal';

// A busy machine (several agents at once) answers slowly: wait longer than the default second before giving up.
configure({ asyncUtilTimeout: 4000 });

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  resetOutboxState();
});

const entry = (path: string, kind = 'join'): OutboxEntry =>
  ({ id: 'entry-1', userId: 'u', module: 'trip', kind, method: 'POST', path, body: null, files: [], dependsOn: null, notBefore: null, createdAt: 0, attempts: 1, nextAt: null, state: 'dead', lastError: null }) as OutboxEntry;

describe('the entries', () => {
  it('is a POST for a join and a DELETE for a leave, to the same path', () => {
    expect(joinEntry(12)).toEqual({ module: 'trip', kind: 'join', method: 'POST', path: '/trips/12/join' });
    expect(leaveEntry('12')).toEqual({ module: 'trip', kind: 'leave', method: 'DELETE', path: '/trips/12/join' });
    expect(joinPath(3)).toBe('/trips/3/join');
  });

  it('finds the trip of an entry from its path', () => {
    expect(tripIdOf({ path: '/trips/12/join' })).toBe(12);
    expect(tripIdOf({ path: '/trips/12' })).toBeNull();
    expect(tripIdOf({ path: '/trips/x/join' })).toBeNull();
    expect(tripIdOf({ path: '/exit-passes/12/join' })).toBeNull();
  });
});

describe('the handlers with no screen mounted', () => {
  it('say why a join was refused, in the words of the app, and do not throw without a client', () => {
    joinHandler.onRejected?.(entry('/trips/1/join'), { status: 409, code: 'conflict', reason: 'full', message: 'There are no places left.' });
    expect(toastStore.get().current?.message).toBe('This trip is full.');
  });

  it('use the server\'s sentence for a reason the app has no words for', () => {
    joinHandler.onRejected?.(entry('/trips/1/join'), { status: 409, code: 'conflict', reason: 'paused', message: 'Joining is paused.' });
    expect(toastStore.get().current?.message).toBe('Joining is paused.');
  });

  it('use a plain sentence when the server sent none', () => {
    joinHandler.onRejected?.(entry('/trips/1/join'), { status: 500 });
    expect(toastStore.get().current?.message).toBe(REFUSED_FALLBACK);
  });

  it('say "not on this trip" for a leave the server found nothing to do for, as information', () => {
    leaveHandler.onRejected?.(entry('/trips/1/join', 'leave'), { status: 409, code: 'conflict', reason: 'not_joined', message: 'You are not on this trip.' });
    expect(toastStore.get().current).toMatchObject({ message: "You aren't on this trip.", tone: 'info' });
  });

  it('say nothing more for a queued leave that follows a join of the same trip that was just refused', () => {
    joinHandler.onRejected?.(entry('/trips/1/join'), { status: 409, code: 'conflict', reason: 'full' });
    const first = toastStore.get().current;
    expect(first?.message).toBe('This trip is full.');
    leaveHandler.onRejected?.(entry('/trips/1/join', 'leave'), { status: 409, code: 'conflict', reason: 'not_joined' });
    expect(toastStore.get().current?.id).toBe(first?.id);
    expect(toastStore.get().current?.message).toBe('This trip is full.');
  });

  it('still say "not on this trip" when the refused join was for another trip, and only once', () => {
    joinHandler.onRejected?.(entry('/trips/2/join'), { status: 409, code: 'conflict', reason: 'full' });
    leaveHandler.onRejected?.(entry('/trips/1/join', 'leave'), { status: 409, code: 'conflict', reason: 'not_joined' });
    expect(toastStore.get().current?.message).toBe("You aren't on this trip.");
    resetToasts();
    // The refused join of trip 1 was used up by its leave: a later leave of trip 1 is told again.
    joinHandler.onRejected?.(entry('/trips/1/join'), { status: 409, code: 'conflict', reason: 'full' });
    leaveHandler.onRejected?.(entry('/trips/1/join', 'leave'), { status: 409, code: 'conflict', reason: 'not_joined' });
    resetToasts();
    leaveHandler.onRejected?.(entry('/trips/1/join', 'leave'), { status: 409, code: 'conflict', reason: 'not_joined' });
    expect(toastStore.get().current?.message).toBe("You aren't on this trip.");
  });

  it('show a refusal as an error', () => {
    joinHandler.onRejected?.(entry('/trips/1/join'), { status: 409, code: 'conflict', reason: 'closed' });
    expect(toastStore.get().current).toMatchObject({ message: 'This trip is closed.', tone: 'danger' });
  });

  it('make the trip, its people, the lists, Home and the Feed stale when it was accepted, with the client of the last screen', async () => {
    const client = new QueryClient();
    const keys = [tripDetailKey(1), participantsKey(1), tripListKey('upcoming'), ['home', 'summary'], ['feed', 'list']] as const;
    for (const key of keys) client.setQueryData(key, { data: null, meta: {} });
    bindTripClient(client);

    joinHandler.onDone?.(entry('/trips/1/join'), detail({ id: 1 }));

    // Nothing is mounted, so nothing is fetched: the answers are only marked, and read again when a screen needs them.
    await waitFor(() => expect(client.getQueryState(tripDetailKey(1))?.isInvalidated).toBe(true));
    for (const key of keys) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  });

  it('write the trip the server answered into the cache', () => {
    const client = new QueryClient();
    client.setQueryData(tripDetailKey(1), { data: parseTripDetail(detail({ id: 1 })), meta: {} });
    bindTripClient(client);

    joinHandler.onDone?.(entry('/trips/1/join'), { ...detail({ id: 1 }), participants_count: 7, seats_left: 3 });

    expect(client.getQueryData<{ data: { participants_count: number } }>(tripDetailKey(1))?.data.participants_count).toBe(7);
  });

  it('put the numbers back, and say so, when a write could not be saved on the phone', async () => {
    const client = new QueryClient();
    const row = parseTripDetail(detail({ id: 1 }))!;
    client.setQueryData(tripDetailKey(1), { data: row, meta: {} });

    const refusedJoin = await requestMembership({ client, trip: row, joined: true, person: null });
    expect(refusedJoin).toBeNull();
    expect(NOT_SAVED_MESSAGE).toBe("We couldn't save that on this phone. Try again.");
    // No outbox is set up in this test: nothing could be saved, so the trip is as it was and a toast says so.
    expect(client.getQueryData<{ data: { joined: boolean; participants_count: number } }>(tripDetailKey(1))?.data).toMatchObject({
      joined: false,
      participants_count: 2,
    });
    expect(toastStore.get().current?.message).toBe(NOT_SAVED_MESSAGE);
  });
});

describe('a join that waits in the outbox', () => {
  it('shows on the card of the list as "Waiting to send", and goes when it has been sent', async () => {
    const { app, server } = await openUpcoming({ trips: [detail({ id: 1 })] });
    await screen.findByTestId('trip-card-1');
    await app.setOnline(false);

    await app.outbox().enqueue(joinEntry(1));

    expect(await screen.findByTestId('trip-card-1-pills-pending')).toBeTruthy();
    expect(screen.getByText('Waiting to send')).toBeTruthy();
    expect(screen.getByTestId('trip-card-1').props.accessibilityLabel).toMatch(/Waiting to send$/);

    await app.setOnline(true);
    await waitFor(() => expect(server.requests('POST /trips/:id/join')).toHaveLength(1));
    await waitFor(() => expect(screen.queryByTestId('trip-card-1-pills-pending')).toBeNull());
  });

  it('shows only for the trip it is about', async () => {
    const { app, server } = await openUpcoming({ trips: [detail({ id: 1 }), detail({ id: 2, name: 'Second trip' })] });
    await screen.findByTestId('trip-card-2');
    await app.setOnline(false);
    await app.outbox().enqueue(leaveEntry(2));

    expect(await screen.findByTestId('trip-card-2-pills-pending')).toBeTruthy();
    expect(screen.queryByTestId('trip-card-1-pills-pending')).toBeNull();

    // Let the write finish, so it cannot reach the next test's server.
    await app.setOnline(true);
    await waitFor(() => expect(server.requests('DELETE /trips/:id/join')).toHaveLength(1));
  });
});
