/**
 * Y-APP-07: Refused (the guest refuses the service but asks for some towels or items) tapped with no signal, then the counters.
 *
 * The Refused sheet and the counters after it are two autosaves of the same visit. With no signal the newer one used to REPLACE the older
 * (a phone that was offline for an hour sends one autosave, not forty). But the portal zeroes the counters of the autosave that turns
 * Refused on (`HousekeepingService::saveVisit`, `becameRefusedItems`), so when the turn-on sheet was thrown away the newer sheet was the one
 * that turned it on, and the towels the attendant had counted were wiped, on the card and on the portal.
 */
import React from 'react';
import { configure, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';

import { MyRoomsScreen } from '../rooms/MyRoomsScreen';
import { openHk, quietNativeBits, resetHkState, type Opened } from '../rooms/testing/open';
import { rawVisit } from '../rooms/testing/portal';

configure({ asyncUtilTimeout: 8000 });

beforeEach(() => {
  resetNetMonitor();
  resetHkState();
  quietNativeBits();
});
afterEach(() => {
  jest.restoreAllMocks();
});

const AUTOSAVE = 'POST /housekeeping/visits/autosave';
const more = () => screen.getByRole('button', { name: 'One more Bath towel' });
const refusedChip = () => screen.getByRole('radio', { name: 'Refused' });

async function waiting(app: Opened['app']) {
  return (await app.outbox().list({ module: 'hk' })).filter((entry) => entry.state === 'pending' || entry.state === 'sending');
}

/** The open card of room 101 on a visit the portal already has, with the phone offline. */
async function openOffline() {
  const opened = await openHk(<MyRoomsScreen />, { portal: { visits: { '101:morning': rawVisit({ id: 1, room_no: '101' }) } } });
  await fireEvent.press(await screen.findByTestId('hk-room-101-head'));
  await screen.findByTestId('hk-room-101-body');
  await opened.app.setOnline(false);
  return opened;
}

describe('Refused with no signal', () => {
  it('keeps the Refused sheet that turns it on, so the counters tapped after it are not wiped', async () => {
    const { app, server, portal } = await openOffline();

    await fireEvent.press(refusedChip());
    await waitFor(async () => expect((await waiting(app)).map((entry) => entry.kind)).toEqual(['visit.autosave']));
    expect(await screen.findByTestId('hk-room-101-status')).toHaveTextContent('Refused');

    await fireEvent.press(more());
    await fireEvent.press(more());
    expect(screen.getByText('Linen and towels (2)')).toBeTruthy();

    // The counters are one more autosave. The Refused sheet stays on the phone: it is the one that turns Refused on.
    await waitFor(async () => {
      const entries = await waiting(app);
      expect(entries.map((entry) => entry.kind)).toEqual(['visit.autosave', 'visit.autosave']);
      expect(entries[0].body).toMatchObject({ visit_id: 1, refused_items: true, bath_towel: 0 });
      expect(entries[1].body).toMatchObject({ visit_id: 1, refused_items: true, bath_towel: 2 });
    });
    // The card still shows the two towels: the Refused sheet is replayed first, then the counters over it.
    expect(screen.getByText('Linen and towels (2)')).toBeTruthy();

    await app.setOnline(true);
    await waitFor(() => expect(server.applied(AUTOSAVE)).toHaveLength(2));
    // In the order of the taps: the sheet that turns Refused on, then the counters.
    expect(server.requests(AUTOSAVE).map((request) => (request.body as { bath_towel: number }).bath_towel)).toEqual([0, 2]);
    expect(portal.visits['101:morning']).toMatchObject({ refused_items: true, outcome: 'refused_items' });
    expect(((portal.visits['101:morning'] as { form: Record<string, unknown> }).form as Record<string, unknown>).bath_towel).toBe(2);
    await waitFor(async () => expect(await waiting(app)).toHaveLength(0));
    expect(await screen.findByText('Linen and towels (2)')).toBeTruthy();
  });

  it('still keeps one counters autosave however many taps follow', async () => {
    const { app } = await openOffline();

    await fireEvent.press(refusedChip());
    await waitFor(async () => expect((await waiting(app)).length).toBe(1));
    for (let i = 0; i < 3; i += 1) {
      await fireEvent.press(more());
      await waitFor(async () => {
        const entries = await waiting(app);
        expect(entries).toHaveLength(2);
        expect((entries[1].body as Record<string, unknown>).bath_towel).toBe(i + 1);
      });
    }
    const entries = await waiting(app);
    expect(entries[0].body).toMatchObject({ refused_items: true, bath_towel: 0 });
    expect(entries[1].body).toMatchObject({ refused_items: true, bath_towel: 3 });
  });

  it('ends on the plain sheet when Refused is tapped again, with the counters the card shows', async () => {
    const { app, server, portal } = await openOffline();

    await fireEvent.press(refusedChip());
    await waitFor(async () => expect((await waiting(app)).length).toBe(1));
    await fireEvent.press(more());
    await waitFor(async () => expect((await waiting(app)).length).toBe(2));

    await fireEvent.press(refusedChip());
    // The counters sheet is taken back; the last sheet takes Refused off, with the one towel the card shows.
    await waitFor(async () => {
      const entries = await waiting(app);
      expect(entries.length).toBeLessThanOrEqual(2);
      expect(entries[entries.length - 1].body).toMatchObject({ visit_id: 1, refused_items: false, bath_towel: 1 });
      expect(entries.filter((entry) => (entry.body as Record<string, unknown>).refused_items === true && (entry.body as { bath_towel: number }).bath_towel > 0)).toHaveLength(0);
    });
    expect(await screen.findByTestId('hk-room-101-status')).toHaveTextContent('In progress');
    expect(screen.getByText('Linen and towels (1)')).toBeTruthy();

    await app.setOnline(true);
    await waitFor(async () => expect(await waiting(app)).toHaveLength(0));
    expect(server.requests(AUTOSAVE).length).toBeGreaterThanOrEqual(1);
    expect(portal.visits['101:morning']).toMatchObject({ refused_items: false, outcome: 'in_progress' });
    expect(((portal.visits['101:morning'] as { form: Record<string, unknown> }).form as Record<string, unknown>).bath_towel).toBe(1);
  });
});
