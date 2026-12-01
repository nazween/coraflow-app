import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import React from 'react';

import { apiError, ok, rateLimited } from '@/testing';
import { setHapticsEnabled } from '@/ui';

import { InstagramScreen } from '../screens/InstagramScreen';
import { BASE, rawSettings } from '../testing/fakeFeedSettings';
import { renderFeedScreen } from '../testing/render';

const SAVE_TOKEN = `PUT ${BASE}/instagram`;
const SAVED_PLACEHOLDER = 'Saved · type to replace';
const DAY_MS = 24 * 60 * 60 * 1000;

beforeEach(() => {
  setHapticsEnabled(true);
});

const field = () => screen.getByLabelText('New access token');
const saveButton = () => screen.getByRole('button', { name: 'Save token' });

describe('the state of the connection', () => {
  it('shows the token state, the expiry, the last update, the last sync and the stats', async () => {
    await renderFeedScreen(<InstagramScreen />);
    await screen.findByText('Access token');

    expect(screen.getByLabelText('Access token, Key saved')).toBeTruthy();
    expect(screen.getByText('Expires')).toBeTruthy();
    expect(screen.getByText('Expires 19 Jan 2099')).toBeTruthy();
    expect(screen.getByText('Token last updated')).toBeTruthy();
    expect(screen.getByText('20 Nov 2026, 15:00')).toBeTruthy();
    expect(screen.getByText('Last sync')).toBeTruthy();
    expect(screen.getByText('Fetched 12 posts')).toBeTruthy();

    // The stats come from their own request.
    expect(await screen.findByText('24')).toBeTruthy();
    expect(screen.getByText('Posts stored')).toBeTruthy();
    expect(screen.getByText('Last scraped')).toBeTruthy();
    expect(screen.getByText('22 Nov 2026, 08:30')).toBeTruthy();
    expect(screen.queryByText(/days left/)).toBeNull();
  });

  it('warns in words and with an icon when the token runs out within two weeks', async () => {
    const settings = rawSettings();
    settings.instagram.token_expires_at = new Date(Date.now() + 5 * DAY_MS + 3600_000).toISOString();
    await renderFeedScreen(<InstagramScreen />, { settings });

    const pill = await screen.findByText(/days left/);
    expect(pill).toBeTruthy();
    expect(within(pill.parent?.parent as never).getByTestId('icon-clock', { includeHiddenElements: true })).toBeTruthy();
  });

  it('says "Expired" when the token has run out', async () => {
    const settings = rawSettings();
    settings.instagram.token_expires_at = new Date(Date.now() - 3 * DAY_MS).toISOString();
    await renderFeedScreen(<InstagramScreen />, { settings });

    expect(await screen.findByText('Expired')).toBeTruthy();
    expect(screen.getByText(/^Expired \d/)).toBeTruthy();
  });

  it('says "No key" and shows dashes when no token is saved', async () => {
    const settings = rawSettings();
    settings.instagram = { configured: false };
    await renderFeedScreen(<InstagramScreen />, { settings });

    expect(await screen.findByLabelText('Access token, No key')).toBeTruthy();
    expect(screen.getByPlaceholderText('Paste the Instagram token')).toBeTruthy();
    expect(screen.queryByPlaceholderText(SAVED_PLACEHOLDER)).toBeNull();
    expect(screen.queryByText(/^Expires \d/)).toBeNull();
  });

  it('never fills the token field with the saved token', async () => {
    const app = await renderFeedScreen(<InstagramScreen />);
    app.fake.secrets.instagram = 'marker-secret-instagram';
    await screen.findByLabelText('New access token');
    expect(field().props.value).toBe('');
    expect(screen.getByPlaceholderText(SAVED_PLACEHOLDER)).toBeTruthy();
    expect(screen.queryByText(/marker-secret/)).toBeNull();
    expect(screen.queryByDisplayValue(/marker-secret/)).toBeNull();
  });
});

describe('pasting a new token', () => {
  it('keeps Save grey until something is pasted', async () => {
    await renderFeedScreen(<InstagramScreen />);
    await screen.findByLabelText('New access token');
    expect(saveButton().props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.changeText(field(), '   ');
    expect(saveButton().props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.changeText(field(), 'new-token');
    expect(saveButton().props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('saves it after the server has checked it, says which account, and empties the field', async () => {
    const app = await renderFeedScreen(<InstagramScreen />);
    await screen.findByLabelText('New access token');

    await fireEvent.changeText(field(), '  marker-secret-new-token  ');
    await fireEvent.press(saveButton());
    await waitFor(() => expect(app.server.applied(SAVE_TOKEN)).toHaveLength(1));

    const [sent] = app.server.requests(SAVE_TOKEN);
    expect(sent.body).toEqual({ access_token: 'marker-secret-new-token' });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(await screen.findByText('Verified the account of the resort.')).toBeTruthy();
    await waitFor(() => expect(field().props.value).toBe(''));
    expect(screen.queryByText(/marker-secret/)).toBeNull();
    // The new expiry and update time are on screen, from the answer of the save.
    expect(screen.getByText('Expires 1 Feb 2099')).toBeTruthy();
    expect(screen.getByText('23 Nov 2026, 09:00')).toBeTruthy();
  });

  it('shows the message of a 422 under the field and keeps what was typed', async () => {
    const app = await renderFeedScreen(<InstagramScreen />);
    await screen.findByLabelText('New access token');

    await fireEvent.changeText(field(), 'bad-token-value');
    await fireEvent.press(saveButton());

    expect(await screen.findByText('Instagram rejected this token: the session has expired.')).toBeTruthy();
    expect(field().props.value).toBe('bad-token-value');
    expect(screen.queryByText('Verified the account of the resort.')).toBeNull();
    expect(app.fake.secrets.instagram).toBeUndefined();
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Error);
  });

  it('says "Try again in a minute" when Instagram has been asked too often', async () => {
    await renderFeedScreen(<InstagramScreen />, { setup: (server) => server.put(`${BASE}/instagram`, rateLimited(60)) });
    await screen.findByLabelText('New access token');

    await fireEvent.changeText(field(), 'a-token');
    await fireEvent.press(saveButton());

    expect(await screen.findByText('Try again in a minute.')).toBeTruthy();
    expect(field().props.value).toBe('a-token');
  });

  it('cannot be saved or tested while the phone is offline', async () => {
    const app = await renderFeedScreen(<InstagramScreen />);
    await screen.findByLabelText('New access token');
    await fireEvent.changeText(field(), 'a-token');
    await app.setOnline(false);

    expect(await screen.findByText("Offline · settings can't be changed")).toBeTruthy();
    expect(saveButton().props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByRole('button', { name: 'Test token' }).props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(saveButton());
    expect(app.server.requests(SAVE_TOKEN)).toHaveLength(0);
  });
});

describe('Test token', () => {
  it('tests the saved token and shows the server message', async () => {
    const app = await renderFeedScreen(<InstagramScreen />);
    await screen.findByLabelText('New access token');

    await fireEvent.press(screen.getByRole('button', { name: 'Test token' }));

    expect((await screen.findByTestId('test-button-result')).props.accessibilityLabel).toBe('The token works.');
    expect(app.server.requests(`POST ${BASE}/instagram/test`)).toHaveLength(1);
  });

  it('says "Try again in a minute" for a 429', async () => {
    await renderFeedScreen(<InstagramScreen />, { setup: (server) => server.post(`${BASE}/instagram/test`, rateLimited(60)) });
    await screen.findByLabelText('New access token');
    await fireEvent.press(screen.getByRole('button', { name: 'Test token' }));
    expect((await screen.findByTestId('test-button-result')).props.accessibilityLabel).toBe('Try again in a minute');
  });
});

describe('the numbers', () => {
  const STATS = `GET ${BASE}/instagram/stats`;
  const pull = async () => {
    const refresh = screen.getByTestId('screen-scroll').props.refreshControl;
    await act(async () => {
      await refresh.props.onRefresh();
    });
  };

  it('says in words that they could not be loaded, and loads them again on a pull to refresh', async () => {
    const app = await renderFeedScreen(<InstagramScreen />, { setup: (server) => server.get(`${BASE}/instagram/stats`, apiError('not_found', 'Not found.', 404)) });
    await screen.findByText('Posts stored');

    // A failed load never reads like "never scraped".
    await waitFor(() => expect(within(screen.getByTestId('stats-total')).getByText("Couldn't load")).toBeTruthy(), { timeout: 5000 });
    expect(within(screen.getByTestId('stats-last-scraped')).getByText("Couldn't load")).toBeTruthy();
    const before = app.server.requests(STATS).length;
    const settingsBefore = app.server.requests(`GET ${BASE}`).length;

    app.server.get(`${BASE}/instagram/stats`, () => ok({ total_posts: 31, last_scraped: null }));
    await pull();

    expect(app.server.requests(STATS).length).toBeGreaterThan(before);
    expect(app.server.requests(`GET ${BASE}`).length).toBeGreaterThan(settingsBefore);
    expect(await screen.findByText('31')).toBeTruthy();
    // Never scraped is its own word.
    expect(within(screen.getByTestId('stats-last-scraped')).getByText('Never')).toBeTruthy();
    expect(screen.queryByText("Couldn't load")).toBeNull();
  });
});

describe('without the capability', () => {
  it('shows no field and no button, and asks for nothing', async () => {
    const app = await renderFeedScreen(<InstagramScreen />, { caps: [] });
    expect(await screen.findByText("You don't have access")).toBeTruthy();
    expect(screen.queryByLabelText('New access token')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save token' })).toBeNull();
    expect(app.server.requests(`GET ${BASE}`)).toHaveLength(0);
    expect(app.server.requests(`GET ${BASE}/instagram/stats`)).toHaveLength(0);
  });
});
