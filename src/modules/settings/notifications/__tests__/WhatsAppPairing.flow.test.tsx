/**
 * The pairing flow of the WhatsApp card on FAKE TIMERS: while the QR code is on screen the status is asked every 5 seconds
 * with fresh=1 and the card turns Connected by itself; after 60 seconds without a scan the code is marked expired and the
 * button reads "Refresh QR code"; nothing is asked when no code is shown, when the person leaves, or when the phone is offline.
 *
 * The screen is the real one inside the real providers, as in NotificationsScreen.flow.test.tsx. The fake server answers
 * without any delay of its own, so advancing the clock is all it takes to play a minute.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import React, { useEffect, useState } from 'react';

import { resetNetMonitor } from '@/lib/net';
import { apiError, renderWithApp, type FakeServer } from '@/testing';

import { NotificationsScreen } from '../screens/NotificationsScreen';
import { CONNECTED, DISCONNECTED, QR_ONE, QR_TWO, SETTINGS_ACCESS, createPortal } from '../testing/portal';
import { QR_LIFETIME_MS, QR_POLL_GRACE_MS, QR_POLL_MS, RATE_LIMIT_NOTICE } from '../waState';

const STATUS_PATH = 'GET /admin/notification-settings/whatsapp';

const pillText = (): string =>
  within(screen.getByTestId('wa-pill'))
    .queryAllByText(/.+/)
    .map((node) => String(node.props.children))
    .join(' ');

const message = () => String(screen.getByTestId('wa-message').props.children);
const freshReads = (server: FakeServer) => server.requests(STATUS_PATH).filter((request) => request.query.fresh !== undefined);

/** Plays `ms` of the clock, letting the requests it starts finish. */
async function advance(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

/** The screen, which the test can take away again (leaving the screen), without unmounting the whole app by hand. */
const door = { leave: () => {} };
function Leavable() {
  const [here, setHere] = useState(true);
  useEffect(() => {
    door.leave = () => setHere(false);
  });
  return here ? <NotificationsScreen /> : null;
}

async function openWithCode() {
  const portal = createPortal();
  const app = await renderWithApp(<Leavable />, { session: 'admin', caps: [SETTINGS_ACCESS], server: portal.server });
  await waitFor(() => expect(pillText()).toBe('Disconnected'));
  await fireEvent.press(screen.getByTestId('wa-qr-button'));
  await screen.findByTestId('wa-qr-panel');
  expect(pillText()).toBe('Waiting for scan');
  return { portal, app };
}

beforeEach(() => {
  resetNetMonitor();
  // The clock is the test's alone: nothing moves it but `advance`, and the testing library's own waiting.
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('the timings of the plan', () => {
  it('ask every 5 seconds and let a code live for 60', () => {
    expect(QR_POLL_MS).toBe(5000);
    expect(QR_LIFETIME_MS).toBe(60_000);
  });
});

describe('while the QR code is shown', () => {
  it('asks the status every 5 seconds with fresh=1, and keeps waiting while the phone is not linked', async () => {
    const { portal } = await openWithCode();
    expect(freshReads(portal.server)).toHaveLength(0);

    await advance(QR_POLL_MS - 100);
    expect(freshReads(portal.server)).toHaveLength(0);

    await advance(100);
    expect(freshReads(portal.server)).toHaveLength(1);
    expect(freshReads(portal.server)[0].query.fresh).toBe('1');

    await advance(QR_POLL_MS);
    await advance(QR_POLL_MS);
    expect(freshReads(portal.server)).toHaveLength(3);
    expect(pillText()).toBe('Waiting for scan');
    expect(screen.getByTestId('wa-qr-panel')).toBeTruthy();
  });

  it('turns Connected by itself when the phone is scanned, folds the panel, says so, and stops asking', async () => {
    const { portal } = await openWithCode();
    await advance(QR_POLL_MS);
    expect(pillText()).toBe('Waiting for scan');

    // The resort phone scans the code.
    portal.status = { ...CONNECTED };
    await advance(QR_POLL_MS);

    await waitFor(() => expect(pillText()).toBe('Connected'));
    expect(message()).toBe('WhatsApp is connected.');
    expect(screen.queryByTestId('wa-qr-panel')).toBeNull();
    expect(await screen.findByText('WhatsApp connected')).toBeTruthy();
    expect(screen.getByTestId('wa-qr-button').props.accessibilityState).toMatchObject({ disabled: true });

    const asked = freshReads(portal.server).length;
    await advance(QR_POLL_MS * 4);
    expect(freshReads(portal.server)).toHaveLength(asked);
  });

  it('writes what the poll learns under the shared key, so the Settings top list shows it too', async () => {
    const { portal, app } = await openWithCode();
    portal.status = { ...CONNECTED };

    await advance(QR_POLL_MS);

    await waitFor(() => expect(pillText()).toBe('Connected'));
    expect(app.client.getQueryData<{ data: { connected: boolean; state: string } }>(['settings', 'whatsapp'])?.data).toMatchObject({
      connected: true,
      state: 'open',
    });
  });

  it('does not lose the code when one poll fails: the next beat asks again', async () => {
    const { portal } = await openWithCode();
    portal.server.failNext(apiError('server_error', 'Something broke.', 500), { match: STATUS_PATH, times: 1 });

    await advance(QR_POLL_MS);
    expect(pillText()).toBe('Waiting for scan');
    expect(screen.getByTestId('wa-qr-panel')).toBeTruthy();

    portal.status = { ...CONNECTED };
    await advance(QR_POLL_MS);
    await waitFor(() => expect(pillText()).toBe('Connected'));
  });

  it('does not drop the code when the poll hears "gateway offline" (it is only waiting)', async () => {
    const { portal } = await openWithCode();
    portal.status = { enabled: true, connected: false, state: 'offline', message: 'Could not reach the WhatsApp gateway.' };

    await advance(QR_POLL_MS);

    expect(pillText()).toBe('Waiting for scan');
    expect(screen.getByTestId('wa-qr-panel')).toBeTruthy();
  });

  it('stops asking when the person leaves the screen', async () => {
    const { portal } = await openWithCode();
    await advance(QR_POLL_MS);
    const asked = freshReads(portal.server).length;
    expect(asked).toBe(1);

    await act(async () => door.leave());
    await advance(QR_POLL_MS * 4);

    expect(freshReads(portal.server)).toHaveLength(asked);
  });

  it('does not ask while the phone is offline, and asks again when it is back', async () => {
    const { portal, app } = await openWithCode();
    await app.setOnline(false);

    await advance(QR_POLL_MS * 3);
    expect(freshReads(portal.server)).toHaveLength(0);

    await app.setOnline(true);
    await advance(QR_POLL_MS);
    expect(freshReads(portal.server).length).toBeGreaterThanOrEqual(1);
  });
});

describe('the rate limit on Refresh QR code', () => {
  it('keeps saying to wait while the poll goes on, and lets go after a minute', async () => {
    const { portal } = await openWithCode();
    portal.pairing.fail = 'rate';

    await fireEvent.press(screen.getByTestId('wa-qr-button'));
    await waitFor(() => expect(message()).toBe(RATE_LIMIT_NOTICE));
    expect(pillText()).toBe('Waiting for scan');

    const asked = freshReads(portal.server).length;
    await advance(QR_POLL_MS);
    expect(freshReads(portal.server).length).toBeGreaterThan(asked);
    expect(message()).toBe(RATE_LIMIT_NOTICE);

    await advance(QR_POLL_MS * 2);
    expect(message()).toBe(RATE_LIMIT_NOTICE);

    // After a minute the state's own line is back (by then the code has expired).
    await advance(QR_LIFETIME_MS);
    await waitFor(() => expect(message()).toBe('This QR code has expired. Refresh it to get a new one.'));
  });
});

describe('when nothing is shown', () => {
  it('never asks fresh=1 by itself: not while the screen is open, not while Disconnected, not after a minute', async () => {
    const portal = createPortal();
    await renderWithApp(<NotificationsScreen />, { session: 'admin', caps: [SETTINGS_ACCESS], server: portal.server });
    await waitFor(() => expect(pillText()).toBe('Disconnected'));

    await advance(QR_LIFETIME_MS * 2);

    expect(freshReads(portal.server)).toHaveLength(0);
    expect(portal.pairing.calls).toBe(0);
    expect(portal.testMessage.sent).toHaveLength(0);
  });
});

describe('expiry', () => {
  it('marks the code expired after 60 seconds without a scan, fades it, and offers Refresh QR code', async () => {
    const { portal } = await openWithCode();

    await advance(QR_LIFETIME_MS - 1_000);
    expect(pillText()).toBe('Waiting for scan');

    await advance(1_000);

    await waitFor(() => expect(pillText()).toBe('Expired'));
    expect(message()).toBe('This QR code has expired. Refresh it to get a new one.');
    expect(screen.getByText('Refresh QR code')).toBeTruthy();
    expect(screen.getByTestId('wa-qr-image').props.style).toMatchObject({ opacity: 0.25 });
    expect(screen.getByTestId('wa-qr-plate').props.accessibilityLabel).toBe('QR code for linking the resort phone to WhatsApp, expired');
    expect(screen.getByTestId('wa-qr-button').props.accessibilityState?.disabled).toBeFalsy();
    // The picture stays, so the person sees what expired.
    expect(screen.getByTestId('wa-qr-image').props.source).toEqual({ uri: QR_ONE });
    expect(portal.pairing.calls).toBe(1);
  });

  it('stays expired when a poll says "not connected yet"', async () => {
    const { portal } = await openWithCode();
    portal.status = { ...DISCONNECTED, state: 'connecting' };

    await advance(QR_LIFETIME_MS + QR_POLL_MS);

    expect(pillText()).toBe('Expired');
  });

  it('still turns Connected when the phone links just after the code expired (within the grace of two beats)', async () => {
    expect(QR_POLL_GRACE_MS).toBe(2 * QR_POLL_MS);
    const { portal } = await openWithCode();
    await advance(QR_LIFETIME_MS);
    await waitFor(() => expect(pillText()).toBe('Expired'));

    await advance(QR_POLL_MS);
    expect(pillText()).toBe('Expired');
    portal.status = { ...CONNECTED };
    await advance(QR_POLL_MS);

    await waitFor(() => expect(pillText()).toBe('Connected'));
    expect(screen.queryByTestId('wa-qr-panel')).toBeNull();
  });

  it('stops asking a short grace after the code expired, and starts again with Refresh QR code', async () => {
    const { portal } = await openWithCode();
    await advance(QR_LIFETIME_MS + QR_POLL_GRACE_MS);
    await waitFor(() => expect(pillText()).toBe('Expired'));
    // One beat every 5 seconds through the minute and the two beats of grace.
    const asked = freshReads(portal.server).length;
    expect(asked).toBe((QR_LIFETIME_MS + QR_POLL_GRACE_MS) / QR_POLL_MS);

    await advance(QR_POLL_MS * 12);
    expect(freshReads(portal.server)).toHaveLength(asked);
    expect(pillText()).toBe('Expired');

    await fireEvent.press(screen.getByTestId('wa-qr-button'));
    await waitFor(() => expect(screen.getByTestId('wa-qr-image').props.source).toEqual({ uri: QR_TWO }));
    await advance(QR_POLL_MS);
    expect(freshReads(portal.server)).toHaveLength(asked + 1);
  });

  it('Refresh QR code brings a new picture and a new minute', async () => {
    const { portal } = await openWithCode();
    await advance(QR_LIFETIME_MS);
    await waitFor(() => expect(pillText()).toBe('Expired'));

    await fireEvent.press(screen.getByTestId('wa-qr-button'));

    await waitFor(() => expect(screen.getByTestId('wa-qr-image').props.source).toEqual({ uri: QR_TWO }));
    expect(pillText()).toBe('Waiting for scan');
    expect(screen.getByTestId('wa-qr-image').props.style).toMatchObject({ opacity: 1 });
    expect(portal.pairing.calls).toBe(2);

    await advance(QR_LIFETIME_MS - 1_000);
    expect(pillText()).toBe('Waiting for scan');
    await advance(1_000);
    await waitFor(() => expect(pillText()).toBe('Expired'));
  });
});
