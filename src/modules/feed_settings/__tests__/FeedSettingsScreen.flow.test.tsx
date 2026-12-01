import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import React from 'react';

import { apiError, busy, forbidden, ok } from '@/testing';
import { setHapticsEnabled } from '@/ui';

import { BASE, rawSettings } from '../testing/fakeFeedSettings';
import { renderFeedScreen } from '../testing/render';
import { FeedSettingsScreen } from '../screens/FeedSettingsScreen';
import { SourceScreen } from '../screens/SourceScreen';

const EXTERNAL = `PUT ${BASE}/external-reviews`;
const GENERAL = `PUT ${BASE}`;

beforeEach(() => {
  setHapticsEnabled(true);
});

const row = (name: string | RegExp) => screen.getByRole('button', { name });

describe('the overview of Settings > Feed', () => {
  it('shows the four groups and the rows of each', async () => {
    await renderFeedScreen(<FeedSettingsScreen />);

    expect(await screen.findByText('REVIEW SOURCES')).toBeTruthy();
    for (const group of ['FEED', 'MEDIA', 'IMPORT']) expect(screen.getByText(group)).toBeTruthy();

    // Review sources: four that open a screen, two switches.
    for (const title of ['TripAdvisor', 'Plyx', 'Booking.com', 'Google Places']) expect(row(new RegExp(`^${title}`))).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Agoda' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'HolidayCheck' })).toBeTruthy();
    // Feed.
    expect(row(/^Review cards/)).toBeTruthy();
    expect(row(/^Reactions/)).toBeTruthy();
    expect(screen.getByText('Sync interval')).toBeTruthy();
    // Media and import.
    expect(row(/^Instagram/)).toBeTruthy();
    expect(row(/^imgbb/)).toBeTruthy();
    expect(row(/^Google Reviews scraper/)).toBeTruthy();
  });

  it('shows On or Off and Key saved or No key as capsules with an icon and a word', async () => {
    await renderFeedScreen(<FeedSettingsScreen />);
    await screen.findByText('REVIEW SOURCES');

    // The row reads as one button with its state in words.
    expect(row('TripAdvisor, On, Key saved')).toBeTruthy();
    expect(row('Plyx, On, No key')).toBeTruthy();
    expect(row('Booking.com, Off, No key')).toBeTruthy();
    expect(row('Google Places, On, Key saved')).toBeTruthy();
    expect(row('Review cards, On')).toBeTruthy();
    expect(row('Reactions, On')).toBeTruthy();
    expect(row('imgbb, Key saved')).toBeTruthy();
    expect(row('Google Reviews scraper, Off, Key saved')).toBeTruthy();

    // Each capsule is an icon and a word (never colour alone): the pill carries both.
    const tripadvisor = row('TripAdvisor, On, Key saved');
    const pills = within(tripadvisor).getAllByTestId('pill');
    expect(pills).toHaveLength(2);
    for (const pill of pills) expect(within(pill).getByTestId(/^icon-/, { includeHiddenElements: true })).toBeTruthy();
    expect(within(tripadvisor).getByText('On')).toBeTruthy();
    expect(within(tripadvisor).getByText('Key saved')).toBeTruthy();

    // The switch rows show On or Off the same way.
    expect(within(screen.getByTestId('switch-agoda')).getByText('On')).toBeTruthy();
    expect(within(screen.getByTestId('switch-holidaycheck')).getByText('Off')).toBeTruthy();
  });

  it('shows no key, token or password anywhere, only the fact that one is saved', async () => {
    const app = await renderFeedScreen(<FeedSettingsScreen />);
    app.fake.secrets.tripadvisor = 'marker-secret-tripadvisor';
    await screen.findByText('REVIEW SOURCES');
    expect(screen.queryByText(/marker-secret/)).toBeNull();
    expect(screen.queryByDisplayValue(/marker-secret/)).toBeNull();
    for (const request of app.server.requests()) expect(JSON.stringify(request.body ?? null)).not.toContain('marker-secret');
  });

  it('opens a source, the card switches, the reactions, Instagram, imgbb and the scraper by route', async () => {
    const app = await renderFeedScreen(<FeedSettingsScreen />);
    await screen.findByText('REVIEW SOURCES');

    const targets: [RegExp, string][] = [
      [/^TripAdvisor/, '/m/feed_settings/tripadvisor'],
      [/^Plyx/, '/m/feed_settings/plyx'],
      [/^Booking\.com/, '/m/feed_settings/booking'],
      [/^Google Places/, '/m/feed_settings/google-places'],
      [/^Review cards/, '/m/feed_settings/cards'],
      [/^Reactions/, '/m/feed_settings/reactions'],
      [/^Instagram/, '/m/feed_settings/instagram'],
      [/^imgbb/, '/m/feed_settings/imgbb'],
      [/^Google Reviews scraper/, '/m/feed_settings/google-reviews'],
    ];
    for (const [name, path] of targets) {
      await fireEvent.press(row(name));
      expect(app.router?.push).toHaveBeenLastCalledWith(path);
    }
  });

  it('goes back to Apps from the Back button', async () => {
    const app = await renderFeedScreen(<FeedSettingsScreen />);
    await screen.findByText('REVIEW SOURCES');
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(app.router?.back).toHaveBeenCalled();
  });
});

describe('the switches of the overview save as they are flipped', () => {
  it('Agoda sends all three scraped switches and then shows "Saved"', async () => {
    const app = await renderFeedScreen(<FeedSettingsScreen />);
    await screen.findByText('REVIEW SOURCES');

    await fireEvent.press(screen.getByRole('switch', { name: 'Agoda' }));
    await waitFor(() => expect(app.server.applied(EXTERNAL)).toHaveLength(1));

    const [sent] = app.server.requests(EXTERNAL);
    expect(sent.body).toEqual({ booking_enabled: false, agoda_enabled: false, holidaycheck_enabled: false });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(sent.bearer).toBe(app.token);
    expect(await screen.findByText('Saved')).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Agoda' }).props.accessibilityState).toMatchObject({ checked: false });
    expect(app.fake.state.sources.external.agoda_enabled).toBe(false);
  });

  it('HolidayCheck sends all three, keeping the others as they are', async () => {
    const app = await renderFeedScreen(<FeedSettingsScreen />);
    await screen.findByText('REVIEW SOURCES');

    await fireEvent.press(screen.getByRole('switch', { name: 'HolidayCheck' }));
    await waitFor(() => expect(app.server.applied(EXTERNAL)).toHaveLength(1));
    expect(app.server.requests(EXTERNAL)[0].body).toEqual({ booking_enabled: false, agoda_enabled: true, holidaycheck_enabled: true });
  });

  it('springs back with an error haptic and a toast when the save fails', async () => {
    const app = await renderFeedScreen(<FeedSettingsScreen />);
    await screen.findByText('REVIEW SOURCES');
    app.server.failNext(busy(), { match: EXTERNAL, times: 1 });

    await fireEvent.press(screen.getByRole('switch', { name: 'Agoda' }));

    expect(await screen.findByText("Couldn't save. Check your connection.")).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByRole('switch', { name: 'Agoda' }).props.accessibilityState).toMatchObject({ checked: true, busy: false }),
    );
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Error);
    expect(app.fake.state.sources.external.agoda_enabled).toBe(true);
  });
});

describe('the sync interval', () => {
  it('is a stepper that moves in fives and saves a moment after the last tap, once', async () => {
    const app = await renderFeedScreen(<FeedSettingsScreen />);
    await screen.findByText('Every 60 minutes');

    const more = screen.getByLabelText('One more Sync interval');
    for (let i = 0; i < 5; i += 1) await fireEvent.press(more);
    expect(screen.getByText('Every 85 minutes')).toBeTruthy();
    expect(app.server.requests(GENERAL)).toHaveLength(0);

    await waitFor(() => expect(app.server.applied(GENERAL)).toHaveLength(1), { timeout: 5000 });
    expect(app.server.requests(GENERAL)[0].body).toEqual({ sync_interval: 85 });
    expect(await screen.findByText('Saved')).toBeTruthy();
    expect(app.fake.state.general.sync_interval).toBe(85);
  });

  it('cannot go under 5 minutes', async () => {
    const settings = rawSettings();
    settings.general.sync_interval = 5;
    const app = await renderFeedScreen(<FeedSettingsScreen />, { settings });
    await screen.findByText('Every 5 minutes');

    const less = screen.getByLabelText('One less Sync interval');
    expect(less.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(less);
    expect(app.server.requests(GENERAL)).toHaveLength(0);
    expect(screen.getByText('Every 5 minutes')).toBeTruthy();
  });

  it('puts the server number back and says so when the save fails', async () => {
    const app = await renderFeedScreen(<FeedSettingsScreen />);
    await screen.findByText('Every 60 minutes');
    app.server.failNext(busy(), { match: GENERAL, times: 1 });

    await fireEvent.press(screen.getByLabelText('One more Sync interval'));
    expect(await screen.findByText("Couldn't save. Check your connection.", {}, { timeout: 5000 })).toBeTruthy();
    await waitFor(() => expect(screen.getByText('Every 60 minutes')).toBeTruthy());
  });
});

describe('a save that is still running', () => {
  it('keeps a newer interval on screen when an earlier save answers, keeps the spinner, and sends the newer number next', async () => {
    let release: () => void = () => undefined;
    let calls = 0;
    const app = await renderFeedScreen(<FeedSettingsScreen />, {
      setup: (server, fake) =>
        server.put(
          BASE,
          async (request) => {
            calls += 1;
            const minutes = (request.body as { sync_interval: number }).sync_interval;
            // The first save is held open until the test lets it answer.
            if (calls === 1) await new Promise<void>((resolve) => (release = resolve));
            fake.state.general.sync_interval = minutes;
            return ok(structuredClone(fake.state.general));
          },
          { idempotency: 'required' },
        ),
    });
    await screen.findByText('Every 60 minutes');
    const more = screen.getByLabelText('One more Sync interval');

    await fireEvent.press(more);
    await waitFor(() => expect(app.server.requests(GENERAL)).toHaveLength(1), { timeout: 5000 });
    expect(screen.getByLabelText('Saving')).toBeTruthy();

    // A second tap while the first save runs: the spinner stays, the row shows the newer number.
    await fireEvent.press(more);
    expect(screen.getByText('Every 70 minutes')).toBeTruthy();
    expect(screen.getByLabelText('Saving')).toBeTruthy();

    // The first answer lands: the row keeps 70 and does not say "Saved" for a number that is not saved yet.
    await act(async () => release());
    await waitFor(() => expect(app.fake.state.general.sync_interval).toBe(65));
    expect(screen.getByText('Every 70 minutes')).toBeTruthy();
    expect(screen.queryByText('Saved')).toBeNull();
    // The stepper steps from the number on screen, not from the one the first answer holds.
    expect(screen.getByTestId('stepper-value').props.children).toBe(70);

    await waitFor(() => expect(app.server.applied(GENERAL)).toHaveLength(2), { timeout: 5000 });
    expect(app.server.requests(GENERAL)[1].body).toEqual({ sync_interval: 70 });
    expect(await screen.findByText('Saved')).toBeTruthy();
    expect(screen.getByText('Every 70 minutes')).toBeTruthy();
    expect(app.fake.state.general.sync_interval).toBe(70);
  });

  it('makes a scraped switch flipped on the Booking.com screen wait for the save started on the overview, and keeps its change', async () => {
    let release: () => void = () => undefined;
    let calls = 0;
    const app = await renderFeedScreen(
      <>
        <FeedSettingsScreen />
        <SourceScreen slug="booking" />
      </>,
      {
        setup: (server, fake) =>
          server.put(
            `${BASE}/external-reviews`,
            async (request) => {
              calls += 1;
              if (calls === 1) await new Promise<void>((resolve) => (release = resolve));
              Object.assign(fake.state.sources.external, request.body as object);
              return ok(structuredClone(fake.state.sources.external));
            },
            { idempotency: 'required' },
          ),
      },
    );
    await screen.findByRole('switch', { name: 'Agoda' });
    await screen.findByRole('switch', { name: 'Show scraped Booking.com reviews' });

    // Agoda off on the overview; its save is held open.
    await fireEvent.press(screen.getByRole('switch', { name: 'Agoda' }));
    await waitFor(() => expect(app.server.requests(EXTERNAL)).toHaveLength(1));
    expect(app.server.requests(EXTERNAL)[0].body).toEqual({ booking_enabled: false, agoda_enabled: false, holidaycheck_enabled: false });

    // The scraped Booking.com switch on its own screen, before the first answer: it waits.
    await fireEvent.press(screen.getByRole('switch', { name: 'Show scraped Booking.com reviews' }));
    expect(app.server.requests(EXTERNAL)).toHaveLength(1);

    await act(async () => release());
    await waitFor(() => expect(app.server.applied(EXTERNAL)).toHaveLength(2));
    // The second body carries the first change: Agoda stays off.
    expect(app.server.requests(EXTERNAL)[1].body).toEqual({ booking_enabled: true, agoda_enabled: false, holidaycheck_enabled: false });
    expect(app.fake.state.sources.external).toEqual({ booking_enabled: true, agoda_enabled: false, holidaycheck_enabled: false });
  });
});

describe('offline, forbidden, loading and error states', () => {
  it('disables every control and says so while the phone is offline', async () => {
    const app = await renderFeedScreen(<FeedSettingsScreen />);
    await screen.findByText('REVIEW SOURCES');

    await app.setOnline(false);

    expect(await screen.findByText("Offline · settings can't be changed")).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Agoda' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByRole('switch', { name: 'HolidayCheck' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByLabelText('One more Sync interval').props.accessibilityState).toMatchObject({ disabled: true });
    // The values stay readable.
    expect(row('TripAdvisor, On, Key saved')).toBeTruthy();

    await fireEvent.press(screen.getByRole('switch', { name: 'Agoda' }));
    expect(app.server.requests(EXTERNAL)).toHaveLength(0);
  });

  it('shows "You don\'t have access" and asks for nothing without the capability', async () => {
    const app = await renderFeedScreen(<FeedSettingsScreen />, { caps: ['settings.access'] });

    expect(await screen.findByText("You don't have access")).toBeTruthy();
    expect(screen.queryByRole('switch', { name: 'Agoda' })).toBeNull();
    expect(screen.queryByText('REVIEW SOURCES')).toBeNull();
    expect(screen.queryByText('Sync interval')).toBeNull();
    expect(app.server.requests(`GET ${BASE}`)).toHaveLength(0);
  });

  it('shows a skeleton while the first answer is on its way', async () => {
    await renderFeedScreen(<FeedSettingsScreen />, { setup: (server) => server.get(BASE, () => new Promise<never>(() => undefined)) });
    expect(await screen.findByLabelText('Loading')).toBeTruthy();
    expect(screen.queryByText('REVIEW SOURCES')).toBeNull();
  });

  it('shows an error with "Try again" and loads when the second try works', async () => {
    const app = await renderFeedScreen(<FeedSettingsScreen />, {
      setup: (server) => server.failNext(apiError('server_error', 'Something broke.', 500), { match: `GET ${BASE}`, times: 4 }),
    });

    expect(await screen.findByText("Couldn't load feed settings")).toBeTruthy();
    app.server.clearFailures();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('REVIEW SOURCES')).toBeTruthy();
    expect(app.server.requests(`GET ${BASE}`).length).toBeGreaterThanOrEqual(2);
  });

  it('shows "You don\'t have access" when the server answers 403', async () => {
    await renderFeedScreen(<FeedSettingsScreen />, { setup: (server) => server.get(BASE, forbidden()) });
    expect(await screen.findByText("You don't have access")).toBeTruthy();
    expect(screen.queryByText('Try again')).toBeNull();
  });

  it('keeps the data on screen when a refresh fails afterwards', async () => {
    const app = await renderFeedScreen(<FeedSettingsScreen />);
    await screen.findByText('REVIEW SOURCES');
    app.server.get(BASE, () => ok({ not: 'the shape' }));
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: ['feed_settings', 'block'] });
    });
    expect(screen.getByText('REVIEW SOURCES')).toBeTruthy();
  });
});
