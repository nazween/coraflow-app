/**
 * /m/hk/admin/attendants (acceptance 3 and 7): the team with their rooms; the two reminder cards with their switch and their recipients;
 * the WhatsApp gateway state read from the gateway route with its label; the recipients chosen only from the people the server offers;
 * a question before the WhatsApp recipients change; the server's message after a save; and the 422 for a recipient the server refuses.
 */
import React from 'react';
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { invalidateForNotice } from '@/lib/query';

import { hkNoticeKeys } from '../../keys';
import { AttendantsScreen } from '../screens/AttendantsScreen';
import { attendantsJson, gatewayJson, rolloverCard, PEOPLE } from '../testing/fixtures';
import { LOG_SAVED, ROLLOVER_SAVED } from '../testing/portal';
import { openAdmin, quietNativeBits } from '../testing/open';
import { GATEWAY_FRESH_MS } from '../hooks';

configure({ asyncUtilTimeout: 6000 });

const TEAM = 'GET /housekeeping/admin/attendants';
const GATEWAY = 'GET /housekeeping/admin/reminders/gateway';

beforeEach(() => {
  resetNetMonitor();
  quietNativeBits();
});
afterEach(() => {
  jest.restoreAllMocks();
});

/** Opens the recipients of a card, ticks the people by their staff id, and presses Done. */
async function choose(card: 'rollover' | 'log', staffIds: string[]) {
  await fireEvent.press(screen.getByTestId(`hk-admin-${card}-change`));
  await screen.findByTestId(`hk-admin-${card}-picker`);
  for (const staffId of staffIds) await fireEvent.press(await screen.findByTestId(`hk-admin-${card}-picker-row-${staffId}`));
  await fireEvent.press(screen.getByTestId(`hk-admin-${card}-picker-done`));
  await waitFor(() => expect(screen.queryByTestId(`hk-admin-${card}-picker`)).toBeNull());
}

describe('<AttendantsScreen />', () => {
  it('lists the attendants with their rooms', async () => {
    const { server } = await openAdmin(<AttendantsScreen />);
    expect(server.requests(TEAM)).toHaveLength(1);
    const row = await screen.findByTestId('hk-admin-attendant-TEST0021');
    expect(within(row).getByText('Test Attendant One')).toBeTruthy();
    expect(within(row).getByText(/Rooms 101, 103/)).toBeTruthy();
    expect(within(row).getByText(/Block A/)).toBeTruthy();
    expect(within(screen.getByTestId('hk-admin-attendant-TEST0023')).getByText(/^Minibar attendant · No rooms assigned/)).toBeTruthy();
  });

  it('asks the gateway route for its state and shows the label with a Connected pill', async () => {
    const { server } = await openAdmin(<AttendantsScreen />);
    const gateway = await screen.findByTestId('hk-admin-gateway');
    expect(server.requests(GATEWAY)).toHaveLength(1);
    expect(within(gateway).getByText('WhatsApp gateway: connected')).toBeTruthy();
    expect(within(gateway).getByText('Connected')).toBeTruthy();
  });

  it('shows Not connected with the server note under it', async () => {
    await openAdmin(<AttendantsScreen />, {
      portal: { gateway: gatewayJson({ state: 'not_connected', label: 'WhatsApp gateway: not connected', note: 'WhatsApp is switched off in the portal settings.' }) },
    });
    const gateway = await screen.findByTestId('hk-admin-gateway');
    expect(within(gateway).getByText('Not connected')).toBeTruthy();
    expect(screen.getByText('WhatsApp is switched off in the portal settings.')).toBeTruthy();
  });

  it('shows Unknown for a state the app does not know', async () => {
    await openAdmin(<AttendantsScreen />, { portal: { gateway: gatewayJson({ state: 'restarting', label: 'WhatsApp gateway: restarting' }) } });
    const gateway = await screen.findByTestId('hk-admin-gateway');
    expect(within(gateway).getByText('Unknown')).toBeTruthy();
    expect(within(gateway).getByText('WhatsApp gateway: restarting')).toBeTruthy();
  });

  it('asks the gateway once: visit notices do not ask again inside five minutes', async () => {
    const { app, server } = await openAdmin(<AttendantsScreen />);
    await screen.findByTestId('hk-admin-gateway');
    const notice = hkNoticeKeys({ module: 'hk', entity: 'visit', id: 501, action: 'checked_in', version: 1 });
    await act(async () => {
      await invalidateForNotice(app.client, notice);
      await invalidateForNotice(app.client, notice);
    });
    await app.flush();
    // The team answer is read again with every notice, as on every admin board; the gateway is not.
    expect(server.requests(TEAM).length).toBeGreaterThan(1);
    expect(server.requests(GATEWAY)).toHaveLength(1);
  });

  it('counts the five minutes from the last real ask, so a notice after them asks the gateway again', async () => {
    const { app, server } = await openAdmin(<AttendantsScreen />);
    await screen.findByTestId('hk-admin-gateway');
    // A clock the test moves by hand: a notice must not be able to stretch the five minutes by coming often.
    const start = Date.now();
    const clock = jest.spyOn(Date, 'now').mockImplementation(() => start);
    const notice = hkNoticeKeys({ module: 'hk', entity: 'visit', id: 501, action: 'checked_in', version: 1 });
    const aNotice = async () => {
      await act(async () => {
        await invalidateForNotice(app.client, notice);
      });
      await app.flush();
    };

    // Two notices inside the five minutes: the answer stands and nothing is asked, also though the second one re-read the cache.
    clock.mockImplementation(() => start + 2 * 60_000);
    await aNotice();
    clock.mockImplementation(() => start + 4 * 60_000);
    await aNotice();
    expect(server.requests(TEAM).length).toBeGreaterThan(2);
    expect(server.requests(GATEWAY)).toHaveLength(1);

    // One minute later the gateway was last asked five minutes ago: this notice asks again, as the website does.
    clock.mockImplementation(() => start + GATEWAY_FRESH_MS + 1);
    await aNotice();
    await waitFor(() => expect(server.requests(GATEWAY)).toHaveLength(2));
    // The new answer starts its own five minutes.
    await aNotice();
    expect(server.requests(GATEWAY)).toHaveLength(2);
  });

  it('offers only the people the server offers, and finds them by name', async () => {
    await openAdmin(<AttendantsScreen />);
    await fireEvent.press(screen.getByTestId('hk-admin-rollover-change'));
    await screen.findByTestId('hk-admin-rollover-picker');
    expect(await screen.findByTestId('hk-admin-rollover-picker-row-TEST0011')).toBeTruthy();
    expect(screen.getByTestId('hk-admin-rollover-picker-row-TEST0012')).toBeTruthy();
    expect(screen.getByTestId('hk-admin-rollover-picker-row-TEST0031')).toBeTruthy();
    // An attendant is never offered.
    expect(screen.queryByTestId('hk-admin-rollover-picker-row-TEST0021')).toBeNull();

    await fireEvent.changeText(screen.getByTestId('hk-admin-rollover-picker-search'), 'two');
    // The search runs after a short pause; the rows then come back from the server's list, filtered.
    await waitFor(() => expect(screen.queryByTestId('hk-admin-rollover-picker-row-TEST0011')).toBeNull());
    expect(await screen.findByTestId('hk-admin-rollover-picker-row-TEST0012')).toBeTruthy();
    expect(screen.queryByTestId('hk-admin-rollover-picker-row-TEST0031')).toBeNull();
  });

  it('asks before the WhatsApp recipients change, then saves and shows the server message', async () => {
    const { portal } = await openAdmin(<AttendantsScreen />);
    await screen.findByText('Rollover reminder by WhatsApp');
    expect(screen.getByRole('button', { name: 'Save reminder' })).toBeDisabled();

    await choose('rollover', ['TEST0011']);
    expect(screen.getByTestId('hk-admin-rollover-person-TEST0011')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Save reminder' }));
    expect(await screen.findByText('Change who gets the WhatsApp reminder?')).toBeTruthy();
    expect(portal.saved.reminders).toHaveLength(0);
    await fireEvent.press(await screen.findByRole('button', { name: 'Save' }));

    await waitFor(() => expect(portal.saved.reminders).toEqual([{ enabled: false, user_ids: [PEOPLE.admin.id] }]));
    expect(await screen.findByText(ROLLOVER_SAVED)).toBeTruthy();
  });

  it('saves the switch alone without a question', async () => {
    const { portal } = await openAdmin(<AttendantsScreen />);
    await screen.findByTestId('hk-admin-rollover-switch');
    expect(screen.getByRole('switch', { name: 'Send the reminder' })).not.toBeChecked();
    await fireEvent.press(screen.getByRole('switch', { name: 'Send the reminder' }));
    expect(screen.getByRole('switch', { name: 'Send the reminder' })).toBeChecked();
    // On, with nobody chosen: the card says what that means.
    expect(screen.getByText(/switched on but nobody is chosen/)).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Save reminder' }));
    await waitFor(() => expect(portal.saved.reminders).toEqual([{ enabled: true, user_ids: [] }]));
    expect(screen.queryByText('Change who gets the WhatsApp reminder?')).toBeNull();
  });

  it('cancelling the question saves nothing', async () => {
    const { portal } = await openAdmin(<AttendantsScreen />);
    await screen.findByText('Rollover reminder by WhatsApp');
    await choose('rollover', ['TEST0011']);
    await fireEvent.press(screen.getByRole('button', { name: 'Save reminder' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText('Change who gets the WhatsApp reminder?')).toBeNull());
    expect(portal.saved.reminders).toHaveLength(0);
  });

  it('shows the 422 for a recipient the server refuses, and nothing is saved', async () => {
    const { portal } = await openAdmin(<AttendantsScreen />, { portal: { accepts: { reminders: [PEOPLE.portalAdmin.id], log: [PEOPLE.admin.id] } } });
    await screen.findByText('Rollover reminder by WhatsApp');
    await choose('rollover', ['TEST0011', 'TEST0031']);
    await fireEvent.press(screen.getByRole('button', { name: 'Save reminder' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Save' }));

    const refused = await screen.findByTestId('hk-admin-rollover-refused');
    expect(within(refused).getByText('Test Admin One')).toBeTruthy();
    expect(within(refused).getByText('Choose recipients from the list.')).toBeTruthy();
    expect(portal.saved.reminders).toHaveLength(0);
    expect(screen.queryByText(ROLLOVER_SAVED)).toBeNull();
    // The card says it once, itself: no toast with the same refusal over it.
    expect(screen.queryByTestId('toast', { includeHiddenElements: true })).toBeNull();
  });

  it('says when a chosen person has no phone number', async () => {
    await openAdmin(<AttendantsScreen />, { customize: (server) => server.get('/housekeeping/admin/attendants', attendantsJson({ reminder_card: rolloverCard({ enabled: true, recipients: [PEOPLE.adminTwo] }) })) });
    const person = await screen.findByTestId('hk-admin-rollover-person-TEST0012');
    expect(within(person).getByText(/^Housekeeping Admin · No phone number$/)).toBeTruthy();
    expect(screen.getByText(/A chosen person with no phone number is skipped/)).toBeTruthy();
  });

  it('saves the log reminders: the switch and the whole list of recipients', async () => {
    const { portal } = await openAdmin(<AttendantsScreen />);
    await screen.findByText('Log reminders by notification');
    expect(screen.getByTestId('hk-admin-log-person-TEST0011')).toBeTruthy();
    expect(screen.getByText(/Morning · reminder 16:00 · closes 17:00/)).toBeTruthy();

    await fireEvent.press(screen.getByRole('switch', { name: 'Send the reminders' }));
    await choose('log', ['TEST0012']);
    await fireEvent.press(screen.getByRole('button', { name: 'Save log reminders' }));

    await waitFor(() => expect(portal.saved.log).toEqual([{ log_enabled: false, log_user_ids: [PEOPLE.admin.id, PEOPLE.adminTwo.id] }]));
    expect(await screen.findByText(LOG_SAVED)).toBeTruthy();
  });

  it('is online only: offline, both Save buttons are off and say why, and no reminder save is sent', async () => {
    const { app, server, portal } = await openAdmin(<AttendantsScreen />);
    await screen.findByTestId('hk-admin-rollover-switch');
    // Both cards have a change in hand, so online each Save would be on.
    await fireEvent.press(screen.getByTestId('hk-admin-rollover-switch'));
    await fireEvent.press(screen.getByTestId('hk-admin-log-switch'));
    await app.setOnline(false);

    const save = screen.getByRole('button', { name: 'Save reminder' });
    const saveLog = screen.getByRole('button', { name: 'Save log reminders' });
    expect(save).toBeDisabled();
    expect(saveLog).toBeDisabled();
    expect(screen.getByTestId('hk-admin-rollover-offline')).toBeTruthy();
    expect(screen.getByTestId('hk-admin-log-offline')).toBeTruthy();
    expect(screen.getAllByText('Saving these settings needs a connection.')).toHaveLength(2);

    await fireEvent.press(save);
    await fireEvent.press(saveLog);
    await app.flush();
    // Nothing was sent, and no toast had to say so.
    expect(server.requests('PUT /housekeeping/admin/reminders')).toHaveLength(0);
    expect(server.requests('PUT /housekeeping/admin/log-reminders')).toHaveLength(0);
    expect(portal.saved.reminders).toHaveLength(0);
    expect(portal.saved.log).toHaveLength(0);
    expect(screen.queryByTestId('toast', { includeHiddenElements: true })).toBeNull();

    // Back online the changes are still in hand and can be saved.
    await app.setOnline(true);
    expect(screen.getByRole('button', { name: 'Save reminder' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Save log reminders' })).toBeEnabled();
    expect(screen.queryByTestId('hk-admin-rollover-offline')).toBeNull();
    expect(screen.queryByTestId('hk-admin-log-offline')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Save log reminders' }));
    await waitFor(() => expect(portal.saved.log).toHaveLength(1));
  });

  it('a card the website would not show is left out', async () => {
    await openAdmin(<AttendantsScreen />, { customize: (server) => server.get('/housekeeping/admin/attendants', attendantsJson({ reminder_card: null })) });
    await screen.findByText('Log reminders by notification');
    expect(screen.queryByText('Rollover reminder by WhatsApp')).toBeNull();
    expect(screen.queryByTestId('hk-admin-gateway')).toBeNull();
  });

  it('shows the forbidden state without hk.admin', async () => {
    const { server } = await openAdmin(<AttendantsScreen />, { caps: ['hk.access', 'hk.menu', 'hk.attendant'], settle: false });
    expect(screen.getByTestId('hk-admin-forbidden')).toBeTruthy();
    expect(screen.queryByText('Rollover reminder by WhatsApp')).toBeNull();
    expect(server.requests(/housekeeping/)).toHaveLength(0);
  });
});
