/**
 * The offline flow of one room (acceptance 6 and 7) and the rejection flow (acceptance 8), against the fake server: Room in, two
 * autosaves, Room out and Done tapped with no signal produce four requests after the phone is back, in order, each with its client_uid,
 * its tap time and queued true; the screen shows every change at once and the banner counts the changes waiting. A change the portal
 * refuses is rolled back and explained.
 */
import React from 'react';
import { configure, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { forbidden, validationFailed } from '@/testing';

import { dayOf } from '../api';
import { getRejections } from '../rejections';
import { MyRoomsScreen } from '../rooms/MyRoomsScreen';
import { openHk, quietNativeBits, resetHkState, type Opened } from '../rooms/testing/open';
import { GUEST_NAME_SENTENCE, STALE_SENTENCE, rawVisit } from '../rooms/testing/portal';

configure({ asyncUtilTimeout: 8000 });

beforeEach(() => {
  resetNetMonitor();
  resetHkState();
  quietNativeBits();
});
afterEach(() => {
  jest.restoreAllMocks();
});

const openCard = async (roomNo: string) => {
  await fireEvent.press(await screen.findByTestId(`hk-room-${roomNo}-head`));
  await screen.findByTestId(`hk-room-${roomNo}-body`);
};

/** The kinds waiting in the outbox, oldest first. */
async function waiting(app: Opened['app']) {
  return (await app.outbox().list({ module: 'hk' })).filter((entry) => entry.state === 'pending' || entry.state === 'sending');
}

async function waitForQueue(app: Opened['app'], kinds: string[]) {
  await waitFor(async () => expect((await waiting(app)).map((entry) => entry.kind)).toEqual(kinds));
}

const POSTS = /^POST \/housekeeping\//;

describe('one room with no signal', () => {
  it('shows every change at once, counts them in the banner, and sends four requests in order when the phone is back', async () => {
    const { app, server, portal } = await openHk(<MyRoomsScreen />);
    await openCard('101');
    await app.setOnline(false);
    expect(await screen.findByTestId('hk-offline')).toBeTruthy();

    // Room in: the card shows it at once.
    await fireEvent.press(screen.getByTestId('hk-io-in'));
    await waitForQueue(app, ['visit.in']);
    expect(screen.getByTestId('hk-room-101-status')).toHaveTextContent('In progress');
    expect(screen.getByRole('button', { name: /^Room in, \d{2}:\d{2}$/ })).toBeTruthy();
    expect(await screen.findByText('Offline · 1 change waiting')).toBeTruthy();

    // The first autosave (700 ms after the tap), then the second, which REPLACES the first: the queue still holds one autosave.
    await fireEvent.press(screen.getByRole('button', { name: 'One more Bath towel' }));
    expect(screen.getByText('Linen and towels (1)')).toBeTruthy();
    await waitForQueue(app, ['visit.in', 'visit.autosave']);
    const first = (await waiting(app))[1];
    await fireEvent.press(screen.getByRole('button', { name: 'One more Bath towel' }));
    expect(screen.getByText('Linen and towels (2)')).toBeTruthy();
    await waitFor(async () => {
      const entries = await waiting(app);
      expect(entries.map((entry) => entry.kind)).toEqual(['visit.in', 'visit.autosave']);
      expect(entries[1].id).not.toBe(first.id);
      expect((entries[1].body as Record<string, unknown>).bath_towel).toBe(2);
    });

    // Room out and Done.
    await fireEvent.press(screen.getByTestId('hk-io-out'));
    await waitForQueue(app, ['visit.in', 'visit.autosave', 'visit.out']);
    expect(screen.getByRole('button', { name: /^Room out, \d{2}:\d{2}$/ })).toBeTruthy();
    await fireEvent.press(screen.getByTestId('hk-done'));
    await waitForQueue(app, ['visit.in', 'visit.autosave', 'visit.out', 'visit.save']);
    expect(screen.getByTestId('hk-room-101-status')).toHaveTextContent('Done');
    expect(screen.getByText('This room is done and locked. Only a supervisor can change it.')).toBeTruthy();
    expect(screen.getByText('Offline · 4 changes waiting')).toBeTruthy();
    expect(screen.getByText('1 of 3 rooms done')).toBeTruthy();

    // Nothing reached the portal while the phone had no signal.
    expect(server.requests(POSTS)).toHaveLength(0);

    // Back online: four requests, in the order of the taps.
    await app.setOnline(true);
    await waitFor(() => expect(server.requests(POSTS)).toHaveLength(4));
    const sent = server.requests(POSTS);
    expect(sent.map((request) => request.path)).toEqual([
      '/housekeeping/visits/in',
      '/housekeeping/visits/autosave',
      '/housekeeping/visits/out',
      '/housekeeping/visits/save',
    ]);
    for (const request of sent) {
      const body = request.body as Record<string, unknown>;
      expect(body.queued).toBe(true);
      expect(body.client_uid).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
      expect(body.client_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/);
      expect(request.status).toBe(200);
    }
    // Four different actions, four different ids; the Idempotency-Key of a kept write is the outbox entry's own id.
    expect(new Set(sent.map((request) => (request.body as { client_uid: string }).client_uid)).size).toBe(4);

    // The second autosave replaced the first: it carries two towels.
    expect(sent[1].body).toMatchObject({ bath_towel: 2, hand_towel: 0, water_bottle: 0 });
    expect(sent[3].body).toMatchObject({ bath_towel: 2 });

    // Acceptance 7: the "in" was still queued, so every later write names the visit by room, slot and date, never by visit_id. The
    // date is the day the Room in was tapped (the day the portal files a queued "in" under), not the day of the cached rooms answer,
    // which may be older (here the stand-in's 2026-11-24, while the taps are made today).
    const inDay = dayOf((sent[0].body as { client_at: string }).client_at);
    expect(inDay).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    for (const request of sent.slice(1)) {
      expect(request.body).toMatchObject({ room_no: '101', slot: 'morning', date: inDay });
      expect(request.body).not.toHaveProperty('visit_id');
    }
    expect(sent[0].body).not.toHaveProperty('date');

    // The portal ended with one Done visit, and the phone shows what the portal says. Nothing is left waiting.
    expect(portal.visits['101:morning']).toMatchObject({ state: 'completed', outcome: 'done' });
    await waitFor(async () => expect(await waiting(app)).toHaveLength(0));
    expect(await screen.findByTestId('hk-room-101-status')).toHaveTextContent('Done');
    await waitFor(() => expect(screen.queryByTestId('hk-offline')).toBeNull());
  });

  it('addresses a room whose "in" went through by visit_id, even with later writes waiting', async () => {
    const { app, server } = await openHk(<MyRoomsScreen />, { portal: { visits: { '102:morning': rawVisit({ id: 77, room_no: '102' }) } } });
    await openCard('102');
    await app.setOnline(false);
    await fireEvent.press(screen.getByTestId('hk-io-out'));
    await waitForQueue(app, ['visit.out']);
    await app.setOnline(true);
    await waitFor(() => expect(server.requests('POST /housekeeping/visits/out')).toHaveLength(1));
    expect(server.requests('POST /housekeeping/visits/out')[0].body).toMatchObject({ visit_id: 77, queued: true });
  });

  it('sends an outcome picked on a To do room after its Room in, named by room, slot and the day of the Room in tap', async () => {
    const { app, server, portal } = await openHk(<MyRoomsScreen />);
    await openCard('102');
    await app.setOnline(false);
    await fireEvent.press(screen.getByRole('radio', { name: 'Do not disturb' }));
    await waitForQueue(app, ['visit.in', 'visit.save']);
    expect(screen.getByTestId('hk-room-102-status')).toHaveTextContent('Do not disturb');
    const [opened, saved] = await waiting(app);
    const inDay = dayOf((opened.body as { client_at: string }).client_at);
    expect(saved.body).toMatchObject({ room_no: '102', slot: 'morning', date: inDay, dnd: true, queued: true });
    expect(saved.dependsOn).toBe(opened.id);

    await app.setOnline(true);
    await waitFor(() => expect(server.requests(POSTS)).toHaveLength(2));
    expect(server.requests(POSTS).map((request) => request.status)).toEqual([200, 200]);
    expect(portal.visits['102:morning']).toMatchObject({ state: 'completed', outcome: 'dnd' });
  });

  it('never posts a tap ahead of a write that is still waiting: Room out made as the phone comes back follows Room in', async () => {
    const { app, server } = await openHk(<MyRoomsScreen />);
    await openCard('101');
    await app.setOnline(false);
    await fireEvent.press(screen.getByTestId('hk-io-in'));
    await waitForQueue(app, ['visit.in']);
    // Back online and tapping at once: whether "in" is still waiting or already sent, "out" never goes first.
    await app.setOnline(true);
    await fireEvent.press(screen.getByTestId('hk-io-out'));
    await waitFor(() => expect(server.requests(POSTS).length).toBeGreaterThanOrEqual(2));
    const paths = server.requests(POSTS).map((request) => request.path);
    expect(paths.indexOf('/housekeeping/visits/in')).toBeLessThan(paths.indexOf('/housekeeping/visits/out'));
  });

  it('counts every change waiting on the phone in the banner, from every app, as the shell\'s banner does', async () => {
    const { app } = await openHk(<MyRoomsScreen />);
    await openCard('101');
    await app.setOnline(false);
    await fireEvent.press(screen.getByTestId('hk-io-in'));
    expect(await screen.findByText('Offline · 1 change waiting')).toBeTruthy();
    // A change of another app is kept on the phone too: one queue for the person, so the banner counts both.
    await app.outbox().enqueue({ module: 'other_app', kind: 'other.change', method: 'POST', path: '/other-app/write', body: {} });
    expect(await screen.findByText('Offline · 2 changes waiting')).toBeTruthy();
    // Only the housekeeping write is laid over the rooms.
    expect(screen.getByTestId('hk-room-101-status')).toHaveTextContent('In progress');
  });
});

describe('a live post whose answer is lost', () => {
  it('keeps the write with the same client_uid, and the portal acknowledges the repeat instead of opening a second visit', async () => {
    const { server, portal } = await openHk(<MyRoomsScreen />);
    await openCard('101');
    server.dropResponse({ match: 'POST /housekeeping/visits/in' });
    await fireEvent.press(screen.getByTestId('hk-io-in'));

    await waitFor(() => expect(server.requests('POST /housekeeping/visits/in')).toHaveLength(2));
    const [live, kept] = server.requests('POST /housekeeping/visits/in');
    expect(live.dropped).toBe(true);
    expect(live.body).toMatchObject({ queued: false });
    expect(kept.body).toMatchObject({ queued: true });
    expect((kept.body as { client_uid: string }).client_uid).toBe((live.body as { client_uid: string }).client_uid);
    // The live post's key is the client_uid; the kept write is the outbox entry's own.
    expect(live.idempotencyKey).toBe((live.body as { client_uid: string }).client_uid);
    expect(kept.idempotencyKey).not.toBe(live.idempotencyKey);
    // One visit was made, and the repeat was acknowledged.
    expect(Object.keys(portal.visits)).toEqual(['101:morning']);
    expect(portal.nextVisitId).toBe(501);
    expect((kept.response as { data: { duplicate?: boolean } }).data.duplicate).toBe(true);
    expect(await screen.findByTestId('hk-room-101-status')).toHaveTextContent('In progress');
  });
});

describe('a change the portal refuses', () => {
  it('rolls back a change older than 12 hours (stale_action) and says why, in the portal\'s words', async () => {
    const { app } = await openHk(<MyRoomsScreen />, {
      customize: (server) => server.post('/housekeeping/visits/in', validationFailed({}, STALE_SENTENCE, 'stale_action'), { idempotency: 'required' }),
    });
    await openCard('101');
    await app.setOnline(false);
    await fireEvent.press(screen.getByTestId('hk-io-in'));
    await waitForQueue(app, ['visit.in']);
    expect(screen.getByTestId('hk-room-101-status')).toHaveTextContent('In progress');

    await app.setOnline(true);
    expect(await screen.findByText(STALE_SENTENCE)).toBeTruthy();
    expect(screen.getByText('Room 101 was not changed')).toBeTruthy();
    // Rolled back to what the portal has, and the dead entry is gone.
    await waitFor(() => expect(screen.getByTestId('hk-room-101-status')).toHaveTextContent('To do'));
    await waitFor(async () => expect(await app.outbox().list({ module: 'hk' })).toHaveLength(0));
    expect(getRejections()).toEqual([expect.objectContaining({ kind: 'visit.in', room_no: '101', reason: 'stale_action', status: 422, message: STALE_SENTENCE })]);

    // Dismiss clears it.
    await fireEvent.press(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText(STALE_SENTENCE)).toBeNull();
  });

  it('rolls back a change for a room that is no longer yours (403 not_allocated), live', async () => {
    await openHk(<MyRoomsScreen />, {
      customize: (server) => server.post('/housekeeping/visits/in', forbidden('This room is not assigned to you.', 'not_allocated'), { idempotency: 'required' }),
    });
    await openCard('101');
    await fireEvent.press(screen.getByTestId('hk-io-in'));
    expect(await screen.findByText('This room is not assigned to you.')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('hk-room-101-status')).toHaveTextContent('To do'));
    expect(screen.getByRole('button', { name: 'Room in' }).props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('rolls back a sheet sent after the service closed (403), and the card is as the portal has it', async () => {
    const closed = 'Morning service closed at 17:00. Ask a supervisor to change this visit.';
    const { app } = await openHk(<MyRoomsScreen />, {
      portal: { visits: { '101:morning': rawVisit({ id: 9, room_no: '101' }) } },
      customize: (server) => server.post('/housekeeping/visits/save', forbidden(closed, 'morning_closed'), { idempotency: 'required' }),
    });
    await openCard('101');
    await app.setOnline(false);
    await fireEvent.press(screen.getByRole('button', { name: 'One more Bath towel' }));
    await fireEvent.press(screen.getByTestId('hk-done'));
    expect(await screen.findByTestId('hk-room-101-status')).toHaveTextContent('Done');
    await app.setOnline(true);
    expect(await screen.findByText(closed)).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('hk-room-101-status')).toHaveTextContent('In progress'));
    expect(screen.getByTestId('hk-done').props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('says a refusal once: the changes waiting behind a refused one die with it, are never sent and add no banner', async () => {
    const { app, server } = await openHk(<MyRoomsScreen />, {
      customize: (server) => server.post('/housekeeping/visits/in', forbidden('This room is not assigned to you.', 'not_allocated'), { idempotency: 'required' }),
    });
    await openCard('101');
    await app.setOnline(false);
    await fireEvent.press(screen.getByTestId('hk-io-in'));
    await waitForQueue(app, ['visit.in']);
    await fireEvent.press(screen.getByRole('button', { name: 'One more Bath towel' }));
    await waitForQueue(app, ['visit.in', 'visit.autosave']);
    await fireEvent.press(screen.getByTestId('hk-io-out'));
    await waitForQueue(app, ['visit.in', 'visit.autosave', 'visit.out']);
    await fireEvent.press(screen.getByTestId('hk-done'));
    await waitForQueue(app, ['visit.in', 'visit.autosave', 'visit.out', 'visit.save']);
    // Each change depends on the one before it, for the same room and service.
    const entries = await waiting(app);
    expect(entries.slice(1).map((entry) => entry.dependsOn)).toEqual([entries[0].id, entries[1].id, entries[2].id]);

    // Back online: the portal refuses the "in", so the three behind it are not sent at all.
    await app.setOnline(true);
    expect(await screen.findByText('This room is not assigned to you.')).toBeTruthy();
    await waitFor(async () => expect(await app.outbox().list({ module: 'hk' })).toHaveLength(0));
    expect(server.requests(POSTS).map((request) => request.path)).toEqual(['/housekeeping/visits/in']);
    // One cause, one banner: nothing is said again for the writes that died with the first one.
    await waitFor(() => expect(screen.getAllByText('Room 101 was not changed')).toHaveLength(1));
    expect(screen.getAllByText('This room is not assigned to you.')).toHaveLength(1);
    expect(getRejections()).toEqual([expect.objectContaining({ kind: 'visit.in', room_no: '101', reason: 'not_allocated' })]);
    // Rolled back: the room is as the portal has it.
    await waitFor(() => expect(screen.getByTestId('hk-room-101-status')).toHaveTextContent('To do'));
    expect(screen.getByRole('button', { name: 'Room in' }).props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('names the room of a refused write that waited on the phone and names its visit by visit_id only', async () => {
    const { app, server } = await openHk(<MyRoomsScreen />, {
      portal: { visits: { '101:morning': rawVisit({ id: 9, room_no: '101' }) } },
      customize: (s) => s.post('/housekeeping/visits/out', forbidden('You cannot edit this visit.', 'not_editable'), { idempotency: 'required' }),
    });
    await openCard('101');
    await app.setOnline(false);
    await fireEvent.press(screen.getByTestId('hk-io-out'));
    await waitForQueue(app, ['visit.out']);
    expect((await waiting(app))[0].body).not.toHaveProperty('room_no');

    await app.setOnline(true);
    expect(await screen.findByText('Room 101 was not changed')).toBeTruthy();
    expect(screen.queryByText('A change was not saved')).toBeNull();
    expect(server.requests('POST /housekeeping/visits/out')[0].body).toMatchObject({ visit_id: 9, queued: true });
    expect(getRejections()).toEqual([expect.objectContaining({ kind: 'visit.out', room_no: '101', reason: 'not_editable' })]);
  });

  it('shows a refused note under the notes of its room, with the portal\'s sentence for the guest-name rule and the words to edit', async () => {
    const { app, server } = await openHk(<MyRoomsScreen />);
    await openCard('101');
    await app.setOnline(false);
    await fireEvent.press(await screen.findByTestId('hk-notes-add'));
    await fireEvent.changeText(await screen.findByLabelText('New note for this room'), 'Mrs Test wants late checkout');
    await fireEvent.press(screen.getByRole('button', { name: 'Add note' }));
    // Kept on the phone: the thread shows it as waiting, at once.
    expect(await screen.findByText('Waiting to be sent')).toBeTruthy();
    expect(screen.getByText('Mrs Test wants late checkout')).toBeTruthy();
    expect(server.requests('POST /housekeeping/notes')).toHaveLength(0);

    await app.setOnline(true);
    expect(await screen.findByText('Note not added')).toBeTruthy();
    expect(screen.getByText(GUEST_NAME_SENTENCE)).toBeTruthy();
    expect(screen.queryByText('Waiting to be sent')).toBeNull();
    expect(getRejections()).toEqual([expect.objectContaining({ kind: 'note.add', room_no: '101', message: GUEST_NAME_SENTENCE, text: 'Mrs Test wants late checkout' })]);

    // Edit note reopens the sheet with the words.
    await fireEvent.press(screen.getByRole('button', { name: 'Edit note' }));
    expect(await screen.findByDisplayValue('Mrs Test wants late checkout')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('New note for this room'), 'Late checkout asked for');
    await fireEvent.press(screen.getByRole('button', { name: 'Add note' }));
    expect(await screen.findByText('Late checkout asked for')).toBeTruthy();
    expect(screen.queryByText('Note not added')).toBeNull();
  });
});
