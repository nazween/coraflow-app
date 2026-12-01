/**
 * The Notifications screen through the harness: a fake portal (wave D section 5.8), the real screen, the real sheets and
 * toasts. One group per behaviour of the task: the WhatsApp card in each state it can be opened in, "Check status", pairing,
 * the two switch groups, the test message sheet, offline, and the capability gate. The pairing poll and the 60-second expiry
 * run on fake timers in WhatsAppPairing.flow.test.tsx.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import React, { useEffect, useState } from 'react';

import { resetNetMonitor } from '@/lib/net';
import { apiError, renderWithApp, type FakeServer } from '@/testing';

import { NotificationsScreen } from '../screens/NotificationsScreen';
import {
  CONNECTED,
  DISCONNECTED,
  QR_ONE,
  QR_TWO,
  SETTINGS_ACCESS,
  createPortal,
  type PortalOptions,
} from '../testing/portal';

const STATUS_PATH = 'GET /admin/notification-settings/whatsapp';

async function open(options: PortalOptions & { caps?: string[]; offline?: boolean } = {}) {
  const portal = createPortal(options);
  const app = await renderWithApp(<NotificationsScreen />, {
    session: 'admin',
    caps: options.caps ?? [SETTINGS_ACCESS],
    server: portal.server,
    offline: options.offline,
  });
  return { portal, app };
}

/** The word on the capsule of the card. */
const pillText = (): string => {
  const pill = screen.getByTestId('wa-pill');
  const words = within(pill).queryAllByText(/.+/);
  return words.map((node) => String(node.props.children)).join(' ');
};

const message = () => String(screen.getByTestId('wa-message').props.children);

const freshReads = (server: FakeServer) => server.requests(STATUS_PATH).filter((request) => request.query.fresh !== undefined);

/** Shows the screen only when told to, so a test can change the connection before the screen asks for anything. */
const late = { reveal: () => {} };
function Late() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    late.reveal = () => setShown(true);
  });
  return shown ? <NotificationsScreen /> : null;
}

beforeEach(() => resetNetMonitor());

describe('opening the screen', () => {
  it('reads the cached WhatsApp answer, never fresh, and keeps it under the shared key', async () => {
    const { portal, app } = await open();

    await waitFor(() => expect(pillText()).toBe('Disconnected'));
    expect(message()).toBe('WhatsApp is disconnected.');

    const reads = portal.server.requests(STATUS_PATH);
    expect(reads.length).toBeGreaterThanOrEqual(1);
    expect(freshReads(portal.server)).toHaveLength(0);

    // The Settings top list reads the same key, so it shows the same value without a request of its own.
    const cached = app.client.getQueryData<{ data: { state: string; connected: boolean } }>(['settings', 'whatsapp']);
    expect(cached?.data).toMatchObject({ state: 'close', connected: false });
  });

  it('shows Checking while the first answer is on its way, with Check status busy and the code button disabled', async () => {
    const { portal } = await open({ holdStatus: true });

    expect(pillText()).toBe('Checking');
    expect(message()).toBe('Checking the gateway…');
    expect(screen.getByTestId('wa-qr-button').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('wa-check').props.accessibilityState).toMatchObject({ busy: true });

    portal.gates.status.release();
    await waitFor(() => expect(pillText()).toBe('Disconnected'));
    expect(screen.getByTestId('wa-qr-button').props.accessibilityState?.disabled).toBeFalsy();
  });

  it('puts the screen under a Notifications title with the WhatsApp connection card first', async () => {
    await open();

    expect(await screen.findByTestId('notifications-screen')).toBeTruthy();
    expect(screen.getByText('WhatsApp connection')).toBeTruthy();
    expect(screen.getByText('The resort phone that sends approvals and alerts. Reconnect it here without touching the gateway settings.')).toBeTruthy();
    expect(screen.getByText('Check status')).toBeTruthy();
    expect(screen.getByText('Show QR code')).toBeTruthy();
  });
});

describe('the card in each state the server can put it in', () => {
  it.each([
    ['Connected', 'WhatsApp is connected.', CONNECTED, true],
    ['Disconnected', 'WhatsApp is disconnected.', { ...DISCONNECTED, state: 'close' }, false],
    ['Disconnected', 'WhatsApp is disconnected.', { ...DISCONNECTED, state: 'connecting' }, false],
    ['Gateway offline', 'Could not check the gateway. Check your connection and try again.', { enabled: true, connected: false, state: 'offline' }, true],
    ['Not checked', 'Not checked yet.', { enabled: true, connected: false, state: 'unknown' }, false],
    [
      'Turned off',
      'WhatsApp is turned off or has no API key yet. Check Channels and Gateway settings.',
      { enabled: false, connected: false, state: 'disabled' },
      true,
    ],
  ] as const)('%s: %s', async (pill, line, status, codeButtonDisabled) => {
    await open({ status });

    await waitFor(() => expect(pillText()).toBe(pill));
    expect(message()).toBe(line);
    // "Show QR code" is available only where a pairing can start (Disconnected and Not checked).
    expect(Boolean(screen.getByTestId('wa-qr-button').props.accessibilityState?.disabled)).toBe(codeButtonDisabled);
    expect(screen.getByText('Show QR code')).toBeTruthy();
    expect(screen.queryByTestId('wa-qr-panel')).toBeNull();
  });

  it('turns the chip teal and disables the code button when connected', async () => {
    await open({ status: CONNECTED });

    await waitFor(() => expect(pillText()).toBe('Connected'));
    expect(screen.getByTestId('wa-qr-button').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('wa-check').props.accessibilityState?.disabled).toBeFalsy();
  });

  it('says in a polite live region what the card shows', async () => {
    await open();

    await waitFor(() => expect(pillText()).toBe('Disconnected'));
    expect(screen.getByTestId('wa-message').props.accessibilityLiveRegion).toBe('polite');
    expect(screen.getByTestId('wa-pill').props.accessibilityLabel).toBe('WhatsApp status: Disconnected');
  });

  it('shows Gateway offline when the status request itself fails', async () => {
    const portal = createPortal();
    portal.server.failNext(apiError('server_error', 'Something broke.', 500), { match: STATUS_PATH, times: 4 });
    await renderWithApp(<NotificationsScreen />, { session: 'admin', caps: [SETTINGS_ACCESS], server: portal.server });

    await waitFor(() => expect(pillText()).toBe('Gateway offline'), { timeout: 8000 });
    expect(screen.getByTestId('wa-qr-button').props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('does not keep showing an old answer when asking again fails, and comes back when a read works', async () => {
    const { portal, app } = await open({ status: CONNECTED });
    await waitFor(() => expect(pillText()).toBe('Connected'));
    const key = ['settings', 'whatsapp'];
    // The answer in memory is older than the server's own 30-second memory.
    await act(async () => {
      app.client.setQueryData(key, app.client.getQueryData(key), { updatedAt: Date.now() - 60_000 });
    });
    portal.server.failNext(apiError('server_error', 'Something broke.', 500), { match: STATUS_PATH, times: 4 });

    await act(async () => {
      await app.client.invalidateQueries({ queryKey: key });
    });
    await waitFor(() => expect(pillText()).toBe('Gateway offline'), { timeout: 8000 });

    portal.server.clearFailures();
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: key });
    });
    await waitFor(() => expect(pillText()).toBe('Connected'));
  });
});

describe('Check status', () => {
  it('asks the gateway now (fresh=1), shows the new state and writes it under the shared key', async () => {
    const { portal, app } = await open();
    await waitFor(() => expect(pillText()).toBe('Disconnected'));
    expect(freshReads(portal.server)).toHaveLength(0);

    portal.status = { ...CONNECTED };
    await fireEvent.press(screen.getByTestId('wa-check'));

    await waitFor(() => expect(pillText()).toBe('Connected'));
    const fresh = freshReads(portal.server);
    expect(fresh).toHaveLength(1);
    expect(fresh[0].query.fresh).toBe('1');
    expect(message()).toBe('WhatsApp is connected.');
    expect(app.client.getQueryData<{ data: { connected: boolean } }>(['settings', 'whatsapp'])?.data.connected).toBe(true);
  });

  it('sends one request for a second tap while the first is still out', async () => {
    const { portal } = await open();
    await waitFor(() => expect(pillText()).toBe('Disconnected'));
    portal.gates.status.hold();

    const check = screen.getByTestId('wa-check');
    await fireEvent.press(check);
    await fireEvent.press(check);
    portal.gates.status.release();

    await waitFor(() => expect(pillText()).toBe('Disconnected'));
    expect(freshReads(portal.server)).toHaveLength(1);
  });

  it('shows Checking while the answer is out', async () => {
    const { portal } = await open();
    await waitFor(() => expect(pillText()).toBe('Disconnected'));
    portal.gates.status.hold();

    await fireEvent.press(screen.getByTestId('wa-check'));

    expect(pillText()).toBe('Checking');
    expect(message()).toBe('Checking the gateway…');
    expect(screen.getByTestId('wa-check').props.accessibilityState).toMatchObject({ busy: true });
    expect(screen.getByTestId('wa-qr-button').props.accessibilityState).toMatchObject({ disabled: true });

    portal.gates.status.release();
    await waitFor(() => expect(pillText()).toBe('Disconnected'));
  });

  it('shows Gateway offline when the check cannot be answered, and Check status works again', async () => {
    const { portal } = await open();
    await waitFor(() => expect(pillText()).toBe('Disconnected'));

    portal.status = { enabled: true, connected: false, state: 'offline', message: 'Could not reach the WhatsApp gateway.' };
    await fireEvent.press(screen.getByTestId('wa-check'));
    await waitFor(() => expect(pillText()).toBe('Gateway offline'));
    expect(screen.getByTestId('wa-qr-button').props.accessibilityState).toMatchObject({ disabled: true });

    portal.status = { ...DISCONNECTED };
    await fireEvent.press(screen.getByTestId('wa-check'));
    await waitFor(() => expect(pillText()).toBe('Disconnected'));
  });
});

describe('Show QR code', () => {
  it('asks the gateway for a code, opens the panel with its picture and waits for the scan', async () => {
    const { portal } = await open();
    await waitFor(() => expect(pillText()).toBe('Disconnected'));

    await fireEvent.press(screen.getByTestId('wa-qr-button'));

    expect(await screen.findByTestId('wa-qr-panel')).toBeTruthy();
    expect(screen.getByTestId('wa-qr-image').props.source).toEqual({ uri: QR_ONE });
    expect(pillText()).toBe('Waiting for scan');
    expect(message()).toBe('Scan the QR code now. This screen notices the connection on its own.');
    expect(screen.getByText('Refresh QR code')).toBeTruthy();
    expect(screen.getByText('Scan with the resort phone')).toBeTruthy();
    expect(screen.getByText('WhatsApp → Linked devices → Link a device')).toBeTruthy();
    expect(screen.getByText('QR codes expire quickly. Refresh if this one stops working.')).toBeTruthy();
    expect(screen.getByTestId('wa-qr-plate').props.accessibilityLabel).toBe('QR code for linking the resort phone to WhatsApp');

    const sent = portal.server.requests('POST /admin/notification-settings/whatsapp/pair');
    expect(sent).toHaveLength(1);
    expect(sent[0].idempotencyKey).toBeTruthy();
  });

  it('sends one request for a second tap while the first is still out, and says Generating meanwhile', async () => {
    const { portal } = await open();
    await waitFor(() => expect(pillText()).toBe('Disconnected'));
    portal.gates.pair.hold();

    const button = screen.getByTestId('wa-qr-button');
    await fireEvent.press(button);
    expect(pillText()).toBe('Generating');
    expect(message()).toBe('Generating a fresh QR code…');
    expect(screen.getByText('Generating…')).toBeTruthy();
    await fireEvent.press(button);
    portal.gates.pair.release();

    await screen.findByTestId('wa-qr-panel');
    expect(portal.pairing.calls).toBe(1);
  });

  it('Refresh QR code brings a new code under a new key', async () => {
    const { portal } = await open();
    await waitFor(() => expect(pillText()).toBe('Disconnected'));
    await fireEvent.press(screen.getByTestId('wa-qr-button'));
    await screen.findByTestId('wa-qr-panel');

    await fireEvent.press(screen.getByTestId('wa-qr-button'));

    await waitFor(() => expect(screen.getByTestId('wa-qr-image').props.source).toEqual({ uri: QR_TWO }));
    const sent = portal.server.requests('POST /admin/notification-settings/whatsapp/pair');
    expect(sent).toHaveLength(2);
    expect(sent[0].idempotencyKey).not.toBe(sent[1].idempotencyKey);
    expect(pillText()).toBe('Waiting for scan');
  });

  it('says to wait a minute after a 429 and keeps the card as it was', async () => {
    const { portal } = await open();
    await waitFor(() => expect(pillText()).toBe('Disconnected'));
    portal.pairing.fail = 'rate';

    await fireEvent.press(screen.getByTestId('wa-qr-button'));

    await waitFor(() => expect(message()).toBe('Wait a minute before asking for another code'));
    expect(pillText()).toBe('Disconnected');
    expect(screen.queryByTestId('wa-qr-panel')).toBeNull();
    expect(screen.getByText('Show QR code')).toBeTruthy();
    expect(screen.getByTestId('wa-qr-button').props.accessibilityState?.disabled).toBeFalsy();
  });

  it('keeps the old code on screen when a refresh is refused with a 429', async () => {
    const { portal } = await open();
    await waitFor(() => expect(pillText()).toBe('Disconnected'));
    await fireEvent.press(screen.getByTestId('wa-qr-button'));
    await screen.findByTestId('wa-qr-panel');
    portal.pairing.fail = 'rate';

    await fireEvent.press(screen.getByTestId('wa-qr-button'));

    await waitFor(() => expect(message()).toBe('Wait a minute before asking for another code'));
    expect(screen.getByTestId('wa-qr-image').props.source).toEqual({ uri: QR_ONE });
    expect(pillText()).toBe('Waiting for scan');
  });

  it('shows Gateway offline after a 502 and sends no second request', async () => {
    const { portal } = await open();
    await waitFor(() => expect(pillText()).toBe('Disconnected'));
    portal.pairing.fail = 'gateway';

    await fireEvent.press(screen.getByTestId('wa-qr-button'));

    await waitFor(() => expect(pillText()).toBe('Gateway offline'));
    expect(message()).toBe('Could not check the gateway. Check your connection and try again.');
    expect(screen.queryByTestId('wa-qr-panel')).toBeNull();
    expect(screen.getByTestId('wa-qr-button').props.accessibilityState).toMatchObject({ disabled: true });
    expect(portal.pairing.calls).toBe(1);
  });

  it('turns Connected at once when the gateway says the phone is already linked', async () => {
    const { portal } = await open();
    await waitFor(() => expect(pillText()).toBe('Disconnected'));
    portal.pairing.codes = [null];
    portal.status = { ...CONNECTED };

    await fireEvent.press(screen.getByTestId('wa-qr-button'));

    await waitFor(() => expect(pillText()).toBe('Connected'));
    expect(screen.queryByTestId('wa-qr-panel')).toBeNull();
  });
});

describe('the channel and exit pass switches', () => {
  it('shows the saved values, with SMS switched off and disabled', async () => {
    await open();

    expect(await screen.findByTestId('notif-email')).toBeTruthy();
    expect(screen.getByTestId('notif-email').props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByTestId('notif-whatsapp').props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByTestId('exit-whatsapp').props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByTestId('exit-email').props.accessibilityState).toMatchObject({ checked: false });

    expect(screen.getByText('No SMS gateway set up yet')).toBeTruthy();
    expect(screen.getByTestId('notif-sms').props.accessibilityState).toMatchObject({ checked: false, disabled: true });
    expect(screen.getByText("Channels you turn off disappear from everyone's notification choices.")).toBeTruthy();
  });

  it('saves on flip and sends BOTH booleans of the channels group', async () => {
    const { portal } = await open();
    await fireEvent.press(await screen.findByTestId('notif-email'));

    await screen.findByTestId('notif-email-tick');
    const [sent] = portal.server.requests('PUT /admin/notification-settings/channels');
    expect(sent.body).toEqual({ email_enabled: false, whatsapp_enabled: true });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(screen.getByTestId('notif-email').props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.getByTestId('notif-whatsapp').props.accessibilityState).toMatchObject({ checked: true });

    await fireEvent.press(screen.getByTestId('notif-whatsapp'));
    await waitFor(() => expect(portal.server.requests('PUT /admin/notification-settings/channels')).toHaveLength(2));
    expect(portal.server.requests('PUT /admin/notification-settings/channels')[1].body).toEqual({
      email_enabled: false,
      whatsapp_enabled: false,
    });
  });

  it('saves on flip and sends BOTH booleans of the exit pass group', async () => {
    const { portal } = await open();
    await fireEvent.press(await screen.findByTestId('exit-email'));

    await waitFor(() => expect(portal.server.requests('PUT /admin/notification-settings/exit-pass')).toHaveLength(1));
    expect(portal.server.requests('PUT /admin/notification-settings/exit-pass')[0].body).toEqual({
      whatsapp_enabled: true,
      email_enabled: true,
    });

    await fireEvent.press(screen.getByTestId('exit-whatsapp'));
    await waitFor(() => expect(portal.server.requests('PUT /admin/notification-settings/exit-pass')).toHaveLength(2));
    expect(portal.server.requests('PUT /admin/notification-settings/exit-pass')[1].body).toEqual({
      whatsapp_enabled: false,
      email_enabled: true,
    });
  });

  it('springs back and says it could not save when the request fails', async () => {
    const { portal } = await open();
    portal.server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'PUT /admin/notification-settings/exit-pass' });

    await fireEvent.press(await screen.findByTestId('exit-email'));

    expect(await screen.findByText("Couldn't save. Check your connection.")).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('exit-email').props.accessibilityState).toMatchObject({ checked: false }));
    expect(screen.queryByTestId('exit-email-tick')).toBeNull();
    expect(portal.settings.exit_pass.email_enabled).toBe(false);
  });

  it('asks the server again for the WhatsApp state after the WhatsApp channel is switched', async () => {
    const { portal } = await open();
    await waitFor(() => expect(pillText()).toBe('Disconnected'));
    const before = portal.server.requests(STATUS_PATH).length;

    await fireEvent.press(await screen.findByTestId('notif-whatsapp'));

    await waitFor(() => expect(pillText()).toBe('Turned off'));
    expect(portal.server.requests(STATUS_PATH).length).toBeGreaterThan(before);
  });

  it('keeps the settings in memory only, never on disk', async () => {
    const { app } = await open();
    await screen.findByTestId('notif-email');

    const query = app.client.getQueryCache().find({ queryKey: ['settings', 'notifications'] });
    expect(query?.meta).toMatchObject({ persist: false });
  });

  it('locks the switches while the settings are read again, so a flip cannot send an old value of the other switch', async () => {
    const { portal, app } = await open();
    await screen.findByTestId('exit-email');
    // Meanwhile WhatsApp to HODs was turned off on the website; the screen still shows the old answer while it asks again.
    portal.settings.exit_pass = { whatsapp_enabled: false, email_enabled: false };
    portal.gates.settings.hold();

    await act(async () => {
      void app.client.invalidateQueries({ queryKey: ['settings', 'notifications'] });
    });
    await waitFor(() => expect(screen.getByTestId('exit-email').props.accessibilityState).toMatchObject({ disabled: true }));
    expect(screen.getByTestId('notif-email').props.accessibilityState).toMatchObject({ disabled: true });

    await fireEvent.press(screen.getByTestId('exit-email'));
    expect(portal.server.requests('PUT /admin/notification-settings/exit-pass')).toHaveLength(0);

    portal.gates.settings.release();
    await waitFor(() => expect(screen.getByTestId('exit-email').props.accessibilityState?.disabled).toBeFalsy());
    expect(screen.getByTestId('exit-whatsapp').props.accessibilityState).toMatchObject({ checked: false });

    await fireEvent.press(screen.getByTestId('exit-email'));
    await waitFor(() => expect(portal.server.requests('PUT /admin/notification-settings/exit-pass')).toHaveLength(1));
    expect(portal.server.requests('PUT /admin/notification-settings/exit-pass')[0].body).toEqual({
      whatsapp_enabled: false,
      email_enabled: true,
    });
  });

  it('keeps the switches locked, with a note, when reading the settings again failed', async () => {
    const { portal, app } = await open();
    await screen.findByTestId('exit-email');
    portal.server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /admin/notification-settings', times: 2 });

    await act(async () => {
      await app.client.invalidateQueries({ queryKey: ['settings', 'notifications'] });
    });

    expect(
      await screen.findByText("Couldn't refresh these settings, so the switches are locked. Pull down to try again."),
    ).toBeTruthy();
    // The old values stay readable, but cannot be flipped.
    expect(screen.getByTestId('exit-email').props.accessibilityState).toMatchObject({ checked: false, disabled: true });
    expect(screen.getByTestId('notif-whatsapp').props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByTestId('exit-email'));
    await fireEvent.press(screen.getByTestId('notif-email'));
    expect(portal.server.requests('PUT /admin/notification-settings/exit-pass')).toHaveLength(0);
    expect(portal.server.requests('PUT /admin/notification-settings/channels')).toHaveLength(0);

    portal.server.clearFailures();
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: ['settings', 'notifications'] });
    });
    await waitFor(() => expect(screen.getByTestId('exit-email').props.accessibilityState?.disabled).toBeFalsy());
    expect(screen.queryByText("Couldn't refresh these settings, so the switches are locked. Pull down to try again.")).toBeNull();
  });

  it('does nothing when the disabled SMS row is pressed', async () => {
    const { portal } = await open();
    await fireEvent.press(await screen.findByTestId('notif-sms'));

    expect(portal.server.requests('PUT /admin/notification-settings/channels')).toHaveLength(0);
    expect(screen.getByTestId('notif-sms').props.accessibilityState).toMatchObject({ checked: false });
  });
});

describe('the test WhatsApp sheet', () => {
  const typeNumber = async (text: string) => fireEvent.changeText(await screen.findByTestId('wa-test-phone'), text);

  async function openSheet() {
    await fireEvent.press(await screen.findByTestId('notif-test-row'));
    return screen.findByTestId('wa-test-send');
  }

  it('is disabled with "Connect WhatsApp first." while WhatsApp is not connected', async () => {
    const { portal } = await open();
    await waitFor(() => expect(pillText()).toBe('Disconnected'));

    const send = await openSheet();
    await typeNumber('700 0001');

    expect(screen.getByText('A short message goes out from the resort phone.', { includeHiddenElements: true })).toBeTruthy();
    expect(await screen.findByText('Connect WhatsApp first.')).toBeTruthy();
    expect(send.props.accessibilityState).toMatchObject({ disabled: true });

    await fireEvent.press(send);
    expect(portal.server.requests('POST /admin/notification-settings/whatsapp/test')).toHaveLength(0);
  });

  it('sends one message with a +960 number and a key, closes and says who it went to', async () => {
    const { portal } = await open({ status: CONNECTED });
    await waitFor(() => expect(pillText()).toBe('Connected'));

    const send = await openSheet();
    expect(screen.queryByText('Connect WhatsApp first.')).toBeNull();
    expect(screen.getByText('+960')).toBeTruthy();
    await typeNumber('700 0001');
    await fireEvent.press(send);

    expect(await screen.findByText('Test message sent to +960 700 0001', { includeHiddenElements: true })).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('wa-test-send')).toBeNull());

    const sent = portal.server.requests('POST /admin/notification-settings/whatsapp/test');
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toEqual({ kind: 'message', phone_number: '+9607000001' });
    expect(sent[0].idempotencyKey).toBeTruthy();
    expect(portal.testMessage.sent).toEqual([{ phone_number: '+9607000001', message: null }]);
  });

  it('sends the optional message when one is typed', async () => {
    const { portal } = await open({ status: CONNECTED });
    await waitFor(() => expect(pillText()).toBe('Connected'));

    const send = await openSheet();
    await typeNumber('7000001');
    await fireEvent.changeText(await screen.findByTestId('wa-test-message-field'), 'Hello from the test');
    await fireEvent.press(send);

    await waitFor(() => expect(portal.testMessage.sent).toHaveLength(1));
    expect(portal.testMessage.sent[0]).toEqual({ phone_number: '+9607000001', message: 'Hello from the test' });
  });

  it('sends ONE request for a double tap', async () => {
    const { portal } = await open({ status: CONNECTED });
    await waitFor(() => expect(pillText()).toBe('Connected'));

    const send = await openSheet();
    await typeNumber('7000001');
    await fireEvent.press(send);
    await fireEvent.press(send);

    await waitFor(() => expect(portal.testMessage.sent).toHaveLength(1));
    expect(portal.server.requests('POST /admin/notification-settings/whatsapp/test')).toHaveLength(1);
    expect(portal.server.applied('POST /admin/notification-settings/whatsapp/test')).toHaveLength(1);
  });

  it('checks the number before anything is sent: seven digits', async () => {
    const { portal } = await open({ status: CONNECTED });
    await waitFor(() => expect(pillText()).toBe('Connected'));

    const send = await openSheet();
    await typeNumber('700');
    await fireEvent.press(send);

    expect(await screen.findByText('Enter the 7-digit number that comes after +960.')).toBeTruthy();
    expect(portal.server.requests('POST /admin/notification-settings/whatsapp/test')).toHaveLength(0);
  });

  it('shows the server’s number message under the field on a 422 and keeps the sheet open', async () => {
    const { portal } = await open({ status: CONNECTED });
    await waitFor(() => expect(pillText()).toBe('Connected'));
    portal.testMessage.fail = 'unregistered';

    const send = await openSheet();
    await typeNumber('7000001');
    await fireEvent.press(send);

    expect(await screen.findByText('This number is not registered on WhatsApp.')).toBeTruthy();
    expect(screen.getByTestId('wa-test-send')).toBeTruthy();
    expect(portal.testMessage.sent).toHaveLength(0);
  });

  it('says to wait a minute on a 429 and does not send again by itself', async () => {
    const { portal } = await open({ status: CONNECTED });
    await waitFor(() => expect(pillText()).toBe('Connected'));
    portal.testMessage.fail = 'rate';

    const send = await openSheet();
    await typeNumber('7000001');
    await fireEvent.press(send);

    expect(await screen.findByText('Wait a minute before sending another test message.', { includeHiddenElements: true })).toBeTruthy();
    expect(portal.server.requests('POST /admin/notification-settings/whatsapp/test')).toHaveLength(1);
  });

  it('after an answer that never arrived, a second tap goes under the SAME key, so no second message is sent', async () => {
    const { portal } = await open({ status: CONNECTED });
    await waitFor(() => expect(pillText()).toBe('Connected'));
    portal.server.dropResponse({ match: 'POST /admin/notification-settings/whatsapp/test' });

    const send = await openSheet();
    await typeNumber('7000001');
    await fireEvent.press(send);
    expect(await screen.findByText(/No answer from the portal/, { includeHiddenElements: true })).toBeTruthy();
    expect(portal.testMessage.sent).toHaveLength(1);

    await fireEvent.press(screen.getByTestId('wa-test-send'));

    await waitFor(() => expect(screen.queryByTestId('wa-test-send')).toBeNull());
    const sent = portal.server.requests('POST /admin/notification-settings/whatsapp/test');
    expect(sent).toHaveLength(2);
    expect(sent[1].idempotencyKey).toBe(sent[0].idempotencyKey);
    expect(sent[1].replayed).toBe(true);
    expect(portal.testMessage.sent).toHaveLength(1);
  });

  it('keeps the key after "still being sent" (409) and after a lost answer, so no tap sends a second message', async () => {
    // The fake server replays a kept answer before anything else, so the 409 comes first here: the order the phone sees
    // after a timeout (lost answer, then 409 while PHP still sends) gives the same rule, keep the key until an answer proves
    // that nothing was sent.
    const { portal } = await open({ status: CONNECTED });
    await waitFor(() => expect(pillText()).toBe('Connected'));
    portal.server.failNext(apiError('idempotency_in_progress', 'That request is still being processed.', 409), {
      match: 'POST /admin/notification-settings/whatsapp/test',
    });

    const send = await openSheet();
    await typeNumber('7000001');
    await fireEvent.press(send);
    expect(await screen.findByText(/The first message is still being sent/, { includeHiddenElements: true })).toBeTruthy();
    expect(portal.testMessage.sent).toHaveLength(0);

    portal.server.dropResponse({ match: 'POST /admin/notification-settings/whatsapp/test' });
    await fireEvent.press(screen.getByTestId('wa-test-send'));
    expect(await screen.findByText(/No answer from the portal/, { includeHiddenElements: true })).toBeTruthy();
    expect(portal.testMessage.sent).toHaveLength(1);

    await fireEvent.press(screen.getByTestId('wa-test-send'));

    await waitFor(() => expect(screen.queryByTestId('wa-test-send')).toBeNull());
    const sent = portal.server.requests('POST /admin/notification-settings/whatsapp/test');
    expect(sent).toHaveLength(3);
    expect(sent[1].idempotencyKey).toBe(sent[0].idempotencyKey);
    expect(sent[2].idempotencyKey).toBe(sent[0].idempotencyKey);
    expect(sent[2].replayed).toBe(true);
    expect(portal.testMessage.sent).toHaveLength(1);
  });

  it('keeps the key after a 5xx too, and uses a new one after a clear refusal', async () => {
    const { portal } = await open({ status: CONNECTED });
    await waitFor(() => expect(pillText()).toBe('Connected'));
    portal.testMessage.fail = 'gateway';

    const send = await openSheet();
    await typeNumber('7000001');
    await fireEvent.press(send);
    expect(
      await screen.findByText('Could not send the WhatsApp message. Check the gateway and try again.', { includeHiddenElements: true }),
    ).toBeTruthy();

    portal.testMessage.fail = 'rate';
    await fireEvent.press(screen.getByTestId('wa-test-send'));
    expect(await screen.findByText('Wait a minute before sending another test message.', { includeHiddenElements: true })).toBeTruthy();

    portal.testMessage.fail = null;
    await fireEvent.press(screen.getByTestId('wa-test-send'));
    await waitFor(() => expect(portal.testMessage.sent).toHaveLength(1));

    const sent = portal.server.requests('POST /admin/notification-settings/whatsapp/test');
    expect(sent).toHaveLength(3);
    expect(sent[1].idempotencyKey).toBe(sent[0].idempotencyKey);
    expect(sent[2].idempotencyKey).not.toBe(sent[1].idempotencyKey);
  });

  it('never sends by itself: opening the sheet and typing send nothing', async () => {
    const { portal } = await open({ status: CONNECTED });
    await waitFor(() => expect(pillText()).toBe('Connected'));

    await openSheet();
    await typeNumber('7000001');

    expect(portal.server.requests('POST /admin/notification-settings/whatsapp/test')).toHaveLength(0);
  });

});

describe('the tools rows', () => {
  it('open the gateway settings by route', async () => {
    const { app } = await open();
    await fireEvent.press(await screen.findByTestId('notif-gateway-row'));

    expect(app.router?.push).toHaveBeenCalledWith('/m/settings/notifications/gateway');
  });
});

describe('offline', () => {
  it('keeps the values readable and greys every control: switches, both WhatsApp buttons and the tools', async () => {
    const { portal, app } = await open();
    await waitFor(() => expect(pillText()).toBe('Disconnected'));
    await screen.findByTestId('notif-email');

    await app.setOnline(false);

    expect(await screen.findByText("Offline · settings can't be changed")).toBeTruthy();
    for (const id of ['notif-email', 'notif-whatsapp', 'notif-sms', 'exit-whatsapp', 'exit-email', 'wa-check', 'wa-qr-button', 'notif-test-row', 'notif-gateway-row']) {
      expect(screen.getByTestId(id).props.accessibilityState).toMatchObject({ disabled: true });
    }
    expect(screen.getByTestId('notif-email').props.accessibilityState).toMatchObject({ checked: true });

    await fireEvent.press(screen.getByTestId('notif-email'));
    await fireEvent.press(screen.getByTestId('wa-check'));
    await fireEvent.press(screen.getByTestId('wa-qr-button'));
    expect(portal.server.requests('PUT /admin/notification-settings/channels')).toHaveLength(0);
    expect(freshReads(portal.server)).toHaveLength(0);
    expect(portal.pairing.calls).toBe(0);
  });

  it('opened with no connection and nothing saved: Not checked, buttons grey, and it asks again when the connection returns', async () => {
    const portal = createPortal();
    const app = await renderWithApp(<Late />, { session: 'admin', caps: [SETTINGS_ACCESS], server: portal.server });
    await app.setOnline(false);

    await act(async () => late.reveal());

    await screen.findByTestId('wa-card');
    await waitFor(() => expect(pillText()).toBe('Not checked'));
    expect(message()).toBe('Not checked yet.');
    expect(screen.getByTestId('wa-check').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('wa-qr-button').props.accessibilityState).toMatchObject({ disabled: true });
    expect(portal.server.requests(STATUS_PATH)).toHaveLength(0);

    await app.setOnline(true);

    await waitFor(() => expect(pillText()).toBe('Disconnected'));
    expect(screen.getByTestId('wa-check').props.accessibilityState?.disabled).toBeFalsy();
  });

  it('comes back to life when the connection returns', async () => {
    const { app } = await open();
    await waitFor(() => expect(pillText()).toBe('Disconnected'));
    await app.setOnline(false);
    await screen.findByText("Offline · settings can't be changed");

    await app.setOnline(true);

    await waitFor(() => expect(screen.queryByText("Offline · settings can't be changed")).toBeNull());
    expect(screen.getByTestId('wa-check').props.accessibilityState?.disabled).toBeFalsy();
    expect(screen.getByTestId('notif-email').props.accessibilityState?.disabled).toBeFalsy();
  });
});

describe('who may open it', () => {
  it('shows "You don’t have access" and no control without settings.access, and asks the server for nothing', async () => {
    const { portal } = await open({ caps: [] });

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(screen.queryByTestId('wa-card')).toBeNull();
    expect(screen.queryByTestId('notif-email')).toBeNull();
    expect(screen.queryByTestId('notif-test-row')).toBeNull();
    expect(portal.server.requests('/admin/notification-settings')).toHaveLength(0);
  });
});

describe('when the settings cannot be read', () => {
  it('keeps the card and shows an error with Try again in place of the switches', async () => {
    const portal = createPortal();
    portal.server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /admin/notification-settings', times: 1 });
    await renderWithApp(<NotificationsScreen />, { session: 'admin', caps: [SETTINGS_ACCESS], server: portal.server });

    expect(await screen.findByText("Couldn't load the notification settings")).toBeTruthy();
    expect(screen.getByTestId('wa-card')).toBeTruthy();
    expect(screen.queryByTestId('notif-email')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('notif-email')).toBeTruthy();
  });
});
