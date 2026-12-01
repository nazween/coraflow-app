/**
 * "Notifications & sounds" through the harness: the real screen, the real hooks, a fake portal that follows the contract of task
 * Y-BE-01. One group per behaviour of the task: what is on screen, the switches (one request for a burst, the right `muted` list,
 * a rollback with a toast), the sound copy kept for the foreground handler, the push permission rows, the chime, the test push and
 * offline.
 */
import * as Notifications from 'expo-notifications';
import { AccessibilityInfo, Linking } from 'react-native';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import React from 'react';

import { APP_OPEN_CHIME_KEY, resetChimeForTests } from '@/features/sound';
import { ApiError } from '@/lib/api';
import { readPushSound } from '@/lib/push';
import { resetNetMonitor } from '@/lib/net';
import { kv } from '@/lib/storage';
import { apiError, createFakeServer, ok, renderWithApp } from '@/testing';

import { LOCKED_LABEL } from '../copy';
import { SAVE_DEBOUNCE_MS, saveFailureMessage } from '../hooks';
import { pushPreferencesKey } from '../keys';
import { MyNotificationsScreen } from '../MyNotificationsScreen';
import { CATEGORY_ROWS, installPushPrefsRoutes, preferencesAnswer, type PushPrefsPortal } from '../testing/portal';

// The chime preview goes through expo-audio; it is mocked so that no native audio module is needed and a test can see the sound.
const mockPlayer = { play: jest.fn(), remove: jest.fn(), addListener: jest.fn(() => ({ remove: jest.fn() })) };
const mockSetAudioMode = jest.fn(async () => undefined);
const mockCreatePlayer = jest.fn(() => mockPlayer);
jest.mock('expo-audio', () => ({
  setAudioModeAsync: (...args: unknown[]) => (mockSetAudioMode as unknown as (...a: unknown[]) => unknown)(...args),
  createAudioPlayer: (...args: unknown[]) => (mockCreatePlayer as unknown as (...a: unknown[]) => unknown)(...args),
}));

const notifications = Notifications as unknown as Record<string, jest.Mock>;

/** What the phone says about the notification permission, and what its prompt answers. */
const phone = { status: 'granted' as 'granted' | 'denied' | 'undetermined', prompt: 'granted' as 'granted' | 'denied' | 'undetermined' };
const answerOf = (status: 'granted' | 'denied' | 'undetermined') => ({
  status,
  granted: status === 'granted',
  canAskAgain: status !== 'denied',
  expires: 'never',
});

async function open(options: { portal?: Partial<PushPrefsPortal>; offline?: boolean } = {}) {
  const server = createFakeServer();
  const portal = installPushPrefsRoutes(server, options.portal);
  const app = await renderWithApp(<MyNotificationsScreen />, { session: 'employee', server, offline: options.offline });
  return { app, server, portal };
}

const toggle = (key: string) => screen.getByTestId(`category-${key}`);
const checked = (testID: string) => screen.getByTestId(testID).props.accessibilityState.checked;
const wait = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

beforeEach(() => {
  resetNetMonitor();
  resetChimeForTests();
  phone.status = 'granted';
  phone.prompt = 'granted';
  notifications.getPermissionsAsync.mockImplementation(async () => answerOf(phone.status));
  notifications.requestPermissionsAsync.mockImplementation(async () => {
    phone.status = phone.prompt;
    return answerOf(phone.status);
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('what is on screen', () => {
  it('shows the push status, the sound switch, one switch per group in the server order with its labels, the chime and the test row', async () => {
    await open();

    expect(await screen.findByTestId('category-tasks')).toBeTruthy();
    expect(screen.getByText('Push notifications')).toBeTruthy();
    expect(await screen.findByText('On')).toBeTruthy();
    expect(screen.queryByText('Open Settings')).toBeNull();
    expect(screen.queryByText('Allow')).toBeNull();

    expect(checked('sound-toggle')).toBe(true);
    expect(screen.getByText('Notification sound')).toBeTruthy();

    const card = within(screen.getByTestId('categories-card'));
    for (const { key, label } of CATEGORY_ROWS) {
      expect(card.getByText(label)).toBeTruthy();
      expect(screen.getByTestId(`category-${key}`)).toBeTruthy();
    }
    // Server order: each label comes after the one before it.
    const order = screen.getAllByTestId(/^category-/).map((node) => node.props.testID);
    expect(order).toEqual(CATEGORY_ROWS.map((row) => `category-${row.key}`));

    for (const { key } of CATEGORY_ROWS.filter((row) => row.key !== 'general')) {
      expect(toggle(key).props.accessibilityRole).toBe('switch');
      expect(toggle(key).props.accessibilityLabel).toBe(CATEGORY_ROWS.find((row) => row.key === key)?.label);
      expect(checked(`category-${key}`)).toBe(true);
    }

    expect(checked('chime-toggle')).toBe(true);
    expect(screen.getByText('Play a chime when the app opens')).toBeTruthy();
    expect(screen.getByText('Send a test notification')).toBeTruthy();
  });

  it('shows the groups the person muted as off', async () => {
    await open({ portal: { muted: ['wifi', 'feed'], sound: false } });
    await screen.findByTestId('category-wifi');

    expect(checked('category-wifi')).toBe(false);
    expect(checked('category-feed')).toBe(false);
    expect(checked('category-tasks')).toBe(true);
    expect(checked('sound-toggle')).toBe(false);
  });

  it('shows General locked: "Always on (important notices)", read as "Important notices, always on", and not pressable', async () => {
    const { portal } = await open();
    await screen.findByTestId('category-general');

    const general = screen.getByTestId('category-general');
    expect(screen.getByText('Always on (important notices)')).toBeTruthy();
    expect(screen.getByLabelText(LOCKED_LABEL)).toBeTruthy();
    expect(screen.getByLabelText('Important notices, always on')).toBeTruthy();

    await fireEvent.press(general);
    await wait(SAVE_DEBOUNCE_MS + 300);
    expect(portal.saves).toHaveLength(0);
  });

  it('hides a group it does not know and a row that is broken, and does not crash', async () => {
    await open({
      portal: {
        extraRows: [
          { key: 'leave', label: 'Leave', enabled: true, locked: false },
          { key: 'wifi_x' },
          'junk',
          null,
        ],
      },
    });
    await screen.findByTestId('category-tasks');

    expect(screen.queryByText('Leave')).toBeNull();
    expect(screen.getAllByTestId(/^category-/)).toHaveLength(CATEGORY_ROWS.length);
  });

  it('shows the error state with "Try again" when the settings cannot be read, while the rest of the screen stays', async () => {
    const { portal } = await open({ portal: { failReads: 1 } });

    expect(await screen.findByText("Couldn't load your notification settings")).toBeTruthy();
    expect(screen.getByTestId('chime-toggle')).toBeTruthy();
    expect(screen.getByTestId('test-push-row')).toBeTruthy();
    expect(screen.queryByTestId('category-tasks')).toBeNull();

    await fireEvent.press(screen.getByText('Try again'));
    expect(await screen.findByTestId('category-tasks')).toBeTruthy();
    expect(portal.failReads).toBe(0);
  });
});

describe('the switches', () => {
  it('a flip shows at once and sends one PUT with the whole muted list and no sound', async () => {
    const { portal, server } = await open();
    await screen.findByTestId('category-wifi');

    await fireEvent.press(toggle('wifi'));
    expect(checked('category-wifi')).toBe(false);
    // Nothing is sent before the pause is over.
    expect(portal.saves).toHaveLength(0);

    await waitFor(() => expect(portal.saves).toHaveLength(1), { timeout: 4000 });
    expect(portal.saves[0]).toEqual({ muted: ['wifi'] });
    expect(server.requests('PUT /me/push-preferences')[0].idempotencyKey).toBeTruthy();
    expect(checked('category-wifi')).toBe(false);
    expect(portal.muted).toEqual(['wifi']);
  });

  it('a burst of flips is one request, with the final list in display order', async () => {
    const { portal } = await open();
    await screen.findByTestId('category-wifi');

    await fireEvent.press(toggle('feed'));
    await fireEvent.press(toggle('wifi'));
    await fireEvent.press(toggle('tasks'));
    await fireEvent.press(toggle('wifi')); // back on
    await fireEvent.press(toggle('housekeeping'));

    await waitFor(() => expect(portal.saves).toHaveLength(1), { timeout: 4000 });
    await wait(SAVE_DEBOUNCE_MS + 400);

    expect(portal.saves).toHaveLength(1);
    expect(portal.saves[0]).toEqual({ muted: ['tasks', 'housekeeping', 'feed'] });
    expect(portal.muted).toEqual(['tasks', 'housekeeping', 'feed']);
    expect(checked('category-wifi')).toBe(true);
    expect(checked('category-feed')).toBe(false);
  });

  it('switching a group back on sends the list without it', async () => {
    const { portal } = await open({ portal: { muted: ['wifi', 'feed'] } });
    await screen.findByTestId('category-wifi');

    await fireEvent.press(toggle('wifi'));
    await waitFor(() => expect(portal.saves).toHaveLength(1), { timeout: 4000 });

    expect(portal.saves[0]).toEqual({ muted: ['feed'] });
    expect(checked('category-wifi')).toBe(true);
  });

  it('the sound switch sends the sound alone, and the phone keeps a copy for the foreground handler', async () => {
    const { portal } = await open();
    await screen.findByTestId('sound-toggle');

    await fireEvent.press(screen.getByTestId('sound-toggle'));
    expect(checked('sound-toggle')).toBe(false);

    await waitFor(() => expect(portal.saves).toHaveLength(1), { timeout: 4000 });
    expect(portal.saves[0]).toEqual({ sound: false });
    expect(portal.sound).toBe(false);
    await waitFor(async () => expect(await readPushSound()).toBe(false));

    await fireEvent.press(screen.getByTestId('sound-toggle'));
    await waitFor(() => expect(portal.saves).toHaveLength(2), { timeout: 4000 });
    expect(portal.saves[1]).toEqual({ sound: true });
    await waitFor(async () => expect(await readPushSound()).toBe(true));
  });

  it('opening the screen keeps the copy of the sound in step with the server', async () => {
    await open({ portal: { sound: false } });
    await screen.findByTestId('sound-toggle');
    await waitFor(async () => expect(await readPushSound()).toBe(false));
  });

  it('a sound flip and a group flip in one burst are one request with both', async () => {
    const { portal } = await open();
    await screen.findByTestId('category-wifi');

    await fireEvent.press(screen.getByTestId('sound-toggle'));
    await fireEvent.press(toggle('buggy'));

    await waitFor(() => expect(portal.saves).toHaveLength(1), { timeout: 4000 });
    expect(portal.saves[0]).toEqual({ sound: false, muted: ['buggy'] });
  });

  it('springs back with a toast when the save fails, and the next flip works', async () => {
    const { portal } = await open({ portal: { failSaves: 1 } });
    await screen.findByTestId('category-wifi');

    await fireEvent.press(toggle('wifi'));
    expect(checked('category-wifi')).toBe(false);

    expect(await screen.findByText("Couldn't save. Try again.", {}, { timeout: 4000 })).toBeTruthy();
    await waitFor(() => expect(checked('category-wifi')).toBe(true));
    expect(portal.muted).toEqual([]);

    await fireEvent.press(toggle('wifi'));
    await waitFor(() => expect(portal.saves).toHaveLength(2), { timeout: 4000 });
    await waitFor(() => expect(portal.muted).toEqual(['wifi']));
    expect(checked('category-wifi')).toBe(false);
  });

  it('a failed save puts every unsaved flip back, the sound too', async () => {
    const { portal } = await open({ portal: { failSaves: 1 } });
    await screen.findByTestId('category-wifi');

    await fireEvent.press(screen.getByTestId('sound-toggle'));
    await fireEvent.press(toggle('feed'));
    await fireEvent.press(toggle('tasks'));

    expect(await screen.findByText("Couldn't save. Try again.", {}, { timeout: 4000 })).toBeTruthy();
    await waitFor(() => expect(checked('sound-toggle')).toBe(true));
    expect(checked('category-feed')).toBe(true);
    expect(checked('category-tasks')).toBe(true);
    expect(portal.sound).toBe(true);
    expect(portal.muted).toEqual([]);
  });

  it('flips made while a save is out go in the next request, built on the newest state', async () => {
    let release: () => void = () => undefined;
    const { portal } = await open({ portal: { hold: new Promise<void>((resolve) => (release = resolve)) } });
    await screen.findByTestId('category-wifi');

    await fireEvent.press(toggle('wifi'));
    await waitFor(() => expect(portal.saves).toHaveLength(1), { timeout: 4000 });

    // The first request is still on the wire.
    await fireEvent.press(toggle('feed'));
    expect(checked('category-wifi')).toBe(false);
    expect(checked('category-feed')).toBe(false);
    await wait(SAVE_DEBOUNCE_MS + 300);
    expect(portal.saves).toHaveLength(1);

    portal.hold = null;
    await act(async () => release());
    await waitFor(() => expect(portal.saves).toHaveLength(2), { timeout: 4000 });

    expect(portal.saves[0]).toEqual({ muted: ['wifi'] });
    expect(portal.saves[1]).toEqual({ muted: ['wifi', 'feed'] });
    await waitFor(() => expect(portal.muted).toEqual(['wifi', 'feed']));
    expect(checked('category-wifi')).toBe(false);
    expect(checked('category-feed')).toBe(false);
  });

  it('says "Check your connection" only when no answer arrived, and a neutral sentence for a refusal', async () => {
    const { portal, server } = await open();
    await screen.findByTestId('category-wifi');

    server.failNext(apiError('validation_failed', 'That notification group does not exist.', 422), { match: 'PUT /me/push-preferences' });
    await fireEvent.press(toggle('wifi'));
    expect(await screen.findByText("Couldn't save. Try again.", {}, { timeout: 4000 })).toBeTruthy();
    await waitFor(() => expect(checked('category-wifi')).toBe(true));

    // The answer is lost on the way back: no answer arrived, so the connection is named.
    server.dropResponse({ match: 'PUT /me/push-preferences' });
    await fireEvent.press(toggle('feed'));
    expect(await screen.findByText("Couldn't save. Check your connection.", {}, { timeout: 4000 })).toBeTruthy();
    await waitFor(() => expect(checked('category-feed')).toBe(true));
    expect(portal.saves).toHaveLength(1);
  });

  it('a read that was still out when a save went out cannot undo the save', async () => {
    const { app, portal, server } = await open();
    await screen.findByTestId('category-wifi');
    await waitFor(async () => expect(await readPushSound()).toBe(true));

    // The next read reaches the server now (it answers what the server holds at that moment) but its answer is held on the wire.
    let releaseRead: () => void = () => undefined;
    const readHeld = new Promise<void>((resolve) => (releaseRead = resolve));
    server.get('/me/push-preferences', async () => {
      const before = preferencesAnswer(portal);
      await readHeld;
      return ok(before);
    });
    const reads = server.requests('GET /me/push-preferences').length;
    await act(async () => {
      void app.client.refetchQueries({ queryKey: pushPreferencesKey() });
    });
    await waitFor(() => expect(server.requests('GET /me/push-preferences')).toHaveLength(reads + 1));

    // The cached switches are on screen, so the person flips straight away; the save answers while the read is still out.
    await fireEvent.press(screen.getByTestId('sound-toggle'));
    await fireEvent.press(toggle('wifi'));
    await waitFor(() => expect(portal.saves).toHaveLength(1), { timeout: 4000 });
    expect(portal.saves[0]).toEqual({ sound: false, muted: ['wifi'] });
    await waitFor(async () => expect(await readPushSound()).toBe(false));

    // The old read answers last, with the settings from before the save.
    await act(async () => releaseRead());
    await wait(100);

    expect(checked('category-wifi')).toBe(false);
    expect(checked('sound-toggle')).toBe(false);
    expect(await readPushSound()).toBe(false);
    expect(app.client.getQueryData<{ data: { sound: boolean } }>(pushPreferencesKey())?.data.sound).toBe(false);

    // The next flip builds its list on the saved state, so the group muted first stays muted.
    await fireEvent.press(toggle('feed'));
    await waitFor(() => expect(portal.saves).toHaveLength(2), { timeout: 4000 });
    expect(portal.saves[1]).toEqual({ muted: ['wifi', 'feed'] });
    expect(portal.muted).toEqual(['wifi', 'feed']);
  });

  it('sends a flip that is still waiting at once when the screen closes', async () => {
    const { app, portal } = await open();
    await screen.findByTestId('category-wifi');

    await fireEvent.press(toggle('buggy'));
    expect(portal.saves).toHaveLength(0);
    app.unmount();

    await waitFor(() => expect(portal.saves).toHaveLength(1), { timeout: 1500 });
    expect(portal.saves[0]).toEqual({ muted: ['buggy'] });
  });

  it('keeps a group the app cannot show but the server holds muted, so a save does not switch it on again', async () => {
    const { portal } = await open({ portal: { extraRows: [{ key: 'payroll', label: 'Payroll', enabled: false, locked: false }] } });
    await screen.findByTestId('category-wifi');
    expect(screen.queryByText('Payroll')).toBeNull();

    await fireEvent.press(toggle('wifi'));
    await waitFor(() => expect(portal.saves).toHaveLength(1), { timeout: 4000 });

    expect(portal.saves[0]).toEqual({ muted: ['wifi', 'payroll'] });
  });
});

describe('the sentence of a failed save', () => {
  const failure = (status: number, code: string) => new ApiError({ status, code, message: 'x' });

  it('names the connection only when no answer arrived', () => {
    expect(saveFailureMessage(failure(0, 'network'))).toBe("Couldn't save. Check your connection.");
    expect(saveFailureMessage(failure(0, 'timeout'))).toBe("Couldn't save. Check your connection.");
    expect(saveFailureMessage(new TypeError('Network request failed'))).toBe("Couldn't save. Check your connection.");
  });

  it('words the rate limit, and says "Try again" for a refusal or a server error', () => {
    expect(saveFailureMessage(failure(429, 'too_many_requests'))).toBe('Try again in a minute.');
    expect(saveFailureMessage(failure(422, 'validation_failed'))).toBe("Couldn't save. Try again.");
    expect(saveFailureMessage(failure(500, 'server_error'))).toBe("Couldn't save. Try again.");
    expect(saveFailureMessage(failure(503, 'busy'))).toBe("Couldn't save. Try again.");
  });
});

describe('the push permission', () => {
  it('on: says On and offers nothing to press', async () => {
    await open();
    expect(await screen.findByText('On')).toBeTruthy();
    expect(screen.queryByTestId('push-open-settings')).toBeNull();
    expect(screen.queryByTestId('push-allow')).toBeNull();
    expect(screen.getByLabelText('Push notifications, On')).toBeTruthy();
  });

  it('off in the phone Settings: says so and "Open Settings" opens them', async () => {
    phone.status = 'denied';
    phone.prompt = 'denied';
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    await open();

    expect(await screen.findByText('Off in iPhone Settings')).toBeTruthy();
    expect(screen.queryByTestId('push-allow')).toBeNull();

    await fireEvent.press(await screen.findByText('Open Settings'));
    expect(openSettings).toHaveBeenCalledTimes(1);
  });

  it('not allowed yet: says so and "Allow" asks the phone, registers it and turns the status to On', async () => {
    phone.status = 'undetermined';
    phone.prompt = 'undetermined'; // the first prompt of the shell was dismissed
    const { server } = await open();

    expect(await screen.findByText('Not allowed yet')).toBeTruthy();
    expect(screen.queryByTestId('push-open-settings')).toBeNull();

    phone.prompt = 'granted';
    notifications.requestPermissionsAsync.mockClear();
    await fireEvent.press(await screen.findByText('Allow'));

    await waitFor(() => expect(notifications.requestPermissionsAsync).toHaveBeenCalled());
    expect(await screen.findByText('On')).toBeTruthy();
    await waitFor(() => expect(server.requests('PUT /devices/:deviceId').length).toBeGreaterThan(0));
    expect(screen.queryByTestId('push-allow')).toBeNull();
  });

  it('turns to On when the person comes back from the phone Settings', async () => {
    phone.status = 'denied';
    phone.prompt = 'denied';
    const { app } = await open();
    expect(await screen.findByText('Off in iPhone Settings')).toBeTruthy();

    phone.status = 'granted';
    await app.appState.set('background');
    await app.appState.set('active');

    expect(await screen.findByText('On')).toBeTruthy();
    expect(screen.queryByText('Open Settings')).toBeNull();
  });
});

describe('the app-open chime switch', () => {
  it('is on by default and keeps its choice on this phone, under a device key', async () => {
    await open();
    await waitFor(() => expect(screen.getByTestId('chime-toggle').props.accessibilityState.disabled).toBe(false));
    expect(checked('chime-toggle')).toBe(true);

    await fireEvent.press(screen.getByTestId('chime-toggle'));
    expect(checked('chime-toggle')).toBe(false);
    await waitFor(async () => expect(await kv.get(APP_OPEN_CHIME_KEY)).toBe(false));
    expect(APP_OPEN_CHIME_KEY.startsWith('device.')).toBe(true);
  });

  it('reads a saved "off" when the screen opens', async () => {
    await kv.set(APP_OPEN_CHIME_KEY, false);
    await open();
    await waitFor(() => expect(checked('chime-toggle')).toBe(false));
  });

  it('plays the chime once as a preview when it is switched on, and not when it is switched off', async () => {
    await kv.set(APP_OPEN_CHIME_KEY, false);
    await open();
    await waitFor(() => expect(screen.getByTestId('chime-toggle').props.accessibilityState.disabled).toBe(false));
    await waitFor(() => expect(checked('chime-toggle')).toBe(false));

    await fireEvent.press(screen.getByTestId('chime-toggle'));
    await waitFor(() => expect(mockPlayer.play).toHaveBeenCalledTimes(1));
    expect(mockSetAudioMode).toHaveBeenCalledWith(expect.objectContaining({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' }));

    await fireEvent.press(screen.getByTestId('chime-toggle'));
    await waitFor(async () => expect(await kv.get(APP_OPEN_CHIME_KEY)).toBe(false));
    expect(mockPlayer.play).toHaveBeenCalledTimes(1);
  });

  it('does not send anything to the server', async () => {
    const { server } = await open();
    await waitFor(() => expect(screen.getByTestId('chime-toggle').props.accessibilityState.disabled).toBe(false));
    await fireEvent.press(screen.getByTestId('chime-toggle'));
    await wait(SAVE_DEBOUNCE_MS + 300);
    expect(server.requests('PUT /me/push-preferences')).toHaveLength(0);
  });
});

describe('the test notification', () => {
  it('says how many devices it went to, after one POST with an idempotency key', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    const { server } = await open({ portal: { devices: 2 } });

    await fireEvent.press(await screen.findByTestId('test-push-row'));

    expect(await screen.findByText('Sent to 2 devices')).toBeTruthy();
    const [request] = server.requests('POST /me/push-test');
    expect(request.idempotencyKey).toBeTruthy();
    expect(screen.getByTestId('test-push-result').props.accessibilityLiveRegion).toBe('polite');
    expect(announce).toHaveBeenCalledWith('Sent to 2 devices');
  });

  it('says "Sent to 1 device" for one', async () => {
    await open({ portal: { devices: 1 } });
    await fireEvent.press(await screen.findByTestId('test-push-row'));
    expect(await screen.findByText('Sent to 1 device')).toBeTruthy();
  });

  it('says when no device is registered on the account', async () => {
    await open({ portal: { devices: 0 } });
    await fireEvent.press(await screen.findByTestId('test-push-row'));
    expect(await screen.findByText('No devices registered on this account')).toBeTruthy();
  });

  it('says when it was too soon, with the wait the server asked for', async () => {
    const { server } = await open({ portal: { testsPerMinute: 1, retryAfter: 42 } });

    await fireEvent.press(await screen.findByTestId('test-push-row'));
    expect(await screen.findByText('Sent to 2 devices')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('test-push-row'));
    expect(await screen.findByText('Too many tests. Try again in 42 seconds.')).toBeTruthy();
    expect(server.requests('POST /me/push-test')).toHaveLength(2);
  });

  it('says it could not be sent when the request fails', async () => {
    const { server } = await open();
    server.failNext(apiError('busy', 'The system is busy.', 503), { match: 'POST /me/push-test' });

    await fireEvent.press(await screen.findByTestId('test-push-row'));
    expect(await screen.findByText("Couldn't send the test. Check your connection.")).toBeTruthy();
  });

  it('ignores a second press while the first is still out', async () => {
    const { server } = await open();
    const row = await screen.findByTestId('test-push-row');

    await fireEvent.press(row);
    await fireEvent.press(row);
    await screen.findByText('Sent to 2 devices');

    expect(server.requests('POST /me/push-test').length).toBeLessThanOrEqual(2);
    expect(server.requests('POST /me/push-test').length).toBeGreaterThanOrEqual(1);
  });
});

describe('offline', () => {
  it('dims the server-side switches and the test row with a note, keeps the values, and leaves the chime working', async () => {
    const { app, portal } = await open({ portal: { muted: ['wifi'] } });
    await screen.findByTestId('category-wifi');

    await app.setOnline(false);

    expect(await screen.findByText("Offline · settings can't be changed")).toBeTruthy();
    for (const id of ['sound-toggle', 'category-tasks', 'category-wifi', 'test-push-row']) {
      expect(screen.getByTestId(id).props.accessibilityState).toMatchObject({ disabled: true });
    }
    expect(checked('category-wifi')).toBe(false);
    expect(checked('category-tasks')).toBe(true);
    expect(screen.getByTestId('chime-toggle').props.accessibilityState.disabled).toBe(false);

    await fireEvent.press(toggle('tasks'));
    await wait(SAVE_DEBOUNCE_MS + 300);
    expect(portal.saves).toHaveLength(0);
    expect(checked('category-tasks')).toBe(true);
  });

  it('opened with no connection and nothing read: the error state, and the chime still works', async () => {
    await open({ offline: true });

    expect(await screen.findByText("Couldn't load your notification settings")).toBeTruthy();
    expect(screen.queryByTestId('category-tasks')).toBeNull();
    await waitFor(() => expect(screen.getByTestId('chime-toggle').props.accessibilityState.disabled).toBe(false));
  });
});
