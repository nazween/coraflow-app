import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import React from 'react';
import { AccessibilityInfo } from 'react-native';

import { apiError, busy, ok, rateLimited, validationFailed, type FakeReply } from '@/testing';
import { setHapticsEnabled } from '@/ui';

import { SourceScreen } from '../screens/SourceScreen';
import { BASE, rawSettings } from '../testing/fakeFeedSettings';
import { renderFeedScreen } from '../testing/render';

const PUT = (slug: string) => `PUT ${BASE}/${slug}`;
const SAVED_PLACEHOLDER = 'Saved · type to replace';

beforeEach(() => {
  setHapticsEnabled(true);
});

const saveButton = () => screen.getByRole('button', { name: 'Save' });
const keyField = (label = 'API key') => screen.getByLabelText(label);

describe('a key field', () => {
  it('is empty when the screen opens, and its placeholder says a key is saved', async () => {
    await renderFeedScreen(<SourceScreen slug="tripadvisor" />);
    await screen.findByLabelText('API key');

    expect(keyField().props.value).toBe('');
    expect(screen.getByPlaceholderText(SAVED_PLACEHOLDER)).toBeTruthy();
    // The key text is dots until the person reveals what they typed.
    expect(keyField().props.secureTextEntry).toBe(true);
    expect(screen.getByLabelText('Show password')).toBeTruthy();
  });

  it('asks for a key with its own placeholder when none is saved', async () => {
    await renderFeedScreen(<SourceScreen slug="plyx" />);
    await screen.findByLabelText('API key');
    expect(screen.queryByPlaceholderText(SAVED_PLACEHOLDER)).toBeNull();
    expect(screen.getByPlaceholderText('Paste the Plyx key')).toBeTruthy();
  });

  it('saving with the field empty sends no api_key and keeps the stored one', async () => {
    const app = await renderFeedScreen(<SourceScreen slug="tripadvisor" />);
    await screen.findByLabelText('API key');

    await fireEvent.press(screen.getByRole('switch', { name: 'Show TripAdvisor in the feed' }));
    await fireEvent.press(saveButton());
    await waitFor(() => expect(app.server.applied(PUT('tripadvisor'))).toHaveLength(1));

    const [sent] = app.server.requests(PUT('tripadvisor'));
    expect(sent.body).toEqual({
      enabled: false,
      location_id: 1234567,
      language: 'en',
      maldives_ranking: 12,
      maldives_total: 300,
    });
    expect('api_key' in (sent.body as object)).toBe(false);
    expect(sent.idempotencyKey).toBeTruthy();
    expect(app.fake.secrets.tripadvisor).toBeUndefined();
    expect(app.fake.state.sources.tripadvisor.key_configured).toBe(true);
    expect(await screen.findByText('TripAdvisor saved')).toBeTruthy();
    expect(screen.getByPlaceholderText(SAVED_PLACEHOLDER)).toBeTruthy();
  });

  it('a typed key is sent once, then the field is empty again and the key is shown nowhere', async () => {
    const app = await renderFeedScreen(<SourceScreen slug="plyx" />);
    await screen.findByLabelText('API key');
    expect(app.fake.state.sources.plyx.key_configured).toBe(false);

    await fireEvent.changeText(keyField(), '  marker-secret-plyx  ');
    await fireEvent.press(saveButton());
    await waitFor(() => expect(app.server.applied(PUT('plyx'))).toHaveLength(1));

    expect(app.server.requests(PUT('plyx'))[0].body).toEqual({ enabled: true, api_key: 'marker-secret-plyx' });
    expect(app.fake.secrets.plyx).toBe('marker-secret-plyx');
    await screen.findByText('Plyx saved');

    // Nothing on screen gives the key back: the field is empty and says "Saved".
    await waitFor(() => expect(keyField().props.value).toBe(''));
    expect(screen.getByPlaceholderText(SAVED_PLACEHOLDER)).toBeTruthy();
    expect(screen.queryByText(/marker-secret/)).toBeNull();
    expect(screen.queryByDisplayValue(/marker-secret/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Save' }).props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('keeps Save grey until something changed', async () => {
    const app = await renderFeedScreen(<SourceScreen slug="tripadvisor" />);
    await screen.findByLabelText('API key');
    expect(saveButton().props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(saveButton());
    expect(app.server.requests(PUT('tripadvisor'))).toHaveLength(0);

    await fireEvent.changeText(keyField(), 'x');
    expect(saveButton().props.accessibilityState).toMatchObject({ disabled: false });
  });
});

describe('the plain fields', () => {
  it('start with the stored values', async () => {
    await renderFeedScreen(<SourceScreen slug="tripadvisor" />);
    await screen.findByLabelText('Location ID');
    expect(screen.getByLabelText('Location ID').props.value).toBe('1234567');
    expect(screen.getByLabelText('Language').props.value).toBe('en');
    expect(screen.getByLabelText('Maldives ranking').props.value).toBe('12');
    expect(screen.getByLabelText('Ranked out of').props.value).toBe('300');
  });

  it('send an emptied ranking and total as null, which clears them', async () => {
    const app = await renderFeedScreen(<SourceScreen slug="tripadvisor" />);
    await screen.findByLabelText('Maldives ranking');

    await fireEvent.changeText(screen.getByLabelText('Maldives ranking'), '');
    await fireEvent.changeText(screen.getByLabelText('Ranked out of'), '');
    await fireEvent.press(saveButton());
    await waitFor(() => expect(app.server.applied(PUT('tripadvisor'))).toHaveLength(1));

    const body = app.server.requests(PUT('tripadvisor'))[0].body as Record<string, unknown>;
    expect(body.maldives_ranking).toBeNull();
    expect(body.maldives_total).toBeNull();
  });

  it('refuse a location that is not a whole number before any request is sent', async () => {
    const app = await renderFeedScreen(<SourceScreen slug="tripadvisor" />);
    await screen.findByLabelText('Location ID');

    await fireEvent.changeText(screen.getByLabelText('Location ID'), 'abc');
    await fireEvent.press(saveButton());

    expect(await screen.findByText('Enter a whole number, 1 or more.')).toBeTruthy();
    expect(app.server.requests(PUT('tripadvisor'))).toHaveLength(0);
  });

  it('show the 422 message of the server under the field it names', async () => {
    const app = await renderFeedScreen(<SourceScreen slug="tripadvisor" />, {
      setup: (server) =>
        server.put(`${BASE}/tripadvisor`, validationFailed({ location_id: ['That location does not exist.'], api_key: ['The key is too short.'] })),
    });
    await screen.findByLabelText('Location ID');

    await fireEvent.changeText(screen.getByLabelText('Location ID'), '99');
    await fireEvent.press(saveButton());

    expect(await screen.findByText('That location does not exist.')).toBeTruthy();
    expect(screen.getByText('The key is too short.')).toBeTruthy();
    expect(app.server.requests(PUT('tripadvisor'))).toHaveLength(1);
    expect(screen.queryByText('TripAdvisor saved')).toBeNull();
  });

  it('say so with a toast and an error haptic when the save did not reach the server', async () => {
    const app = await renderFeedScreen(<SourceScreen slug="google-places" />);
    await screen.findByLabelText('Place ID');
    app.server.failNext(busy(), { match: PUT('google-places'), times: 1 });

    await fireEvent.changeText(screen.getByLabelText('Place ID'), 'new-place');
    await fireEvent.press(saveButton());

    expect(await screen.findByText('CoraFlow is busy right now. Try again in a moment.')).toBeTruthy();
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Error);
    // The form keeps what was typed, so the person can try again.
    expect(screen.getByLabelText('Place ID').props.value).toBe('new-place');
  });
});

describe('Test connection', () => {
  it('shows a spinner while it runs, then a result banner with the server message, announced to screen readers', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    let release: (reply: FakeReply) => void = () => undefined;
    const app = await renderFeedScreen(<SourceScreen slug="tripadvisor" />, {
      setup: (server) => server.post(`${BASE}/tripadvisor/test`, () => new Promise<FakeReply>((resolve) => (release = resolve))),
    });
    await screen.findByLabelText('API key');

    await fireEvent.press(screen.getByRole('button', { name: 'Test connection' }));
    expect(await screen.findByText('Testing…')).toBeTruthy();
    expect(screen.getByTestId('spinner', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByTestId('test-button-result')).toBeNull();

    await act(async () => release(ok({ ok: true, message: 'Connected successfully! Location: Example' })));

    const banner = await screen.findByTestId('test-button-result');
    expect(banner.props.accessibilityLabel).toBe('Connected successfully! Location: Example');
    expect(banner.props.accessibilityLiveRegion).toBe('polite');
    expect(announce).toHaveBeenCalledWith('Connected successfully! Location: Example');
    expect(screen.queryByTestId('spinner', { includeHiddenElements: true })).toBeNull();
    // A test sends nothing but the request: no body and no key.
    expect(app.server.requests(`POST ${BASE}/tripadvisor/test`)[0].body ?? null).toBeNull();
  });

  it('shows a failed test as a danger banner with the sentence of the server', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    await renderFeedScreen(<SourceScreen slug="google-places" />);
    await screen.findByLabelText('API key');

    await fireEvent.press(screen.getByRole('button', { name: 'Test connection' }));

    const banner = await screen.findByTestId('test-button-result');
    expect(banner.props.accessibilityLabel).toBe('API Error: the key was refused.');
    expect(banner.props.accessibilityLiveRegion).toBe('assertive');
    expect(announce).toHaveBeenCalledWith('API Error: the key was refused.');
  });

  it('says "Try again in a minute" for a 429', async () => {
    await renderFeedScreen(<SourceScreen slug="tripadvisor" />, {
      setup: (server) => server.post(`${BASE}/tripadvisor/test`, rateLimited(60)),
    });
    await screen.findByLabelText('API key');

    await fireEvent.press(screen.getByRole('button', { name: 'Test connection' }));

    expect((await screen.findByTestId('test-button-result')).props.accessibilityLabel).toBe('Try again in a minute');
  });

  it('says so in words when the request never arrives', async () => {
    const app = await renderFeedScreen(<SourceScreen slug="imgbb" />);
    await screen.findByLabelText('API key');
    app.server.dropResponse({ match: `POST ${BASE}/imgbb/test` });

    await fireEvent.press(screen.getByRole('button', { name: 'Test connection' }));

    expect((await screen.findByTestId('test-button-result')).props.accessibilityLabel).toBe('Check your connection and try again.');
  });

  it('is offered for TripAdvisor, Google Places and imgbb only', async () => {
    await renderFeedScreen(<SourceScreen slug="plyx" />);
    await screen.findByLabelText('API key');
    expect(screen.queryByRole('button', { name: 'Test connection' })).toBeNull();
  });
});

describe('imgbb', () => {
  it('has no Enabled switch, and saves the key alone', async () => {
    const app = await renderFeedScreen(<SourceScreen slug="imgbb" />);
    await screen.findByLabelText('API key');
    expect(screen.queryAllByRole('switch')).toHaveLength(0);
    expect(saveButton().props.accessibilityState).toMatchObject({ disabled: true });

    await fireEvent.changeText(keyField(), 'marker-secret-imgbb');
    await fireEvent.press(saveButton());
    await waitFor(() => expect(app.server.applied(PUT('imgbb'))).toHaveLength(1));

    expect(app.server.requests(PUT('imgbb'))[0].body).toEqual({ api_key: 'marker-secret-imgbb' });
    await screen.findByText('imgbb saved');
    expect(keyField().props.value).toBe('');
  });
});

describe('Booking.com', () => {
  it('has the API source and the scraped switch, and the scraped switch sends all three scraped switches', async () => {
    const app = await renderFeedScreen(<SourceScreen slug="booking" />);
    await screen.findByLabelText('Hotel ID');
    expect(screen.getByRole('switch', { name: 'Use the Booking.com API' }).props.accessibilityState).toMatchObject({ checked: false });

    await fireEvent.press(screen.getByRole('switch', { name: 'Show scraped Booking.com reviews' }));
    await waitFor(() => expect(app.server.applied(`PUT ${BASE}/external-reviews`)).toHaveLength(1));
    expect(app.server.requests(`PUT ${BASE}/external-reviews`)[0].body).toEqual({
      booking_enabled: true,
      agoda_enabled: true,
      holidaycheck_enabled: false,
    });
    expect(app.server.requests(PUT('booking'))).toHaveLength(0);
  });
});

describe('states of the screen', () => {
  it('disables the fields, the switch, the test and Save while the phone is offline', async () => {
    const app = await renderFeedScreen(<SourceScreen slug="tripadvisor" />);
    await screen.findByLabelText('API key');
    await fireEvent.changeText(keyField(), 'x');
    expect(saveButton().props.accessibilityState).toMatchObject({ disabled: false });

    await app.setOnline(false);

    expect(await screen.findByText("Offline · settings can't be changed")).toBeTruthy();
    expect(saveButton().props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByRole('switch', { name: 'Show TripAdvisor in the feed' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByRole('button', { name: 'Test connection' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(keyField().props.editable).toBe(false);
  });

  it('shows "We can\'t find that setting" for a name that is not a source', async () => {
    await renderFeedScreen(<SourceScreen slug="nonsense" />);
    expect(await screen.findByText("We can't find that setting")).toBeTruthy();
    expect(screen.queryByLabelText('API key')).toBeNull();
  });

  it('shows "You don\'t have access", with no field and no request, without the capability', async () => {
    const app = await renderFeedScreen(<SourceScreen slug="tripadvisor" />, { caps: ['settings.access'] });
    expect(await screen.findByText("You don't have access")).toBeTruthy();
    expect(screen.queryByLabelText('API key')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Test connection' })).toBeNull();
    expect(app.server.requests(`GET ${BASE}`)).toHaveLength(0);
  });

  it('shows an error with "Try again" when the settings cannot be read', async () => {
    await renderFeedScreen(<SourceScreen slug="tripadvisor" />, {
      setup: (server) => server.get(BASE, apiError('server_error', 'Something broke.', 500)),
    });
    expect(await screen.findByText("Couldn't load TripAdvisor")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('shows the card switches for the name "cards"', async () => {
    await renderFeedScreen(<SourceScreen slug="cards" />);
    expect(await screen.findByRole('switch', { name: 'Show activity cards in the feed' })).toBeTruthy();
  });

  it('reads the settings of the resort as they are (a second source is not touched by saving the first)', async () => {
    const settings = rawSettings();
    settings.sources.plyx = { enabled: false, key_configured: true };
    const app = await renderFeedScreen(<SourceScreen slug="plyx" />, { settings });
    await screen.findByLabelText('API key');
    expect(screen.getByRole('switch', { name: 'Show Plyx in the feed' }).props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.getByPlaceholderText(SAVED_PLACEHOLDER)).toBeTruthy();
    expect(app.server.requests(`PUT ${BASE}/tripadvisor`)).toHaveLength(0);
  });
});
