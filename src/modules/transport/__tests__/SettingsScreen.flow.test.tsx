/**
 * The settings (`/m/transport/settings`) against the stand-in portal (acceptance 8 and 9): the price per litre, the average use per
 * hour, the tank, the reserve and the departments as the server holds them, with the history of the price; what is wrong is named
 * under its field before anything is sent; saving is online only, sends one request and puts the server's answer where every screen
 * reads it; and the states of a screen (loading, error, offline, forbidden).
 */
import React from 'react';
import { configure, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, type FakeServer } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import { transportKeys } from '../keys';
import { resetTransportOutbox } from '../outbox';
import { MAX_DEPARTMENTS, MAX_DEPARTMENT_NAME } from '../schemas';
import { SettingsScreen } from '../screens/SettingsScreen';
import { pinToday, unpinToday } from '../testing/clock';
import { openScreen, type OpenOptions } from '../testing/open';
import { createPortal, settingsAnswer } from '../testing/portal';
import { press, pressNamed, type } from '../testing/ui';

configure({ asyncUtilTimeout: 8000 });

beforeEach(() => {
  pinToday('2026-11-24T10:00:00+05:00');
  resetNetMonitor();
  resetTransportOutbox();
  resetToasts();
});
afterEach(() => {
  jest.restoreAllMocks();
  unpinToday();
});

const settings = (options: OpenOptions = {}) => openScreen(<SettingsScreen />, options);
const valueOf = (testID: string) => screen.getByTestId(testID).props.value as string;
const saveButton = () => screen.getByRole('button', { name: 'Save' });
const departmentRows = () => screen.getAllByTestId(/^transport-settings-department-/);
const puts = (server: FakeServer) => server.requests('PUT /transport/settings');
/** For a skeleton: it is hidden from screen readers, so it is only found among the hidden elements. */
const HIDDEN = { includeHiddenElements: true } as const;
const SERVER_ERROR = apiError('server_error', 'Something went wrong on our side. Try again in a moment.', 500);

/** Holds a read back until the test lets it go, so a screen can be looked at while it is still loading. */
function holdAnswer() {
  let release: (data: unknown) => void = () => undefined;
  const gate = new Promise<unknown>((resolve) => {
    release = resolve;
  });
  return { wait: () => gate, release: (data: unknown) => release(data) };
}

describe('the settings on screen', () => {
  it('shows the price, the average use per hour, the tank, the reserve and the departments as the server holds them, and the price history', async () => {
    const { server } = await settings();
    expect(await screen.findByTestId('transport-settings-price')).toBeTruthy();
    expect(server.requests('GET /transport/settings')).toHaveLength(1);
    expect(within(screen.getByTestId('transport-settings-nav')).getByText('Settings')).toBeTruthy();
    expect(valueOf('transport-settings-price')).toBe('1.5');
    expect(valueOf('transport-settings-usage')).toBe('40');
    expect(valueOf('transport-settings-tank')).toBe('500');
    expect(valueOf('transport-settings-reserve')).toBe('200');

    // Every department on the list, each with its own way off it.
    expect(departmentRows().map((row) => row.props.testID)).toEqual([
      'transport-settings-department-FO',
      'transport-settings-department-HR',
      'transport-settings-department-ENG',
      'transport-settings-department-HK',
    ]);
    expect(screen.getAllByRole('button', { name: /^Remove / })).toHaveLength(4);

    // The history of the price, the price now on top.
    expect(screen.getByTestId('transport-settings-history-chart').props.accessibilityLabel).toBe('Price per litre. Line chart, 2 values. 1 Jun 2026 $1.20, 1 Oct 2026 $1.50.');
    const now = screen.getByTestId('transport-settings-price-2026-10-01');
    expect(within(now).getByText('The price now')).toBeTruthy();
    expect(within(now).getByText('$1.50')).toBeTruthy();
    expect(screen.getByTestId('transport-settings-price-2026-06-01')).toBeTruthy();

    // Nothing is changed yet, so there is nothing to save.
    expect(saveButton().props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('saves what was changed, online, with one request, and puts the server\'s answer where every screen reads it', async () => {
    const { app, server, portal } = await settings();
    await screen.findByTestId('transport-settings-price');
    await type('transport-settings-price', '1.75');
    await type('transport-settings-tank', '600');
    expect(saveButton().props.accessibilityState).toMatchObject({ disabled: false });

    await pressNamed('Save');
    await waitFor(() => expect(server.applied('PUT /transport/settings')).toHaveLength(1));
    const [sent] = puts(server);
    expect(sent.body).toEqual({ fuel_cost_per_liter: 1.75, avg_fuel_usage_per_hour: 40, tank_capacity: 600, reserve_capacity: 200, departments: ['FO', 'HR', 'ENG', 'HK'] });
    expect(portal.price).toBe(1.75);
    expect(portal.tank).toBe(600);
    expect(await screen.findByText('Settings saved')).toBeTruthy();
    // A new price is a new entry in the history, dated today.
    expect(await screen.findByTestId('transport-settings-price-2026-11-24')).toBeTruthy();
    const cached = app.client.getQueryData<{ data: { tank_capacity: number; fuel_cost_history: unknown[] } }>(transportKeys.settings());
    expect(cached?.data.tank_capacity).toBe(600);
    expect(cached?.data.fuel_cost_history).toHaveLength(3);
    await waitFor(() => expect(app.router?.back).toHaveBeenCalled());
    expect(server.applied('PUT /transport/settings')).toHaveLength(1);
  });

  it('sends a 0 as 0 and keeps every figure the server was not told to change', async () => {
    const { server } = await settings();
    await screen.findByTestId('transport-settings-price');
    await type('transport-settings-reserve', '0');
    await pressNamed('Save');
    await waitFor(() => expect(server.applied('PUT /transport/settings')).toHaveLength(1));
    expect(puts(server)[0].body).toMatchObject({ reserve_capacity: 0, fuel_cost_per_liter: 1.5, avg_fuel_usage_per_hour: 40, tank_capacity: 500 });
  });
});

describe('the departments', () => {
  it('adds one in capitals, as the website keeps them, and takes one off the list', async () => {
    const { server, portal } = await settings();
    await screen.findByTestId('transport-settings-price');

    await type('transport-settings-new-department', '  Dive shop ');
    await pressNamed('Add');
    expect(await screen.findByTestId('transport-settings-department-DIVE SHOP')).toBeTruthy();
    // The field is ready for the next one.
    expect(valueOf('transport-settings-new-department')).toBe('');

    await press('transport-settings-remove-HK');
    expect(screen.queryByTestId('transport-settings-department-HK')).toBeNull();
    expect(departmentRows()).toHaveLength(4);

    await pressNamed('Save');
    await waitFor(() => expect(server.applied('PUT /transport/settings')).toHaveLength(1));
    expect((puts(server)[0].body as { departments: string[] }).departments).toEqual(['FO', 'HR', 'ENG', 'DIVE SHOP']);
    expect(portal.departments).toEqual(['FO', 'HR', 'ENG', 'DIVE SHOP']);
  });

  it('refuses one that is empty, already on the list or too long, under the field, and changes nothing on the server', async () => {
    const { server } = await settings();
    await screen.findByTestId('transport-settings-price');

    await type('transport-settings-new-department', '   ');
    await pressNamed('Add');
    expect(await screen.findByText('Type a name for the department.')).toBeTruthy();

    // The website keeps the names in capitals, so "hr" is HR.
    await type('transport-settings-new-department', ' hr ');
    await pressNamed('Add');
    expect(await screen.findByText('HR is already on the list.')).toBeTruthy();
    // What was typed stays, to be corrected.
    expect(valueOf('transport-settings-new-department')).toBe(' hr ');

    await type('transport-settings-new-department', 'x'.repeat(MAX_DEPARTMENT_NAME + 1));
    await pressNamed('Add');
    expect(await screen.findByText(`Keep the name to ${MAX_DEPARTMENT_NAME} characters.`)).toBeTruthy();

    expect(departmentRows()).toHaveLength(4);
    expect(puts(server)).toHaveLength(0);
  });

  it('holds at most the number of departments the server holds', async () => {
    const full = Array.from({ length: MAX_DEPARTMENTS }, (_, index) => `DEPT ${index + 1}`);
    await settings({ portal: { departments: full } });
    await screen.findByTestId('transport-settings-new-department');
    await type('transport-settings-new-department', 'ONE MORE');
    await pressNamed('Add');
    expect(await screen.findByText(`The list can hold ${MAX_DEPARTMENTS} departments.`)).toBeTruthy();
    expect(departmentRows()).toHaveLength(MAX_DEPARTMENTS);
  });
});

describe('what is wrong is named under its field', () => {
  it('a number that is not one, or over the limit of the server', async () => {
    const { server } = await settings();
    await screen.findByTestId('transport-settings-price');
    await type('transport-settings-price', 'free');
    await type('transport-settings-tank', '-5');
    await type('transport-settings-usage', '100001');
    await pressNamed('Save');

    expect(await screen.findByText('Enter the price per litre as a number, 0 or more.')).toBeTruthy();
    expect(screen.getByText('Enter the tank capacity as a number, 0 or more.')).toBeTruthy();
    expect(screen.getByText('That is more than the server can hold.')).toBeTruthy();
    expect(screen.getByTestId('transport-settings-price').props.accessibilityHint).toBe('Enter the price per litre as a number, 0 or more.');
    expect(puts(server)).toHaveLength(0);
  });

  it("the server's own refusal, under the field it names", async () => {
    const sentence = 'The tank capacity must be 100000 or less.';
    const { server, portal } = await settings({
      customize: (fake) => fake.failNext(apiError('validation_failed', 'Please check the form.', 422, { fields: { tank_capacity: [sentence] } }), { match: 'PUT /transport/settings' }),
    });
    await screen.findByTestId('transport-settings-price');
    await type('transport-settings-tank', '600');
    await pressNamed('Save');
    expect(await screen.findByText(sentence)).toBeTruthy();
    expect(screen.getByTestId('transport-settings-tank').props.accessibilityHint).toBe(sentence);
    expect(portal.tank).toBe(500);

    // Corrected, the same change goes through.
    await type('transport-settings-tank', '550');
    await pressNamed('Save');
    await waitFor(() => expect(server.applied('PUT /transport/settings')).toHaveLength(1));
    expect(portal.tank).toBe(550);
  });

  it("a refusal that names no field is said in the server's words, and the form stays", async () => {
    const { app, server, portal } = await settings();
    await screen.findByTestId('transport-settings-price');
    await type('transport-settings-tank', '600');
    // The right was taken away while the form was open.
    portal.forbidden = true;
    await pressNamed('Save');
    expect(await screen.findByText("You don't have access to this.")).toBeTruthy();
    expect(screen.getByTestId('transport-settings-tank')).toBeTruthy();
    expect(app.router?.back).not.toHaveBeenCalled();
    expect(portal.tank).toBe(500);
    expect(puts(server)).toHaveLength(1);
    expect(puts(server)[0].status).toBe(403);
  });
});

describe('saving needs a connection', () => {
  it('says so, keeps what was typed, and sends nothing', async () => {
    const { app, server } = await settings();
    await screen.findByTestId('transport-settings-price');
    await type('transport-settings-price', '1.75');
    await app.setOnline(false);
    expect(await screen.findByTestId('transport-settings-offline')).toBeTruthy();
    expect(screen.getByText('Changes to the settings need a connection.')).toBeTruthy();
    expect(saveButton().props.accessibilityState).toMatchObject({ disabled: true });
    expect(valueOf('transport-settings-price')).toBe('1.75');
    expect(puts(server)).toHaveLength(0);
  });
});

describe('leaving the screen', () => {
  it('asks before leaving with changes that were not saved, and keeps them when the person stays', async () => {
    const { app, server } = await settings();
    await screen.findByTestId('transport-settings-price');
    await type('transport-settings-price', '1.75');
    await pressNamed('Cancel');
    expect(await screen.findByText('Discard your changes?')).toBeTruthy();
    await pressNamed('Keep editing');
    await waitFor(() => expect(screen.queryByText('Discard your changes?')).toBeNull());
    expect(valueOf('transport-settings-price')).toBe('1.75');
    expect(app.router?.back).not.toHaveBeenCalled();

    await pressNamed('Cancel');
    await pressNamed('Discard');
    await waitFor(() => expect(app.router?.back).toHaveBeenCalled());
    expect(puts(server)).toHaveLength(0);
  });

  it('closes at once when nothing was changed', async () => {
    const { app, server } = await settings();
    await screen.findByTestId('transport-settings-price');
    await pressNamed('Cancel');
    await waitFor(() => expect(app.router?.back).toHaveBeenCalled());
    expect(screen.queryByText('Discard your changes?')).toBeNull();
    expect(puts(server)).toHaveLength(0);
  });
});

describe('the states of the screen', () => {
  it('draws a skeleton with the footprint of the form while it loads', async () => {
    const answer = holdAnswer();
    const data = settingsAnswer(createPortal());
    await settings({
      customize: (server) => {
        server.get('/transport/settings', async () => answer.wait().then(() => data));
      },
    });
    expect(screen.getByTestId('transport-settings-skeleton', HIDDEN)).toBeTruthy();
    expect(screen.queryByTestId('transport-settings-price')).toBeNull();
    answer.release(data);
    expect(await screen.findByTestId('transport-settings-price')).toBeTruthy();
    expect(screen.queryByTestId('transport-settings-skeleton', HIDDEN)).toBeNull();
  });

  it('offers Try again when the settings cannot be loaded, and loads them on the second try', async () => {
    const { server } = await settings({ customize: (fake) => fake.failNext(SERVER_ERROR, { match: 'GET /transport/settings' }) });
    expect(await screen.findByTestId('transport-settings-error')).toBeTruthy();
    expect(screen.getByText("Couldn't load the settings")).toBeTruthy();
    expect(screen.getByText('Something went wrong on our side. Try again in a moment.')).toBeTruthy();
    expect(screen.queryByTestId('transport-settings-price')).toBeNull();
    await pressNamed('Try again');
    expect(await screen.findByTestId('transport-settings-price')).toBeTruthy();
    expect(server.requests('GET /transport/settings')).toHaveLength(2);
  });

  it('with no connection and nothing saved, it says so and offers Try again, which changes nothing while offline', async () => {
    const { server } = await settings({ offline: true });
    expect(await screen.findByTestId('transport-settings-error')).toBeTruthy();
    expect(screen.getByTestId('transport-settings-offline')).toBeTruthy();
    expect(screen.getByText('Check your connection and try again.')).toBeTruthy();
    await pressNamed('Try again');
    expect(screen.getByTestId('transport-settings-error')).toBeTruthy();
    expect(server.requests('GET /transport/settings')).toHaveLength(0);
  });

  it('shows the forbidden state when the server refuses the person', async () => {
    await settings({ portal: { forbidden: true } });
    expect(await screen.findByTestId('transport-settings-forbidden')).toBeTruthy();
    expect(screen.getByText("You don't have access")).toBeTruthy();
    expect(screen.queryByTestId('transport-settings-price')).toBeNull();
    expect(screen.queryByTestId('transport-settings-error')).toBeNull();
  });

  it("shows the forbidden state without asking the server when the person does not hold transport.access", async () => {
    const { server } = await settings({ caps: [] });
    expect(await screen.findByTestId('transport-settings-forbidden')).toBeTruthy();
    expect(server.requests('GET /transport/settings')).toHaveLength(0);
  });
});
