/**
 * My rooms through the harness against the stand-in portal: the states, the service switch, the progress bar, the cards (one open at a
 * time), Room in / Room out / Done, the outcome chips, the counters and their autosave, the notes and the reminder.
 */
import React from 'react';
import { configure, act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { forbidden, notFound, validationFailed } from '@/testing';

import { roomsKey } from '../keys';
import { getRejections } from '../rejections';
import { MyRoomsScreen } from '../rooms/MyRoomsScreen';
import { holdNextAnswer, openHk, quietNativeBits, resetHkState, type Opened } from '../rooms/testing/open';
import { GUEST_NAME_SENTENCE, TEST_DATE, rawNote, rawVisit, room, service } from '../rooms/testing/portal';
import type { RoomsData } from '../schemas';

// A loaded machine can be slow to settle an animation or a request: wait longer than the default second.
configure({ asyncUtilTimeout: 6000 });

beforeEach(() => {
  resetNetMonitor();
  resetHkState();
  quietNativeBits();
});
afterEach(() => {
  jest.restoreAllMocks();
});

/** Every testID of a rendered tree, in reading order. */
function testIdsInOrder(node: unknown, out: string[] = []): string[] {
  if (Array.isArray(node)) {
    for (const child of node) testIdsInOrder(child, out);
  } else if (node && typeof node === 'object') {
    const { props, children } = node as { props?: { testID?: string }; children?: unknown };
    if (props?.testID) out.push(props.testID);
    testIdsInOrder(children, out);
  }
  return out;
}

const openCard = async (roomNo: string) => {
  await fireEvent.press(await screen.findByTestId(`hk-room-${roomNo}-head`));
  return screen.findByTestId(`hk-room-${roomNo}-body`);
};

describe('the states', () => {
  it('shows a skeleton while the rooms load, then the rooms', async () => {
    await openHk(<MyRoomsScreen />);
    expect(await screen.findByTestId('hk-list')).toBeTruthy();
    expect(screen.getByTestId('hk-room-101')).toBeTruthy();
    expect(screen.getByTestId('hk-room-102')).toBeTruthy();
    expect(screen.getByTestId('hk-room-103')).toBeTruthy();
  });

  it('says so when no rooms are assigned yet', async () => {
    await openHk(<MyRoomsScreen />, { portal: { rooms: [] } });
    expect(await screen.findByTestId('hk-empty')).toBeTruthy();
    expect(screen.getByText('No rooms assigned yet')).toBeTruthy();
  });

  it('says the room list could not be read when the TV board is down, and reads again on Try again', async () => {
    const { server, portal } = await openHk(<MyRoomsScreen />, { portal: { allocationError: true } });
    expect(await screen.findByTestId('hk-allocation-error')).toBeTruthy();
    portal.allocationError = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('hk-list')).toBeTruthy();
    expect(server.requests('GET /housekeeping/rooms')).toHaveLength(2);
  });

  it('shows the error state with Try again when the load fails', async () => {
    const { server } = await openHk(<MyRoomsScreen />, { customize: (s) => s.get('/housekeeping/rooms', notFound()) });
    expect(await screen.findByTestId('hk-error')).toBeTruthy();
    expect(screen.getByText("Couldn't load your rooms")).toBeTruthy();
    expect(server.requests('GET /housekeeping/rooms').length).toBeGreaterThanOrEqual(1);
  });

  it('shows the forbidden state when the portal says 403, with the way to the admin board for an admin', async () => {
    await openHk(<MyRoomsScreen />, { customize: (s) => s.get('/housekeeping/rooms', forbidden('Housekeeping admins use the admin board.', 'use_admin')) });
    expect(await screen.findByTestId('hk-forbidden')).toBeTruthy();
    expect(screen.getByText('Housekeeping admins use the admin board.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open the admin board' })).toBeTruthy();
  });

  it('shows the forbidden state, not the cached rooms, when a later read says the person is an admin now (Y-APP-07)', async () => {
    const { app, server } = await openHk(<MyRoomsScreen />);
    await screen.findByTestId('hk-list');
    expect(screen.getByTestId('hk-room-101')).toBeTruthy();

    // The rooms are cached; the rights changed on the portal. The next read is refused, and the cached rooms go away with it.
    server.get('/housekeeping/rooms', forbidden('Housekeeping admins use the admin board.', 'use_admin'));
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: ['hk', 'rooms'], refetchType: 'active' });
    });
    expect(await screen.findByTestId('hk-forbidden')).toBeTruthy();
    expect(screen.getByText('Housekeeping admins use the admin board.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open the admin board' })).toBeTruthy();
    expect(screen.queryByTestId('hk-room-101')).toBeNull();
  });

  it('shows the Minibar way out, not the cached rooms, when a later read says the person works the Minibar now (Y-APP-07)', async () => {
    const { app, server } = await openHk(<MyRoomsScreen />);
    await screen.findByTestId('hk-list');
    server.get('/housekeeping/rooms', forbidden('Your Housekeeping access covers the Minibar only.', 'minibar_only'));
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: ['hk', 'rooms'], refetchType: 'active' });
    });
    expect(await screen.findByTestId('hk-forbidden')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open the Minibar' })).toBeTruthy();
    expect(screen.queryByTestId('hk-list')).toBeNull();
  });

  it('keeps the cached rooms on screen when a later read only fails (a failed read is not a change of rights)', async () => {
    const { app, server } = await openHk(<MyRoomsScreen />);
    await screen.findByTestId('hk-list');
    server.get('/housekeeping/rooms', notFound());
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: ['hk', 'rooms'], refetchType: 'active' });
    });
    await waitFor(() => expect(server.requests('GET /housekeeping/rooms').length).toBeGreaterThanOrEqual(2));
    expect(screen.queryByTestId('hk-forbidden')).toBeNull();
    expect(screen.getByTestId('hk-room-101')).toBeTruthy();
  });

  it('keeps the cached rooms on screen when the phone goes offline, with the banner', async () => {
    const { app } = await openHk(<MyRoomsScreen />);
    await screen.findByTestId('hk-list');
    await app.setOnline(false);
    expect(await screen.findByTestId('hk-offline')).toBeTruthy();
    expect(screen.getByTestId('hk-room-101')).toBeTruthy();
  });
});

describe('the service switch and the progress bar', () => {
  it('starts on the service the server says, with Morning and Evening as the two choices', async () => {
    await openHk(<MyRoomsScreen />);
    await screen.findByTestId('hk-list');
    expect(screen.getByRole('radio', { name: 'Morning' }).props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByRole('radio', { name: 'Evening' }).props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.queryByTestId('hk-service-closed')).toBeNull();
  });

  it('shows the server\'s reason for a closed service, under the switch and under the button it turns off', async () => {
    await openHk(<MyRoomsScreen />);
    await screen.findByTestId('hk-list');
    await fireEvent.press(screen.getByRole('radio', { name: 'Evening' }));
    expect(await screen.findByTestId('hk-service-closed')).toHaveTextContent('Evening service opens at 16:00');
    await openCard('101');
    expect(screen.getByTestId('hk-io-in').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('hk-io-out').props.accessibilityState).toMatchObject({ disabled: true });
    // The server's own reason is the word under the button, as it is on the web page; Room out waits for Room in.
    expect(screen.getByTestId('hk-io-in')).toHaveTextContent(/Evening service opens at 16:00$/);
    expect(screen.getByTestId('hk-io-out')).toHaveTextContent(/After Room in$/);
  });

  it('says why Room out is off on a closed service that has a visit, and only "Closed" when the server gives no reason', async () => {
    await openHk(<MyRoomsScreen />, {
      portal: {
        service: service({ slots: { morning: { open: false, reason: 'Morning service closed at 17:00' }, evening: { open: false, reason: null } } }),
        visits: { '101:morning': rawVisit({ id: 1, room_no: '101' }) },
      },
    });
    await openCard('101');
    expect(screen.getByTestId('hk-io-out')).toHaveTextContent(/Morning service closed at 17:00$/);
    await fireEvent.press(screen.getByRole('radio', { name: 'Evening' }));
    expect(screen.getByTestId('hk-io-in')).toHaveTextContent(/Closed$/);
    expect(screen.getByTestId('hk-service-closed')).toHaveTextContent('The evening service is closed.');
  });

  it('opens on the evening once the morning is locked', async () => {
    await openHk(<MyRoomsScreen />, {
      portal: {
        service: service({ slot: 'evening', morning_locked: true, evening_open: true, slots: { morning: { open: false, reason: 'Morning service closed at 17:00' }, evening: { open: true, reason: null } } }),
      },
    });
    await screen.findByTestId('hk-list');
    expect(screen.getByRole('radio', { name: 'Evening' }).props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent.press(screen.getByRole('radio', { name: 'Morning' }));
    expect(await screen.findByText('Morning service closed at 17:00')).toBeTruthy();
  });

  it('counts the rooms done of the rooms, and the ones in progress', async () => {
    await openHk(<MyRoomsScreen />, {
      portal: {
        visits: {
          '101:morning': rawVisit({ id: 1, room_no: '101', state: 'completed', out_at: '2026-11-24T09:30:00+05:00' }),
          '102:morning': rawVisit({ id: 2, room_no: '102' }),
        },
      },
    });
    await screen.findByTestId('hk-list');
    expect(screen.getByText('1 of 3 rooms done')).toBeTruthy();
    expect(screen.getByText('1 in progress')).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: 'Rooms done' }).props.accessibilityValue).toMatchObject({ now: 33 });
  });
});

describe('the cards', () => {
  it('shows each room\'s status as an icon and a word, and who is in the room', async () => {
    await openHk(<MyRoomsScreen />, {
      portal: {
        rooms: [
          room('101', { census: { room: '101', status: 'OCC', adults: 2, children: 1 } }),
          room('102'),
          room('103'),
          room('104'),
          room('105'),
          room('106'),
          room('107'),
        ],
        visits: {
          '102:morning': rawVisit({ id: 2, room_no: '102' }),
          '103:morning': rawVisit({ id: 3, room_no: '103', state: 'completed', out_at: '2026-11-24T09:30:00+05:00' }),
          '104:morning': rawVisit({ id: 4, room_no: '104', state: 'completed', flags: { dnd: true } }),
          '105:morning': rawVisit({ id: 5, room_no: '105', state: 'completed', flags: { double_lock: true } }),
          '106:morning': rawVisit({ id: 6, room_no: '106', state: 'completed', flags: { refused: true } }),
          '107:morning': rawVisit({ id: 7, room_no: '107', flags: { refused_items: true } }),
        },
      },
    });
    await screen.findByTestId('hk-list');
    const words: Record<string, string> = {
      '101': 'To do',
      '102': 'In progress',
      '103': 'Done',
      '104': 'Do not disturb',
      '105': 'Double lock',
      '106': 'Service refused',
      '107': 'Refused',
    };
    for (const [no, word] of Object.entries(words)) {
      expect(screen.getByTestId(`hk-room-${no}-status`)).toHaveTextContent(word);
      expect(screen.getByTestId(`hk-room-${no}-head`).props.accessibilityLabel).toMatch(new RegExp(`^Room ${no}, ${word}\.`));
    }
    expect(screen.getByText('2 Adults / 1 Child · Arr 22 Nov · Dep 27 Nov')).toBeTruthy();
  });

  it('opens one card at a time', async () => {
    await openHk(<MyRoomsScreen />);
    await openCard('101');
    expect(screen.getByTestId('hk-room-101-body')).toBeTruthy();
    await openCard('102');
    expect(screen.queryByTestId('hk-room-101-body')).toBeNull();
    expect(screen.getByTestId('hk-room-102-body')).toBeTruthy();
    expect(screen.getByTestId('hk-room-102-head').props.accessibilityState).toMatchObject({ expanded: true });
    expect(screen.getByTestId('hk-room-101-head').props.accessibilityState).toMatchObject({ expanded: false });
    await fireEvent.press(screen.getByTestId('hk-room-102-head'));
    expect(screen.queryByTestId('hk-room-102-body')).toBeNull();
  });

  it('puts Room in and Room out first, then the outcome chips, the counters from the catalog, Done and the notes', async () => {
    await openHk(<MyRoomsScreen />, { portal: { visits: { '101:morning': rawVisit({ id: 1, room_no: '101' }) } } });
    await openCard('101');
    // Top to bottom, as the tree reads: Room in and Room out come first, so the first action needs no scrolling (review M3).
    const ids = testIdsInOrder(screen.toJSON());
    const at = (id: string) => ids.indexOf(id);
    const order = ['hk-io', 'hk-outcomes', 'hk-counters', 'hk-done', 'hk-notes'];
    for (const id of order) expect(at(id)).toBeGreaterThan(-1);
    expect(order.map(at)).toEqual([...order.map(at)].sort((a, b) => a - b));
    expect(at('hk-room-101-head')).toBeLessThan(at('hk-io'));
    expect(screen.getByRole('button', { name: 'Room in, 09:00' })).toBeTruthy();
    for (const name of ['Do not disturb', 'Double lock', 'Service refused', 'Refused']) {
      expect(screen.getByRole('radio', { name })).toBeTruthy();
    }
    for (const label of ['Bath towel', 'Hand towel', 'Water bottle']) {
      expect(screen.getByRole('button', { name: `One more ${label}` })).toBeTruthy();
    }
    expect(screen.getByRole('checkbox', { name: 'Beddings changed' })).toBeTruthy();
  });

  it('shows "Sent late (no signal)" and "Closed automatically at HH:MM" when the visit has them', async () => {
    await openHk(<MyRoomsScreen />, {
      portal: {
        visits: {
          '101:morning': rawVisit({ id: 1, room_no: '101', state: 'completed', out_at: '2026-11-24T17:00:00+05:00', sent_late: true, auto_closed_at: '2026-11-24T17:00:00+05:00' }),
        },
      },
    });
    await openCard('101');
    expect(screen.getByTestId('hk-sent-late')).toHaveTextContent('Sent late (no signal)');
    expect(screen.getByTestId('hk-auto-closed')).toHaveTextContent('Closed automatically at 17:00');
    expect(screen.getByText('This room is done and locked. Only a supervisor can change it.')).toBeTruthy();
    expect(screen.queryByTestId('hk-done')).toBeNull();
  });

  it('shows a visit logged by somebody else read only, with who logged it', async () => {
    await openHk(<MyRoomsScreen />, { portal: { visits: { '101:morning': rawVisit({ id: 1, room_no: '101', mine: false }) } } });
    await openCard('101');
    expect(screen.getByText('Logged by Test Attendant')).toBeTruthy();
    expect(screen.getByTestId('hk-io-out').props.accessibilityState).toMatchObject({ disabled: true });
    // The button is off because the visit is somebody else's, and it says so.
    expect(screen.getByTestId('hk-io-out')).toHaveTextContent(/Not your visit$/);
    expect(screen.getByRole('button', { name: 'One more Bath towel' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.queryByTestId('hk-done')).toBeNull();
  });

  it('shows the supervisor\'s comment, read only', async () => {
    await openHk(<MyRoomsScreen />, { portal: { visits: { '101:morning': rawVisit({ id: 1, room_no: '101', comment: 'Check the balcony door' }) } } });
    await openCard('101');
    expect(screen.getByTestId('hk-comment').props.value).toBe('Check the balcony door');
    expect(screen.getByText('From your supervisor.')).toBeTruthy();
  });
});

describe('Room in, Room out and Done, online', () => {
  it('Room in posts at once: queued false, the client_uid is the Idempotency-Key, and the card shows the server\'s visit', async () => {
    const { server } = await openHk(<MyRoomsScreen />);
    await openCard('101');
    await fireEvent.press(screen.getByTestId('hk-io-in'));

    await waitFor(() => expect(server.applied('POST /housekeeping/visits/in')).toHaveLength(1));
    const [sent] = server.requests('POST /housekeeping/visits/in');
    expect(sent.body).toMatchObject({ room_no: '101', slot: 'morning', queued: false });
    expect((sent.body as { client_uid: string }).client_uid).toBe(sent.idempotencyKey);
    expect((sent.body as { client_at: string }).client_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/);
    expect(await screen.findByTestId('hk-room-101-status')).toHaveTextContent('In progress');
    expect(screen.getByRole('button', { name: /^Room in, \d{2}:\d{2}$/ })).toBeTruthy();
    expect(screen.getByTestId('hk-io-out').props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('Room out addresses the visit by its id and stamps the exit; Done saves the whole sheet and locks the card', async () => {
    const { server } = await openHk(<MyRoomsScreen />, { portal: { visits: { '101:morning': rawVisit({ id: 41, room_no: '101' }) } } });
    await openCard('101');
    await fireEvent.press(screen.getByTestId('hk-io-out'));
    await waitFor(() => expect(server.applied('POST /housekeeping/visits/out')).toHaveLength(1));
    expect(server.requests('POST /housekeeping/visits/out')[0].body).toMatchObject({ visit_id: 41, queued: false });
    expect(server.requests('POST /housekeeping/visits/out')[0].body).not.toHaveProperty('room_no');

    await fireEvent.press(await screen.findByTestId('hk-done'));
    await waitFor(() => expect(server.applied('POST /housekeeping/visits/save')).toHaveLength(1));
    expect(server.requests('POST /housekeeping/visits/save')[0].body).toMatchObject({
      visit_id: 41,
      queued: false,
      dnd: false,
      refused: false,
      double_lock: false,
      refused_items: false,
      beddings_change: false,
      bath_towel: 0,
      hand_towel: 0,
      water_bottle: 0,
    });
    expect(await screen.findByTestId('hk-room-101-status')).toHaveTextContent('Done');
    expect(screen.getByText('This room is done and locked. Only a supervisor can change it.')).toBeTruthy();
    expect(screen.getByText('1 of 3 rooms done')).toBeTruthy();
  });
});

describe('the outcome chips', () => {
  it('Do not disturb on a room with no visit opens it and saves it as done at once', async () => {
    const { server } = await openHk(<MyRoomsScreen />);
    await openCard('102');
    await fireEvent.press(screen.getByRole('radio', { name: 'Do not disturb' }));

    await waitFor(() => expect(server.applied('POST /housekeeping/visits/save')).toHaveLength(1));
    expect(server.applied('POST /housekeeping/visits/in')).toHaveLength(1);
    const save = server.requests('POST /housekeeping/visits/save')[0].body as Record<string, unknown>;
    expect(save).toMatchObject({ dnd: true, refused: false, double_lock: false, refused_items: false, beddings_change: false, bath_towel: 0 });
    expect(save.visit_id).toBeGreaterThan(0);
    expect(await screen.findByTestId('hk-room-102-status')).toHaveTextContent('Do not disturb');
    // Finished: the chips and counters are read only now.
    expect(screen.getByRole('radio', { name: 'Double lock' }).props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('Double lock and Service refused are saved the same way, one outcome at a time', async () => {
    const { server } = await openHk(<MyRoomsScreen />, {
      portal: { visits: { '101:morning': rawVisit({ id: 1, room_no: '101' }), '102:morning': rawVisit({ id: 2, room_no: '102' }) } },
    });
    await openCard('101');
    await fireEvent.press(screen.getByRole('radio', { name: 'Double lock' }));
    await waitFor(() => expect(server.applied('POST /housekeeping/visits/save')).toHaveLength(1));
    expect(server.requests('POST /housekeeping/visits/save')[0].body).toMatchObject({ visit_id: 1, double_lock: true, dnd: false, refused: false });
    expect(await screen.findByTestId('hk-room-101-status')).toHaveTextContent('Double lock');

    await openCard('102');
    await fireEvent.press(screen.getByRole('radio', { name: 'Service refused' }));
    await waitFor(() => expect(server.applied('POST /housekeeping/visits/save')).toHaveLength(2));
    expect(server.requests('POST /housekeeping/visits/save')[1].body).toMatchObject({ visit_id: 2, refused: true, double_lock: false, dnd: false });
    expect(await screen.findByTestId('hk-room-102-status')).toHaveTextContent('Service refused');
  });

  it('shows an outcome picked on a To do room at once, keeps the chips read only while the room is opened, and sends it once', async () => {
    let hold!: { release: () => void };
    const { server } = await openHk(<MyRoomsScreen />, {
      customize: (s) => {
        hold = holdNextAnswer(s, 'POST /housekeeping/visits/in');
      },
    });
    await openCard('102');
    await fireEvent.press(screen.getByRole('radio', { name: 'Do not disturb' }));
    // The portal has the Room in; the phone is still waiting for its answer. The pick shows already, and the group is read only.
    await waitFor(() => expect(server.applied('POST /housekeeping/visits/in')).toHaveLength(1));
    expect(screen.getByRole('radio', { name: 'Do not disturb' }).props.accessibilityState).toMatchObject({ checked: true, disabled: true });
    expect(screen.getByRole('radio', { name: 'Double lock' }).props.accessibilityState).toMatchObject({ checked: false, disabled: true });
    expect(screen.getByRole('button', { name: 'One more Bath towel' }).props.accessibilityState).toMatchObject({ disabled: true });

    // Tapped again (the same chip and another one) before the answer: nothing more is sent.
    await fireEvent.press(screen.getByRole('radio', { name: 'Do not disturb' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Double lock' }));
    await act(async () => {
      hold.release();
    });
    await waitFor(() => expect(server.applied('POST /housekeeping/visits/save')).toHaveLength(1));
    expect(await screen.findByTestId('hk-room-102-status')).toHaveTextContent('Do not disturb');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    expect(server.requests('POST /housekeeping/visits/save')).toHaveLength(1);
    expect(server.requests('POST /housekeeping/visits/in')).toHaveLength(1);
    expect(server.requests('POST /housekeeping/visits/save')[0].body).toMatchObject({ dnd: true, double_lock: false });
    // Nothing was refused: the room was saved, and no banner says otherwise.
    expect(getRejections()).toEqual([]);
    expect(screen.queryByText('Room 102 was not changed')).toBeNull();
  });

  it('Refused zeroes the counters and leaves the card open; tapping it again takes it back', async () => {
    const { server } = await openHk(<MyRoomsScreen />, {
      portal: { visits: { '101:morning': rawVisit({ id: 1, room_no: '101', counters: { bath_towel: 2 } }) } },
    });
    await openCard('101');
    await fireEvent.press(screen.getByRole('radio', { name: 'Refused' }));
    await waitFor(() => expect(server.applied('POST /housekeeping/visits/autosave')).toHaveLength(1));
    expect(server.requests('POST /housekeeping/visits/autosave')[0].body).toMatchObject({ visit_id: 1, refused_items: true, bath_towel: 0 });
    expect(await screen.findByTestId('hk-room-101-status')).toHaveTextContent('Refused');
    // The sheet is still open for what the guest asked for.
    expect(screen.getByRole('button', { name: 'One more Bath towel' }).props.accessibilityState).toMatchObject({ disabled: false });

    await fireEvent.press(screen.getByRole('radio', { name: 'Refused' }));
    await waitFor(() => expect(server.applied('POST /housekeeping/visits/autosave')).toHaveLength(2));
    expect(server.requests('POST /housekeeping/visits/autosave')[1].body).toMatchObject({ visit_id: 1, refused_items: false });
    expect(await screen.findByTestId('hk-room-101-status')).toHaveTextContent('In progress');
  });
});

describe('the counters and the autosave', () => {
  it('shows each tap at once and sends ONE autosave of the whole sheet 700 ms after the last change', async () => {
    const { server } = await openHk(<MyRoomsScreen />, { portal: { visits: { '101:morning': rawVisit({ id: 1, room_no: '101' }) } } });
    await openCard('101');

    await fireEvent.press(screen.getByRole('button', { name: 'One more Bath towel' }));
    await fireEvent.press(screen.getByRole('button', { name: 'One more Bath towel' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Beddings changed' }));
    // At once on screen, nothing sent yet.
    expect(screen.getByTestId('hk-stepper-bath_towel')).toBeTruthy();
    expect(screen.getByText('Linen and towels (3)')).toBeTruthy();
    expect(server.requests('POST /housekeeping/visits/autosave')).toHaveLength(0);

    await waitFor(() => expect(server.applied('POST /housekeeping/visits/autosave')).toHaveLength(1));
    expect(server.requests('POST /housekeeping/visits/autosave')[0].body).toMatchObject({
      visit_id: 1,
      queued: false,
      bath_towel: 2,
      hand_towel: 0,
      water_bottle: 0,
      beddings_change: true,
    });
    // The server's visit is in the card now and shows the same.
    expect(await screen.findByText('Linen and towels (3)')).toBeTruthy();
  });

  it('keeps the counters read only until Room in, and tells the person how to start', async () => {
    await openHk(<MyRoomsScreen />);
    await openCard('101');
    expect(screen.getByText('Tap Room in to start counting.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'One more Bath towel' }).props.accessibilityState).toMatchObject({ disabled: true });
  });
});

describe('a change stays with the service it was made for', () => {
  // Room 101 has a visit in each service, and both services can be worked. Fresh for every test: the stand-in portal changes what it holds.
  const bothOpen = service({ evening_open: true, slots: { morning: { open: true, reason: null }, evening: { open: true, reason: null } } });
  const visits = () => ({
    '101:morning': rawVisit({ id: 1, room_no: '101' }),
    '101:evening': rawVisit({ id: 2, room_no: '101', slot: 'evening' }),
  });
  const AUTOSAVE = 'POST /housekeeping/visits/autosave';

  it('sends a change to the morning visit even when the person switches to Evening inside the 700 ms', async () => {
    const { server, portal } = await openHk(<MyRoomsScreen />, { portal: { visits: visits() } });
    await openCard('101');
    await fireEvent.press(screen.getByRole('button', { name: 'One more Bath towel' }));
    expect(screen.getByText('Linen and towels (1)')).toBeTruthy();
    // Inside the 700 ms: the evening card shows its own sheet, not the morning change.
    await fireEvent.press(screen.getByRole('radio', { name: 'Evening' }));
    expect(screen.queryByText('Linen and towels (1)')).toBeNull();

    // The autosave goes to the visit it was made for: by the morning visit's id, never by the evening service.
    await waitFor(() => expect(server.applied(AUTOSAVE)).toHaveLength(1));
    const body = server.requests(AUTOSAVE)[0].body as Record<string, unknown>;
    expect(body).toMatchObject({ visit_id: 1, bath_towel: 1 });
    expect(body).not.toHaveProperty('slot');
    expect(body).not.toHaveProperty('room_no');
    expect(JSON.stringify(body)).not.toContain('evening');
    expect(portal.visits['101:morning']).toMatchObject({ form: { bath_towel: 1 } });
    expect(portal.visits['101:evening']).toMatchObject({ form: { bath_towel: 0 } });
  });

  it('sends the changes of both services, each to its own visit, when they are made inside the 700 ms', async () => {
    const { server } = await openHk(<MyRoomsScreen />, { portal: { service: bothOpen, visits: visits() } });
    await openCard('101');
    await fireEvent.press(screen.getByRole('button', { name: 'One more Bath towel' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Evening' }));
    await fireEvent.press(screen.getByRole('button', { name: 'One more Bath towel' }));

    await waitFor(() => expect(server.applied(AUTOSAVE)).toHaveLength(2));
    const sent = server.requests(AUTOSAVE).map((request) => request.body as Record<string, unknown>);
    expect(sent).toEqual([expect.objectContaining({ visit_id: 1, bath_towel: 1 }), expect.objectContaining({ visit_id: 2, bath_towel: 1 })]);
  });

  it('does not drop a change still waiting when Done is tapped on the other service', async () => {
    const { server } = await openHk(<MyRoomsScreen />, { portal: { service: bothOpen, visits: visits() } });
    await openCard('101');
    await fireEvent.press(screen.getByRole('button', { name: 'One more Bath towel' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Evening' }));
    await fireEvent.press(await screen.findByTestId('hk-done'));

    await waitFor(() => expect(server.applied('POST /housekeeping/visits/save')).toHaveLength(1));
    expect(server.requests(AUTOSAVE)).toHaveLength(1);
    expect(server.requests(AUTOSAVE)[0].body).toMatchObject({ visit_id: 1, bath_towel: 1 });
    expect(server.requests('POST /housekeeping/visits/save')[0].body).toMatchObject({ visit_id: 2, bath_towel: 0 });
  });
});

describe('counters tapped while a write is on its way', () => {
  const AUTOSAVE = 'POST /housekeeping/visits/autosave';
  const more = () => screen.getByRole('button', { name: 'One more Bath towel' });

  /** The morning visit of room 101 as the cache holds it: the server's own, never a write on its way. */
  const cachedVisit = (app: Opened['app']) => {
    const page = app.client.getQueryData(roomsKey(null)) as { data: RoomsData } | undefined;
    return page?.data.rooms.find((room) => room.room_no === '101')?.visits.morning ?? null;
  };

  it('keeps the counters tapped while the Refused sheet is unanswered: they never drop back, and two are sent', async () => {
    let hold!: { release: () => void };
    const { server } = await openHk(<MyRoomsScreen />, {
      portal: { visits: { '101:morning': rawVisit({ id: 1, room_no: '101' }) } },
      customize: (s) => {
        hold = holdNextAnswer(s, AUTOSAVE);
      },
    });
    await openCard('101');
    await fireEvent.press(screen.getByRole('radio', { name: 'Refused' }));
    // The portal has the Refused sheet; the phone is still waiting for its answer, and the counters are open again.
    await waitFor(() => expect(server.applied(AUTOSAVE)).toHaveLength(1));
    expect(more().props.accessibilityState).toMatchObject({ disabled: false });

    await fireEvent.press(more());
    await fireEvent.press(more());
    expect(screen.getByText('Linen and towels (2)')).toBeTruthy();

    await act(async () => {
      hold.release();
    });
    // The answer of the Refused sheet must not wipe them: both towels stay on the card until the next autosave has gone out.
    for (let i = 0; i < 4; i += 1) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 100));
      });
      expect(screen.getByText('Linen and towels (2)')).toBeTruthy();
    }
    await waitFor(() => expect(server.applied(AUTOSAVE)).toHaveLength(2));
    expect(server.requests(AUTOSAVE)[1].body).toMatchObject({ visit_id: 1, refused_items: true, bath_towel: 2 });
  });

  it('counts a tap made just after the Refused sheet was answered on from the ones tapped before it', async () => {
    let hold!: { release: () => void };
    const { app, server } = await openHk(<MyRoomsScreen />, {
      portal: { visits: { '101:morning': rawVisit({ id: 1, room_no: '101' }) } },
      customize: (s) => {
        hold = holdNextAnswer(s, AUTOSAVE);
      },
    });
    await openCard('101');
    await fireEvent.press(screen.getByRole('radio', { name: 'Refused' }));
    await waitFor(() => expect(server.applied(AUTOSAVE)).toHaveLength(1));
    await fireEvent.press(more());
    await fireEvent.press(more());
    expect(screen.getByText('Linen and towels (2)')).toBeTruthy();

    // The answer lands while the autosave of the two towels still waits for its 700 ms.
    await act(async () => {
      hold.release();
    });
    await waitFor(() => expect(cachedVisit(app)?.refused_items).toBe(true));
    await fireEvent.press(more());
    expect(screen.getByText('Linen and towels (3)')).toBeTruthy();

    await waitFor(() => expect(server.applied(AUTOSAVE)).toHaveLength(2));
    expect(server.requests(AUTOSAVE)[1].body).toMatchObject({ visit_id: 1, bath_towel: 3 });
  });
});

describe('the notes', () => {
  it('shows the thread of the room: notes from the TV board with their author and time, and where a guest moved from', async () => {
    await openHk(<MyRoomsScreen />, {
      portal: { notes: { '101': [rawNote('portal-1', 'Allergic to feathers, no down pillows'), rawNote('tv-2', 'Guest moved from the water villa', { authorName: 'TV board', authorRole: 'admin', movedFrom: '205' })] } },
    });
    await openCard('101');
    expect(await screen.findByText('Allergic to feathers, no down pillows')).toBeTruthy();
    expect(screen.getByText('Moved from 205')).toBeTruthy();
    expect(screen.getByText('Notes (2)')).toBeTruthy();
  });

  it('adds a note: posted at once with queued false, the thread takes the server\'s, and the sheet closes', async () => {
    const { server } = await openHk(<MyRoomsScreen />);
    await openCard('101');
    await fireEvent.press(await screen.findByTestId('hk-notes-add'));
    await fireEvent.changeText(await screen.findByLabelText('New note for this room'), 'Extra pillows asked for');
    await fireEvent.press(screen.getByRole('button', { name: 'Add note' }));

    await waitFor(() => expect(server.applied('POST /housekeeping/notes')).toHaveLength(1));
    expect(server.requests('POST /housekeeping/notes')[0].body).toMatchObject({ room_no: '101', body: 'Extra pillows asked for', note_date: TEST_DATE, queued: false });
    expect(await screen.findByText('Extra pillows asked for')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('hk-add-note')).toBeNull());
  });

  it('shows the server\'s sentence under the note field for the guest-name rule, and keeps the words', async () => {
    const { server } = await openHk(<MyRoomsScreen />);
    await openCard('101');
    await fireEvent.press(await screen.findByTestId('hk-notes-add'));
    await fireEvent.changeText(await screen.findByLabelText('New note for this room'), 'Mr Test wants a cot');
    await fireEvent.press(screen.getByRole('button', { name: 'Add note' }));

    expect(await screen.findByText(GUEST_NAME_SENTENCE)).toBeTruthy();
    expect(screen.getByDisplayValue('Mr Test wants a cot')).toBeTruthy();
    expect(server.requests('POST /housekeeping/notes').map((request) => request.status)).toEqual([422]);
    // Changing the words and sending again works.
    await fireEvent.changeText(screen.getByLabelText('New note for this room'), 'A cot was asked for');
    await fireEvent.press(screen.getByRole('button', { name: 'Add note' }));
    await waitFor(() => expect(server.requests('POST /housekeeping/notes').map((request) => request.status)).toEqual([422, 201]));
    expect(await screen.findByText('A cot was asked for')).toBeTruthy();
  });

  it('refuses a note of only spaces before it is sent', async () => {
    const { server } = await openHk(<MyRoomsScreen />);
    await openCard('101');
    await fireEvent.press(await screen.findByTestId('hk-notes-add'));
    await fireEvent.changeText(await screen.findByLabelText('New note for this room'), '    ');
    expect(screen.getByRole('button', { name: 'Add note' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(server.requests('POST /housekeeping/notes')).toHaveLength(0);
  });
});

describe('opened from a log reminder', () => {
  const remind = { slot: 'morning', rooms: ['102'], cutoff: '17:00', closed: false };

  it('shows the reminder banner and outlines the rooms the server lists', async () => {
    const { server } = await openHk(<MyRoomsScreen remind="morning" />, { portal: { remind } });
    expect(await screen.findByTestId('hk-reminder')).toBeTruthy();
    expect(screen.getByText('Morning log reminder')).toBeTruthy();
    expect(screen.getByText('1 room is still to log by 17:00. It is outlined below.')).toBeTruthy();
    expect(server.requests('GET /housekeeping/rooms')[0].query).toMatchObject({ remind: 'morning' });
    expect(screen.getByTestId('hk-room-102').props.style).toEqual(expect.arrayContaining([expect.objectContaining({ borderWidth: 2 })]));
    expect(screen.getByTestId('hk-room-101').props.style).toEqual(expect.arrayContaining([expect.objectContaining({ borderWidth: 0 })]));
    expect(screen.getByTestId('hk-room-102-head').props.accessibilityLabel).toMatch(/^Room 102, To do, still to log./);
    expect(screen.getByText('Still to log')).toBeTruthy();
  });

  it('takes a room off the reminder as soon as its service is Done, with no read in between (Y-APP-07)', async () => {
    const { server } = await openHk(<MyRoomsScreen remind="morning" />, {
      portal: { remind: { ...remind, rooms: ['101', '102'] }, visits: { '101:morning': rawVisit({ id: 1, room_no: '101', state: 'completed', out_at: `${TEST_DATE}T09:30:00+05:00` }) } },
    });
    // The server listed 101 and 102 when it was read; 101 is Done already (its attendant finished it meanwhile): only 102 is still to log.
    expect(await screen.findByText('1 room is still to log by 17:00. It is outlined below.')).toBeTruthy();
    expect(screen.getByTestId('hk-room-101').props.style).toEqual(expect.arrayContaining([expect.objectContaining({ borderWidth: 0 })]));
    expect(screen.getByTestId('hk-room-102').props.style).toEqual(expect.arrayContaining([expect.objectContaining({ borderWidth: 2 })]));

    // Room 102 is logged and Done on this phone: the banner follows the card.
    await openCard('102');
    await fireEvent.press(screen.getByTestId('hk-io-in'));
    await waitFor(() => expect(server.applied('POST /housekeeping/visits/in')).toHaveLength(1));
    await fireEvent.press(screen.getByTestId('hk-done'));
    expect(await screen.findByText('Every room is logged for the morning service.')).toBeTruthy();
    expect(screen.getByTestId('hk-room-102').props.style).toEqual(expect.arrayContaining([expect.objectContaining({ borderWidth: 0 })]));
    expect(screen.queryByText('Still to log')).toBeNull();
  });

  it('says so when the log has closed', async () => {
    await openHk(<MyRoomsScreen remind="morning" />, { portal: { remind: { ...remind, closed: true } } });
    expect(await screen.findByText('The morning log closed at 17:00.')).toBeTruthy();
  });

  it('shows no banner without a reminder, and asks the portal for none', async () => {
    const { server } = await openHk(<MyRoomsScreen />);
    await screen.findByTestId('hk-list');
    expect(screen.queryByTestId('hk-reminder')).toBeNull();
    expect(server.requests('GET /housekeeping/rooms')[0].query).not.toHaveProperty('remind');
  });
});

describe('refreshing', () => {
  it('reads the notes of an open card every minute, and only while a card is open', async () => {
    const spy = jest.spyOn(globalThis, 'setInterval');
    await openHk(<MyRoomsScreen />);
    await screen.findByTestId('hk-list');
    expect(spy.mock.calls.filter(([, ms]) => ms === 60_000)).toHaveLength(0);
    await openCard('101');
    await waitFor(() => expect(spy.mock.calls.filter(([, ms]) => ms === 60_000).length).toBeGreaterThanOrEqual(1));
    // No timer of the module asks for the rooms: they are read on a notice and on focus.
    expect(spy.mock.calls.filter(([, ms]) => ms === 30_000)).toHaveLength(0);
  });

  it('reads the rooms again when a notice about a visit arrives', async () => {
    const { app, server } = await openHk(<MyRoomsScreen />);
    await screen.findByTestId('hk-list');
    expect(server.requests('GET /housekeeping/rooms')).toHaveLength(1);
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: ['hk', 'rooms'], refetchType: 'active' });
    });
    await waitFor(() => expect(server.requests('GET /housekeeping/rooms')).toHaveLength(2));
  });
});

describe('a refused change', () => {
  it('says a validation refusal in the server\'s words (a room you cannot open any more)', async () => {
    const { server } = await openHk(<MyRoomsScreen />, { customize: (s) => s.post('/housekeeping/visits/in', validationFailed({}, 'Morning service closed at 17:00.'), { idempotency: 'required' }) });
    await openCard('101');
    await fireEvent.press(screen.getByTestId('hk-io-in'));
    expect(await screen.findByText('Morning service closed at 17:00.')).toBeTruthy();
    expect(screen.getByText('Room 101 was not changed')).toBeTruthy();
    // Rolled back: the card is as the server has it.
    await waitFor(() => expect(screen.getByTestId('hk-room-101-status')).toHaveTextContent('To do'));
    await waitFor(() => expect(server.requests('GET /housekeeping/rooms').length).toBeGreaterThanOrEqual(2));
  });
});
