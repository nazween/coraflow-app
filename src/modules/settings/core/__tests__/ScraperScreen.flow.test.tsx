/**
 * Scraper (SET-25) through the harness: four source cards (a switch that saves as it is flipped, and the fields the portal
 * lists), a form with "Save" in the bar that sends only what changed, a write-only Google API key that never comes back, a
 * read-only "Last run" row, a link to the website, and NO run control (decision D19).
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import { Linking } from 'react-native';

import { apiError, validationFailed } from '@/testing';
import { setHapticsEnabled } from '@/ui';

import { ScraperScreen, changesOf, isWebAddress, resultLine } from '../screens/ScraperScreen';
import { scraperSchema } from '../schemas';
import { BASE, initialState } from '../testing/fakeSettings';
import { renderSettingsScreen } from '../testing/render';

const GET = `GET ${BASE}/scraper`;
const PUT = `PUT ${BASE}/scraper`;
const RUN_URL = 'https://portal.example.test/company/settings/page?tab=scraper';

/** A promise a test settles by hand, so a save can be held while the screen is looked at. */
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

beforeEach(() => {
  setHapticsEnabled(true);
  jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
});

afterEach(() => {
  jest.restoreAllMocks();
});

const toggle = (name: string) => screen.getByRole('switch', { name });
const checked = (name: string) => toggle(name).props.accessibilityState.checked;
const input = (label: string) => screen.getByLabelText(label);
const type = async (label: string, text: string) => fireEvent.changeText(input(label), text);
const save = () => screen.getByRole('button', { name: /^Sav(e|ing…)$/ });
const saveDisabled = () => Boolean(save().props.accessibilityState?.disabled);

async function open(options: Parameters<typeof renderSettingsScreen>[1] = {}) {
  const app = await renderSettingsScreen(<ScraperScreen />, options);
  await screen.findByRole('switch', { name: 'HolidayCheck' });
  return app;
}

describe('the four source cards', () => {
  it('show each source with its switch and its fields, as the portal lists them', async () => {
    await open();

    expect(screen.getAllByRole('switch')).toHaveLength(4);
    expect(checked('HolidayCheck')).toBe(true);
    expect(checked('Booking.com')).toBe(true);
    expect(checked('Agoda')).toBe(false);
    expect(checked('Google Places')).toBe(true);
    expect(screen.getAllByText('Web scraper')).toHaveLength(2);
    expect(screen.getByText('Session scraper')).toBeTruthy();

    expect(input('HolidayCheck Hotel ID').props.value).toBe('hotel-id-text');
    expect(input('Booking.com Hotel page name').props.value).toBe('');
    expect(input('Booking.com Country code').props.value).toBe('mv');
    expect(input('Agoda Property ID').props.value).toBe('123456');
    expect(input('Agoda Hotel URL').props.value).toBe('https://agoda.example.test/hotel');
    expect(input('Google Places Place ID').props.value).toBe('place-id-text');
  });

  it('keep the Google API key write-only: an empty box that says a key is saved', async () => {
    await open();

    const key = input('Google Places API key');
    expect(key.props.value).toBe('');
    expect(key.props.placeholder).toBe('Saved · type to replace');
    expect(key.props.secureTextEntry).toBe(true);
    expect(screen.getByText('Write-only. Leave it empty to keep the saved key.')).toBeTruthy();
  });
});

describe('a switch', () => {
  it('saves as it is flipped and sends that source alone, with an idempotency key', async () => {
    const app = await open();

    await fireEvent.press(toggle('Agoda'));

    await waitFor(() => expect(app.server.applied(PUT)).toHaveLength(1));
    const [sent] = app.server.requests(PUT);
    expect(sent.body).toEqual({ sources: { agoda: { enabled: true } } });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(sent.bearer).toBe(app.token);
    expect(await screen.findByText('Saved')).toBeTruthy();
    expect(app.fake.state.scraper.agoda.enabled).toBe(true);
    expect(checked('Agoda')).toBe(true);
  });

  it('springs back with an error haptic and the toast when the save fails', async () => {
    const app = await open();
    app.server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: PUT, times: 1 });

    await fireEvent.press(toggle('Booking.com'));

    expect(await screen.findByText("Couldn't save. Check your connection.")).toBeTruthy();
    await waitFor(() => expect(checked('Booking.com')).toBe(true));
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Error);
    expect(app.fake.state.scraper.booking.enabled).toBe(true);
  });

  it('tells the top list how many sources are on', async () => {
    const app = await open();
    app.client.setQueryData(['settings', 'overview'], { data: app.fake.overview(), meta: {} });

    await fireEvent.press(toggle('Agoda'));
    await waitFor(() => expect(app.server.applied(PUT)).toHaveLength(1));

    await waitFor(() => {
      const cached = app.client.getQueryData<{ data: { scraper: { sources_enabled: number } } }>(['settings', 'overview']);
      expect(cached?.data.scraper.sources_enabled).toBe(4);
    }, { timeout: 4000 });
  });
});

describe('the fields', () => {
  it('keep Save grey until something is typed', async () => {
    await open();
    expect(saveDisabled()).toBe(true);

    await type('Google Places Place ID', 'new-place');
    await waitFor(() => expect(saveDisabled()).toBe(false));
  });

  it('send only what changed, per source, and nothing for the sources that were not touched', async () => {
    const app = await open();
    await type('Google Places Place ID', 'new-place');
    await type('Booking.com Hotel page name', 'test-booking-page');
    await waitFor(() => expect(saveDisabled()).toBe(false));

    await fireEvent.press(save());

    await waitFor(() => expect(app.server.applied(PUT)).toHaveLength(1));
    const [sent] = app.server.requests(PUT);
    expect(sent.body).toEqual({ sources: { google: { place_id: 'new-place' }, booking: { hotel_pagename: 'test-booking-page' } } });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(await screen.findByText('Scraper settings saved')).toBeTruthy();
    expect(app.fake.state.scraper.google.values.place_id).toBe('new-place');
    // The values shown are what the portal answered, and Save is quiet again.
    expect(input('Google Places Place ID').props.value).toBe('new-place');
    await waitFor(() => expect(saveDisabled()).toBe(true));
  });

  it('locks the text fields while the save is out, so nothing typed then is lost', async () => {
    const app = await open();
    await type('Google Places Place ID', 'held-place');
    await waitFor(() => expect(saveDisabled()).toBe(false));
    const hold = deferred();
    app.fake.gate = hold.promise;

    await fireEvent.press(save());

    await waitFor(() => expect(save().props.accessibilityState).toMatchObject({ disabled: true }));
    expect(input('Google Places Place ID').props.editable).toBe(false);
    expect(input('Booking.com Hotel page name').props.editable).toBe(false);

    await act(async () => {
      hold.resolve();
    });
    expect(await screen.findByText('Scraper settings saved')).toBeTruthy();
    expect(app.fake.state.scraper.google.values.place_id).toBe('held-place');
    await waitFor(() => expect(input('Google Places Place ID').props.editable).toBe(true));
  });

  it('send a new Google API key once, and never show it again', async () => {
    const marker = 'AbC123-marker-key';
    const app = await open();
    await type('Google Places API key', marker);
    await waitFor(() => expect(saveDisabled()).toBe(false));

    await fireEvent.press(save());

    await waitFor(() => expect(app.server.applied(PUT)).toHaveLength(1));
    expect(app.server.requests(PUT)[0].body).toEqual({ sources: { google: { api_key: marker } } });
    expect(app.fake.secrets.google).toBe(marker);
    await screen.findByText('Scraper settings saved');

    // The box is empty again and nothing on screen holds the key.
    await waitFor(() => expect(input('Google Places API key').props.value).toBe(''));
    expect(screen.queryByDisplayValue(marker)).toBeNull();
    expect(screen.queryByText(marker)).toBeNull();
    expect(JSON.stringify(app.client.getQueryCache().getAll().map((query) => query.state.data))).not.toContain(marker);
  });

  it('leave an empty key box alone: nothing is sent for the key', async () => {
    const app = await open();
    await type('Google Places Place ID', 'new-place');
    await waitFor(() => expect(saveDisabled()).toBe(false));

    await fireEvent.press(save());
    await waitFor(() => expect(app.server.applied(PUT)).toHaveLength(1));

    expect(JSON.stringify(app.server.requests(PUT)[0].body)).not.toContain('api_key');
  });

  it.each([
    ['Booking.com Country code', 'mvx', 'Use the two-letter country code.'],
    ['Agoda Property ID', '12a', 'Use digits only (up to 12).'],
    ['Agoda Hotel URL', 'agoda dot com', 'Enter a web address that starts with http:// or https://.'],
    ['Google Places API key', 'key with space', 'Use up to 255 letters, digits or symbols, with no spaces.'],
    ['HolidayCheck Hotel ID', '', 'Enter a value, or leave it as it was.'],
  ])('%s = "%s" is refused with a message, and nothing is sent', async (label, text, message) => {
    const app = await open();
    await type(label, text);
    await waitFor(() => expect(saveDisabled()).toBe(false));

    await fireEvent.press(save());

    expect(await screen.findByText(message)).toBeTruthy();
    expect(app.server.requests(PUT)).toHaveLength(0);
  });

  it('puts a 422 under the field it names, with no toast', async () => {
    const app = await open();
    app.server.failNext(validationFailed({ 'sources.booking.hotel_cc': ['The country code is not known.'] }), { match: PUT, times: 1 });
    await type('Booking.com Country code', 'mx');
    await waitFor(() => expect(saveDisabled()).toBe(false));

    await fireEvent.press(save());

    expect(await screen.findByText('The country code is not known.')).toBeTruthy();
    expect(input('Booking.com Country code').props.value).toBe('mx');
    expect(screen.queryByText('Scraper settings saved')).toBeNull();
  });

  it('shows a toast when the save fails for another reason, and Save works again', async () => {
    const app = await open();
    app.server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: PUT, times: 1 });
    await type('Google Places Place ID', 'new-place');
    await waitFor(() => expect(saveDisabled()).toBe(false));

    await fireEvent.press(save());

    expect(await screen.findByText('Something went wrong on our side. Try again in a moment.')).toBeTruthy();
    await waitFor(() => expect(saveDisabled()).toBe(false));
    await fireEvent.press(save());
    await waitFor(() => expect(app.server.applied(PUT)).toHaveLength(1));
  });
});

describe('Last run and the website', () => {
  it('shows the last run read-only, with what it imported', async () => {
    await open();

    const row = screen.getByTestId('scraper-last-run');
    expect(within(row).getByText('Last run')).toBeTruthy();
    expect(within(row).getByText('22 Nov 2026, 06:00')).toBeTruthy();
    expect(within(row).getByText('Imported 7 · Updated 2 · Errors 1')).toBeTruthy();
    // Read-only: it is not a button.
    expect(screen.queryByRole('button', { name: /last run/i })).toBeNull();
  });

  it('says "Never" when the scrapers have not run', async () => {
    const state = initialState();
    state.lastRun = null;
    await open({ state });

    expect(within(screen.getByTestId('scraper-last-run')).getByText('Never')).toBeTruthy();
  });

  it('has a link that opens the portal page in the browser, and no way to run the scrapers from the app', async () => {
    const app = await open();

    const link = screen.getByRole('link', { name: 'Run on the website' });
    await fireEvent.press(link);

    expect(Linking.openURL).toHaveBeenCalledWith(RUN_URL);
    // Nothing is sent to the portal for it.
    expect(app.server.requests('POST /admin/settings/scraper')).toHaveLength(0);
    expect(app.server.requests(PUT)).toHaveLength(0);

    // No run control: the only things named "run" are the Last run row and this link.
    const runny = [...screen.queryAllByRole('button', { name: /run/i }), ...screen.queryAllByRole('link', { name: /run/i })];
    expect(runny).toHaveLength(1);
    expect(screen.queryByText(/run now/i)).toBeNull();
    expect(screen.queryByText(/run all/i)).toBeNull();
    expect(screen.getByText("The portal runs the scrapers every day. The app can't run them: use the website to run them now.")).toBeTruthy();
  });

  it.each([[null], ['javascript:alert(1)'], ['portal.example.test/page']])('shows no link when the portal gave %j as the address', async (runUrl) => {
    const state = initialState();
    state.runUrl = runUrl;
    await open({ state });

    expect(screen.queryByRole('link', { name: 'Run on the website' })).toBeNull();
    expect(screen.queryByText('Run on the website')).toBeNull();
  });
});

describe('the pure helpers', () => {
  it('open only a web address', () => {
    expect(isWebAddress(RUN_URL)).toBe(true);
    expect(isWebAddress('http://portal.example.test/x')).toBe(true);
    for (const bad of [null, undefined, '', 'javascript:alert(1)', 'tel:123', 'portal.example.test/x', 'https://a b']) expect(isWebAddress(bad)).toBe(false);
  });

  it('word the last result, leaving out what the portal did not count', () => {
    expect(resultLine(null)).toBeUndefined();
    expect(resultLine({ imported: 7, updated: 2, errors: 1, ran_at: null })).toBe('Imported 7 · Updated 2 · Errors 1');
    expect(resultLine({ imported: 0, updated: null, errors: null, ran_at: null })).toBe('Imported 0');
    expect(resultLine({ imported: null, updated: null, errors: null, ran_at: null })).toBeUndefined();
  });

  it('turn the form into per-source changes: a secret only when typed, a text key only when it differs', () => {
    const parsed = scraperSchema.parse({
      sources: [
        {
          id: 'google',
          label: 'Google Places',
          kind: 'API',
          enabled: true,
          fields: [
            { key: 'api_key', label: 'API key', secret: true, value: null, configured: true },
            { key: 'place_id', label: 'Place ID', secret: false, value: 'old', configured: true },
          ],
        },
        { id: 'agoda', label: 'Agoda', kind: '', enabled: false, fields: [{ key: 'property_id', label: 'Property ID', secret: false, value: null, configured: false }] },
      ],
      sources_enabled: 1,
      last_run: null,
      last_result: null,
      run_url: null,
    });

    expect(changesOf(parsed.sources, { google__api_key: '', google__place_id: 'old', agoda__property_id: '' })).toEqual({});
    expect(changesOf(parsed.sources, { google__api_key: ' k ', google__place_id: 'old', agoda__property_id: '' })).toEqual({ google: { api_key: 'k' } });
    expect(changesOf(parsed.sources, { google__api_key: '', google__place_id: 'new', agoda__property_id: '42' })).toEqual({
      google: { place_id: 'new' },
      agoda: { property_id: '42' },
    });
  });
});

describe('the states of a screen', () => {
  it('greys every control and Save while the phone is offline, with the values still readable', async () => {
    const app = await open();
    await app.setOnline(false);

    expect(await screen.findByText("Offline · settings can't be changed")).toBeTruthy();
    for (const node of screen.getAllByRole('switch')) expect(node.props.accessibilityState).toMatchObject({ disabled: true });
    expect(input('Google Places Place ID').props.editable).toBe(false);
    expect(input('Google Places Place ID').props.value).toBe('place-id-text');
    expect(saveDisabled()).toBe(true);
    await fireEvent.press(toggle('Agoda'));
    expect(app.server.requests(PUT)).toHaveLength(0);
  });

  it('shows nothing and asks for nothing without settings.access', async () => {
    const app = await renderSettingsScreen(<ScraperScreen />, { caps: [] });

    expect(await screen.findByText("You don't have access")).toBeTruthy();
    expect(screen.queryAllByRole('switch')).toHaveLength(0);
    expect(app.server.requests(GET)).toHaveLength(0);
  });

  it('says the settings could not load, with Try again', async () => {
    await renderSettingsScreen(<ScraperScreen />, {
      setup: (server) => server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: GET, times: 1 }),
    });

    expect(await screen.findByText("Couldn't load the scraper settings")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('switch', { name: 'HolidayCheck' })).toBeTruthy();
  });
});
