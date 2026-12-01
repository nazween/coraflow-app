/**
 * The settings pages through the harness (acceptance 2, 4 and 5): the list and where each row leads; a settings round trip that
 * leaves every part not touched as it was loaded; the server's sentence shown by the section that caused it; nothing sent while
 * offline; and the states of plan 9.6.
 */
import React from 'react';
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { getSession, useSessionStore } from '@/lib/auth';
import { resetNetMonitor } from '@/lib/net';
import { Button, Text } from '@/ui';
import { apiError, createFakeServer } from '@/testing';

import { fsmsKeys } from '../../keys';
import { ChecklistScreen } from '../screens/ChecklistScreen';
import { FormsScreen } from '../screens/FormsScreen';
import { LimitsScreen } from '../screens/LimitsScreen';
import { OutletsScreen } from '../screens/OutletsScreen';
import { RosterScreen } from '../screens/RosterScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { TimesScreen } from '../screens/TimesScreen';
import { UnitsScreen } from '../screens/UnitsScreen';
import { useSendSave, useSettingsForbidden } from '../hooks';
import { limitsPayload, type SettingsSaveBody } from '../payloads';
import { resetSharedRetryKeys } from '../retryKey';
import { FORM_TIMES, LIMITS, SERVICE_TIMES, SETTINGS_OUTLETS } from '../testing/fixtures';
import { COOK_CAPS, VERIFIER_CAPS, openAdmin, type Opened } from '../testing/open';

configure({ asyncUtilTimeout: 4000 });

beforeEach(() => {
  resetNetMonitor();
  resetSharedRetryKeys();
});

/** One save of the whole limits, as the limits page sends it. */
const limit = limitsPayload(LIMITS);

/** The one write the server applied. */
const saved = async (admin: { writes: { action: string; body: unknown }[] }, count = 1) => {
  await waitFor(() => expect(admin.writes).toHaveLength(count));
  return admin.writes.map((write) => write.body);
};

/** Asks the server for the settings again, as a pull to refresh, a notice or the app coming back to the front does. */
const refetchSettings = async (app: Opened['app']) => {
  await act(async () => {
    await app.client.refetchQueries({ queryKey: fsmsKeys.settings() });
  });
};

describe('the settings list', () => {
  it('lists every section with what it holds, and opens the page of each', async () => {
    const { app } = await openAdmin(<SettingsScreen />);
    await screen.findByTestId('fsms-settings-limits');

    expect(within(screen.getByTestId('fsms-settings-access')).getByText('4 people · 2 verify')).toBeTruthy();
    expect(within(screen.getByTestId('fsms-settings-outlets')).getByText('2 outlets · 1 switched off')).toBeTruthy();
    expect(within(screen.getByTestId('fsms-settings-units')).getByText('3 pieces of equipment · 1 switched off')).toBeTruthy();
    expect(within(screen.getByTestId('fsms-settings-limits')).getByText('5 groups · 2 limits changed from the defaults')).toBeTruthy();
    expect(within(screen.getByTestId('fsms-settings-checklist')).getByText('4 areas · 1 switched off')).toBeTruthy();
    expect(within(screen.getByTestId('fsms-settings-roster')).getByText('2 team members · 1 switched off')).toBeTruthy();

    for (const [page, route] of [
      ['access', '/m/fsms/settings/access'],
      ['outlets', '/m/fsms/settings/outlets'],
      ['forms', '/m/fsms/settings/forms'],
      ['units', '/m/fsms/settings/units'],
      ['service-times', '/m/fsms/settings/service-times'],
      ['limits', '/m/fsms/settings/limits'],
      ['checklist', '/m/fsms/settings/checklist'],
      ['roster', '/m/fsms/settings/roster'],
    ] as const) {
      await fireEvent.press(screen.getByTestId(`fsms-settings-${page}`));
      expect(app.router?.push).toHaveBeenCalledWith(route);
    }
  });

  it('shows loading rows first, and the list once the settings are on the phone', async () => {
    await openAdmin(<SettingsScreen />);
    expect(await screen.findByTestId('fsms-settings-limits')).toBeTruthy();
    expect(screen.queryByTestId('fsms-settings-load-skeleton')).toBeNull();
  });
});

describe('limits: a settings round trip', () => {
  it('loads, changes one limit, and saves every group and every key with only that one changed', async () => {
    const { admin } = await openAdmin(<LimitsScreen />);
    const field = await screen.findByTestId('fsms-limits-chiller:target');

    // What the record forms say is under each limit.
    expect(screen.getByText('Default 5')).toBeTruthy();
    await fireEvent.changeText(field, '3');
    await fireEvent.press(screen.getByTestId('fsms-limits-save-button'));

    expect(await saved(admin)).toStrictEqual([{ section: 'limits', limits: { ...LIMITS, chiller: { target: 3, op_limit: 8 } } }]);
    // Every limit that was not touched is saved as it was loaded, and so is every other section of the settings.
    expect(admin.settings.limits.ph_meter).toEqual({ tolerance: 0.2 });
    expect(admin.settings.limits.thawing).toEqual(LIMITS.thawing);
    expect(admin.settings.outlets).toEqual(SETTINGS_OUTLETS);
    expect(admin.settings.form_times).toEqual(FORM_TIMES);

    // Nothing is left to save.
    await waitFor(() => expect(screen.getByTestId('fsms-limits-save-button')).toBeDisabled());
    expect(admin.reads.settings_get).toBe(1);
  });

  it('puts a minimum and a maximum on one row, with their unit', async () => {
    await openAdmin(<LimitsScreen />);
    await screen.findByTestId('fsms-limits-chiller:target');

    expect(screen.getByText('Wash (°C)')).toBeTruthy();
    expect(screen.getByText('Default 55 to 70')).toBeTruthy();
    expect(screen.getByTestId('fsms-limits-dishwasher:wash_min')).toBeTruthy();
    expect(screen.getByTestId('fsms-limits-dishwasher:wash_max')).toBeTruthy();
    expect(screen.getByText('Chiller')).toBeTruthy();
    expect(screen.getByText('Thawing')).toBeTruthy();
  });

  it('refuses a limit that is not a number with the words the server uses, and sends nothing', async () => {
    const { admin } = await openAdmin(<LimitsScreen />);
    await fireEvent.changeText(await screen.findByTestId('fsms-limits-freezer:target'), 'cold');

    expect(await screen.findByText('freezer / target must be a number')).toBeTruthy();
    expect(screen.getByTestId('fsms-limits-save-button')).toBeDisabled();
    expect(admin.writes).toHaveLength(0);
  });

  it("shows the server's sentence on the limits when it refuses the save", async () => {
    const { admin } = await openAdmin(<LimitsScreen />, {
      admin: { refuseSave: { settings_save: { message: 'chiller / target must be a number' } } },
    });
    await fireEvent.changeText(await screen.findByTestId('fsms-limits-chiller:target'), '3');
    await fireEvent.press(screen.getByTestId('fsms-limits-save-button'));

    expect(await screen.findByTestId('fsms-limits-save-error')).toBeTruthy();
    expect(within(screen.getByTestId('fsms-limits-save-error')).getByText('chiller / target must be a number')).toBeTruthy();
    expect(admin.writes).toHaveLength(0);
  });

  it('sends nothing while the phone is offline', async () => {
    const { app, admin } = await openAdmin(<LimitsScreen />);
    await fireEvent.changeText(await screen.findByTestId('fsms-limits-chiller:target'), '3');
    await app.setOnline(false);

    expect(screen.getByTestId('fsms-limits-save-button')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('fsms-limits-save-button'));
    expect(admin.writes).toHaveLength(0);
  });

  it('keeps the limits on screen offline, and says Try again when they cannot be loaded', async () => {
    const server = createFakeServer();
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /fsms/read/settings_get', times: 3 });
    const { app } = await openAdmin(<LimitsScreen />, { server });
    expect(await screen.findByTestId('fsms-limits-load-error')).toBeTruthy();

    server.clearFailures();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    const field = await screen.findByTestId('fsms-limits-chiller:target');

    await app.setOnline(false);
    expect(field).toBeTruthy();
    expect(screen.getByTestId('fsms-limits-offline-banner')).toBeTruthy();
  });

  it('takes newer limits the server has while the page is open, and does not put an older one back', async () => {
    const { app, admin } = await openAdmin(<LimitsScreen />);
    await screen.findByTestId('fsms-limits-chiller:target');
    expect(screen.getByTestId('fsms-limits-freezer:target')).toHaveDisplayValue('-18');

    // Another admin saves a new freezer target; the page asks for the settings again.
    admin.settings.limits.freezer.target = -20;
    await refetchSettings(app);
    expect(admin.reads.settings_get).toBe(2);
    await waitFor(() => expect(screen.getByTestId('fsms-limits-freezer:target')).toHaveDisplayValue('-20'));

    await fireEvent.changeText(screen.getByTestId('fsms-limits-chiller:target'), '3');
    await fireEvent.press(screen.getByTestId('fsms-limits-save-button'));

    const [body] = await saved(admin);
    expect(body).toStrictEqual({ section: 'limits', limits: { ...LIMITS, chiller: { target: 3, op_limit: 8 }, freezer: { target: -20, op_limit: -15 } } });
  });

  it('keeps a typed limit when newer settings come, and refreshes the ones not touched', async () => {
    const { app, admin } = await openAdmin(<LimitsScreen />);
    await fireEvent.changeText(await screen.findByTestId('fsms-limits-chiller:target'), '3');

    admin.settings.limits.freezer.target = -20;
    await refetchSettings(app);
    await waitFor(() => expect(screen.getByTestId('fsms-limits-freezer:target')).toHaveDisplayValue('-20'));
    expect(screen.getByTestId('fsms-limits-chiller:target')).toHaveDisplayValue('3');
    expect(screen.getByTestId('fsms-limits-save-button')).not.toBeDisabled();

    await fireEvent.press(screen.getByTestId('fsms-limits-save-button'));
    const [body] = await saved(admin);
    expect(body).toMatchObject({ limits: { chiller: { target: 3 }, freezer: { target: -20 } } });
  });

  it('keeps the form and what was typed when asking for the settings again fails, and says so', async () => {
    const { app, server } = await openAdmin(<LimitsScreen />);
    await fireEvent.changeText(await screen.findByTestId('fsms-limits-chiller:target'), '3');

    server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /fsms/read/settings_get' });
    await refetchSettings(app);

    expect(await screen.findByTestId('fsms-limits-load-stale')).toBeTruthy();
    expect(screen.queryByTestId('fsms-limits-load-error')).toBeNull();
    expect(screen.getByTestId('fsms-limits-chiller:target')).toHaveDisplayValue('3');
    expect(screen.getByTestId('fsms-limits-save-button')).not.toBeDisabled();

    // Try again in the banner asks once more; the typed value is still there.
    await fireEvent.press(within(screen.getByTestId('fsms-limits-load-stale')).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByTestId('fsms-limits-load-stale')).toBeNull());
    expect(screen.getByTestId('fsms-limits-chiller:target')).toHaveDisplayValue('3');
  });

  it('is the forbidden state when asking for the settings again is refused', async () => {
    const { app, server } = await openAdmin(<LimitsScreen />);
    await screen.findByTestId('fsms-limits-chiller:target');

    server.failNext(apiError('forbidden', 'FSMS admins only', 403), { match: 'GET /fsms/read/settings_get' });
    await refetchSettings(app);

    expect(await screen.findByTestId('fsms-limits-load-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('fsms-limits-chiller:target')).toBeNull();
  });

  it("keeps the settings off the phone's disk", async () => {
    const { app } = await openAdmin(<LimitsScreen />);
    await screen.findByTestId('fsms-limits-chiller:target');
    expect(app.client.getQueryCache().find({ queryKey: fsmsKeys.settings() })?.meta).toMatchObject({ persist: false });
  });
});

describe('check times', () => {
  it("saves the service starts with every record form's check times, the ones not opened as they were loaded", async () => {
    const { admin } = await openAdmin(<TimesScreen />);
    await fireEvent.changeText(await screen.findByTestId('fsms-times-temp_log'), '05:00, 13:00, 21:00');
    await fireEvent.press(screen.getByTestId('fsms-times-save-button'));

    expect(await saved(admin)).toStrictEqual([
      { section: 'times', service_times: SERVICE_TIMES, form_times: { ...FORM_TIMES, temp_log: ['05:00', '13:00', '21:00'] } },
    ]);
    expect(admin.settings.form_times.dishwasher_temp).toEqual(['10:00', '15:00']);
  });

  it('sends the times the server has now for a form not touched, after the settings were asked for again', async () => {
    const { app, admin } = await openAdmin(<TimesScreen />);
    await screen.findByTestId('fsms-times-temp_log');

    admin.settings.form_times.dishwasher_temp = ['09:00'];
    await refetchSettings(app);
    await waitFor(() => expect(screen.getByTestId('fsms-times-dishwasher_temp')).toHaveDisplayValue('09:00'));

    await fireEvent.changeText(screen.getByTestId('fsms-times-temp_log'), '05:00, 13:00, 21:00');
    await fireEvent.press(screen.getByTestId('fsms-times-save-button'));

    expect(await saved(admin)).toStrictEqual([
      { section: 'times', service_times: SERVICE_TIMES, form_times: { temp_log: ['05:00', '13:00', '21:00'], dishwasher_temp: ['09:00'] } },
    ]);
  });

  it('refuses check times that are not times before anything is sent', async () => {
    const { admin } = await openAdmin(<TimesScreen />);
    const field = await screen.findByTestId('fsms-times-dishwasher_temp');

    await fireEvent.changeText(field, '');
    expect(await screen.findByText('Dishwasher temperature: give at least one time')).toBeTruthy();
    await fireEvent.changeText(field, '10:00, nine');
    expect(await screen.findByText('nine is not a time like 06:00')).toBeTruthy();
    expect(screen.getByTestId('fsms-times-save-button')).toBeDisabled();
    expect(admin.writes).toHaveLength(0);
  });

  it("shows the server's sentence on the times when it refuses the save", async () => {
    await openAdmin(<TimesScreen />, {
      admin: { refuseSave: { settings_save: { message: 'Dishwasher temperature: give at least one time' } } },
    });
    await fireEvent.changeText(await screen.findByTestId('fsms-times-temp_log'), '05:00');
    await fireEvent.press(screen.getByTestId('fsms-times-save-button'));

    expect(await screen.findByTestId('fsms-times-save-error')).toBeTruthy();
    expect(within(screen.getByTestId('fsms-times-save-error')).getByText('Dishwasher temperature: give at least one time')).toBeTruthy();
  });
});

describe('outlets', () => {
  it('changes an outlet and sends the whole item, with its forms and services as they were', async () => {
    const { admin } = await openAdmin(<OutletsScreen />);
    expect(within(await screen.findByTestId('fsms-outlet-2')).getByText('4 kitchen forms · Breakfast, Lunch, Dinner')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('fsms-outlet-2'));
    await fireEvent.changeText(await screen.findByTestId('fsms-outlet-sheet-name'), 'Test Main Kitchen');
    await fireEvent.press(screen.getByTestId('fsms-outlet-sheet-save-button'));

    expect(await saved(admin)).toStrictEqual([
      {
        section: 'outlet',
        item: { id: 2, name: 'Test Main Kitchen', sort_order: 1, is_active: true, services: ['breakfast', 'lunch', 'dinner'], forms: ['cooking', 'thawing', 'cleaning_checklist', 'personal_hygiene'] },
      },
    ]);
    expect(await screen.findByTestId('fsms-outlet-2')).toBeTruthy();
    expect(screen.queryByText('Test Main Kitchen')).toBeTruthy();
  });

  it('adds an outlet', async () => {
    const { admin } = await openAdmin(<OutletsScreen />);
    await screen.findByTestId('fsms-outlet-2');

    await fireEvent.press(within(screen.getByTestId('fsms-outlets-add')).getByRole('button', { name: 'Add outlet' }));
    await fireEvent.changeText(await screen.findByTestId('fsms-outlet-sheet-name'), '  Test Grill ');
    await fireEvent.press(screen.getByTestId('fsms-outlet-sheet-save-button'));

    expect(await saved(admin)).toStrictEqual([{ section: 'outlet', item: { name: 'Test Grill', is_active: true } }]);
    expect(await screen.findByTestId('fsms-outlet-4')).toBeTruthy();
  });

  it('switches an outlet out of use', async () => {
    const { admin } = await openAdmin(<OutletsScreen />);
    await screen.findByTestId('fsms-outlet-2');

    await fireEvent.press(screen.getByTestId('fsms-outlet-2'));
    await fireEvent.press(await screen.findByRole('switch', { name: 'Outlet is active' }));
    await fireEvent.press(screen.getByTestId('fsms-outlet-sheet-save-button'));

    const [body] = await saved(admin);
    expect(body).toMatchObject({ section: 'outlet', item: { id: 2, is_active: false, name: 'Test Kitchen' } });
    expect(within(await screen.findByTestId('fsms-outlet-2')).getByText('Inactive')).toBeTruthy();
  });

  it('keeps Save grey while the name is empty', async () => {
    const { admin } = await openAdmin(<OutletsScreen />);
    await screen.findByTestId('fsms-outlet-2');

    await fireEvent.press(screen.getByTestId('fsms-outlet-2'));
    await fireEvent.changeText(await screen.findByTestId('fsms-outlet-sheet-name'), '   ');

    expect(await screen.findByText('Outlet name is required')).toBeTruthy();
    expect(screen.getByTestId('fsms-outlet-sheet-save-button')).toBeDisabled();
    expect(admin.writes).toHaveLength(0);
  });
});

describe('forms per outlet', () => {
  it('ticks kitchen forms and services for an outlet and sends the whole item', async () => {
    const { admin } = await openAdmin(<FormsScreen />);
    await screen.findByTestId('fsms-forms-kitchen-daily-thawing');
    expect(screen.getByTestId('fsms-forms-save-button')).toBeDisabled();

    await fireEvent.press(screen.getByText('Test Bakery'));
    await fireEvent.press(await screen.findByTestId('fsms-forms-service-cooking'));
    await fireEvent.press(screen.getByTestId('fsms-forms-services-lunch'));
    await fireEvent.press(screen.getByTestId('fsms-forms-save-button'));

    expect(await saved(admin)).toStrictEqual([
      { section: 'outlet', item: { id: 3, name: 'Test Bakery', sort_order: 2, is_active: false, services: ['breakfast', 'lunch'], forms: ['thawing', 'cooking'] } },
    ]);
  });

  it('offers Try again when the forms cannot be loaded, instead of saying there is no outlet', async () => {
    const server = createFakeServer();
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /fsms/bootstrap', times: 3 });
    await openAdmin(<FormsScreen />, { server });

    expect(await screen.findByTestId('fsms-forms-defs-error')).toBeTruthy();
    expect(screen.queryByText('No outlet yet')).toBeNull();
    expect(screen.queryByTestId('fsms-forms-defs-skeleton')).toBeNull();

    server.clearFailures();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByTestId('fsms-forms-kitchen-daily-thawing')).toBeTruthy();
  });
});

describe('equipment', () => {
  it('changes a piece of equipment and sends the whole item', async () => {
    const { admin } = await openAdmin(<UnitsScreen />);
    expect(within(await screen.findByTestId('fsms-units-9')).getByText('Dishwasher · 10:00, 15:00')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('fsms-units-9'));
    await fireEvent.changeText(await screen.findByTestId('fsms-unit-sheet-name'), 'Test Dishwasher 2');
    await fireEvent.changeText(screen.getByTestId('fsms-unit-sheet-times'), '06:00, 14:00');
    await fireEvent.press(screen.getByTestId('fsms-unit-sheet-save-button'));

    expect(await saved(admin)).toStrictEqual([
      {
        section: 'unit',
        item: { id: 9, outlet_id: 3, name: 'Test Dishwasher 2', type: 'dishwasher', has_display: false, check_times: ['06:00', '14:00'], is_active: false },
      },
    ]);
    expect(await screen.findByTestId('fsms-units-9')).toBeTruthy();
    expect(screen.getByText('Test Dishwasher 2')).toBeTruthy();
  });

  it('adds a piece of equipment to the first outlet in use', async () => {
    const { admin } = await openAdmin(<UnitsScreen />);
    await screen.findByTestId('fsms-units-7');

    await fireEvent.press(within(screen.getByTestId('fsms-units-add')).getByRole('button', { name: 'Add equipment' }));
    await fireEvent.changeText(await screen.findByTestId('fsms-unit-sheet-name'), 'Test Chiller 2');
    await fireEvent.press(screen.getByTestId('fsms-unit-sheet-save-button'));

    expect(await saved(admin)).toStrictEqual([
      { section: 'unit', item: { outlet_id: 2, name: 'Test Chiller 2', type: 'chiller', has_display: true, check_times: [], is_active: true } },
    ]);
    expect(await screen.findByTestId('fsms-units-10')).toBeTruthy();
  });

  it('refuses check times that are not times before anything is sent', async () => {
    const { admin } = await openAdmin(<UnitsScreen />);
    await screen.findByTestId('fsms-units-7');

    await fireEvent.press(within(screen.getByTestId('fsms-units-add')).getByRole('button', { name: 'Add equipment' }));
    await fireEvent.changeText(await screen.findByTestId('fsms-unit-sheet-name'), 'Test Chiller 2');
    await fireEvent.changeText(screen.getByTestId('fsms-unit-sheet-times'), '25:00');

    expect(await screen.findByText('25:00 is not a time like 06:00')).toBeTruthy();
    expect(screen.getByTestId('fsms-unit-sheet-save-button')).toBeDisabled();
    expect(admin.writes).toHaveLength(0);
  });
});

describe('the cleaning checklist', () => {
  it('switches an area off, puts the areas in a new order, and saves every area that changed', async () => {
    const { admin } = await openAdmin(<ChecklistScreen />);
    await screen.findByTestId('fsms-checklist-area-21-tick');
    expect(screen.getByTestId('fsms-checklist-save-button')).toBeDisabled();

    await fireEvent.press(screen.getByTestId('fsms-checklist-area-21-tick'));
    await fireEvent.press(screen.getByTestId('fsms-checklist-area-22-up'));
    expect(screen.getByTestId('fsms-checklist-save-button')).not.toBeDisabled();

    await fireEvent.press(screen.getByTestId('fsms-checklist-save-button'));

    // The order is [Test oven, Test prep table, Test hood]: each gets a place ten apart, and the tick travels with its area.
    expect(await saved(admin, 3)).toStrictEqual([
      { section: 'check_item', item: { id: 22, outlet_id: 2, name: 'Test oven', frequency: 'W', sort_order: 10, is_active: true } },
      { section: 'check_item', item: { id: 21, outlet_id: 2, name: 'Test prep table', frequency: 'D', sort_order: 20, is_active: false } },
      { section: 'check_item', item: { id: 23, outlet_id: 2, name: 'Test hood', frequency: 'M', sort_order: 30, is_active: false } },
    ]);
    // The list is the server's now: the new order, the area switched off.
    await waitFor(() => expect(admin.settings.check_items.map((item: { id: number }) => item.id)).toEqual([22, 21, 23, 24]));
    expect(within(screen.getByTestId('fsms-checklist-area-21')).getByText('Daily · Switched off')).toBeTruthy();
  });

  it('sends nothing when the order is put back and nothing else changed', async () => {
    const { admin } = await openAdmin(<ChecklistScreen />);
    await screen.findByTestId('fsms-checklist-area-21-tick');

    await fireEvent.press(screen.getByTestId('fsms-checklist-area-22-up'));
    await fireEvent.press(screen.getByTestId('fsms-checklist-area-22-down'));

    expect(screen.getByTestId('fsms-checklist-save-button')).toBeDisabled();
    expect(admin.writes).toHaveLength(0);
  });

  it('adds an area to an outlet', async () => {
    const { admin } = await openAdmin(<ChecklistScreen />);
    await screen.findByTestId('fsms-checklist-area-21-tick');

    await fireEvent.press(within(screen.getByTestId('fsms-checklist-outlet-2')).getByRole('button', { name: 'Add area' }));
    await fireEvent.changeText(await screen.findByTestId('fsms-area-sheet-name'), 'Test sink');
    await fireEvent.press(within(screen.getByTestId('fsms-area-sheet-frequency-chips')).getByText('Weekly'));
    await fireEvent.press(screen.getByTestId('fsms-area-sheet-save-button'));

    expect(await saved(admin)).toStrictEqual([{ section: 'check_item', item: { outlet_id: 2, name: 'Test sink', frequency: 'W', is_active: true } }]);
    expect(await screen.findByTestId('fsms-checklist-area-25')).toBeTruthy();
  });

  it('changes the areas of two outlets in one pass, and one Save sends both', async () => {
    const { admin } = await openAdmin(<ChecklistScreen />);
    await screen.findByTestId('fsms-checklist-area-21-tick');

    // A change in one outlet leaves the areas of the other on screen.
    await fireEvent.press(screen.getByTestId('fsms-checklist-area-21-tick'));
    expect(screen.getByTestId('fsms-checklist-area-24')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('fsms-checklist-area-22-up'));
    expect(screen.getByTestId('fsms-checklist-area-24')).toBeTruthy();
    expect(within(screen.getByTestId('fsms-checklist-outlet-3')).queryByText('No areas yet')).toBeNull();

    // And the other outlet's change keeps the first one's.
    await fireEvent.press(screen.getByTestId('fsms-checklist-area-24-tick'));
    expect(screen.getByTestId('fsms-checklist-area-21')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('fsms-checklist-save-button'));

    const bodies = await saved(admin, 4);
    expect(bodies).toContainEqual({ section: 'check_item', item: { id: 21, outlet_id: 2, name: 'Test prep table', frequency: 'D', sort_order: 20, is_active: false } });
    expect(bodies).toContainEqual({ section: 'check_item', item: { id: 24, outlet_id: 3, name: 'Test counter', frequency: 'D', sort_order: 0, is_active: false } });
    await waitFor(() => expect(within(screen.getByTestId('fsms-checklist-area-24')).getByText('Daily · Switched off')).toBeTruthy());
  });

  it("shows the server's sentence on the checklist when it refuses a save", async () => {
    const { admin } = await openAdmin(<ChecklistScreen />, { admin: { refuseSave: { settings_save: { message: 'Choose an outlet' } } } });
    await screen.findByTestId('fsms-checklist-area-21-tick');

    await fireEvent.press(screen.getByTestId('fsms-checklist-area-21-tick'));
    await fireEvent.press(screen.getByTestId('fsms-checklist-save-button'));

    expect(await screen.findByTestId('fsms-checklist-save-error')).toBeTruthy();
    expect(within(screen.getByTestId('fsms-checklist-save-error')).getByText('Choose an outlet')).toBeTruthy();
    expect(admin.writes).toHaveLength(0);
  });
});

describe('the hygiene roster', () => {
  it('switches a team member on and saves them', async () => {
    const { admin } = await openAdmin(<RosterScreen />);
    await screen.findByTestId('fsms-roster-member-31');

    await fireEvent.press(screen.getByTestId('fsms-roster-member-32'));
    await fireEvent.press(screen.getByTestId('fsms-roster-save-button'));

    expect(await saved(admin)).toStrictEqual([{ section: 'staff', item: { id: 32, outlet_id: 2, name: 'Test Steward', is_active: true } }]);
  });

  it('adds a team member', async () => {
    const { admin } = await openAdmin(<RosterScreen />);
    await screen.findByTestId('fsms-roster-member-31');

    await fireEvent.press(within(screen.getByTestId('fsms-roster-outlet-2')).getByRole('button', { name: 'Add team member' }));
    await fireEvent.changeText(await screen.findByTestId('fsms-roster-sheet-name'), 'Test Baker');
    await fireEvent.press(screen.getByTestId('fsms-roster-sheet-save-button'));

    expect(await saved(admin)).toStrictEqual([{ section: 'staff', item: { outlet_id: 2, name: 'Test Baker', is_active: true } }]);
    expect(await screen.findByTestId('fsms-roster-member-33')).toBeTruthy();
  });

  it('shows a team member added while a tick waits to be saved, and keeps the tick', async () => {
    const { admin } = await openAdmin(<RosterScreen />);
    await screen.findByTestId('fsms-roster-member-31');

    await fireEvent.press(screen.getByTestId('fsms-roster-member-32'));
    await fireEvent.press(within(screen.getByTestId('fsms-roster-outlet-2')).getByRole('button', { name: 'Add team member' }));
    await fireEvent.changeText(await screen.findByTestId('fsms-roster-sheet-name'), 'Test Baker');
    await fireEvent.press(screen.getByTestId('fsms-roster-sheet-save-button'));

    expect(await screen.findByTestId('fsms-roster-member-33')).toBeTruthy();
    // The tick of the steward still waits to be saved.
    expect(screen.getByTestId('fsms-roster-save-button')).not.toBeDisabled();
    await fireEvent.press(screen.getByTestId('fsms-roster-save-button'));

    const bodies = await saved(admin, 2);
    expect(bodies[1]).toStrictEqual({ section: 'staff', item: { id: 32, outlet_id: 2, name: 'Test Steward', is_active: true } });
  });
});

describe('what a person who is not an FSMS admin sees', () => {
  it.each([
    ['the settings list', SettingsScreen, 'fsms-settings-forbidden'],
    ['outlets', OutletsScreen, 'fsms-outlets-forbidden'],
    ['forms per outlet', FormsScreen, 'fsms-forms-forbidden'],
    ['equipment', UnitsScreen, 'fsms-units-forbidden'],
    ['the cleaning checklist', ChecklistScreen, 'fsms-checklist-forbidden'],
    ['the hygiene roster', RosterScreen, 'fsms-roster-forbidden'],
    ['check times', TimesScreen, 'fsms-times-forbidden'],
    ['limits', LimitsScreen, 'fsms-limits-forbidden'],
  ])('%s is the forbidden state, and nothing is asked', async (_name, Screen, testID) => {
    const { admin } = await openAdmin(<Screen />, { caps: VERIFIER_CAPS });

    expect(await screen.findByTestId(testID)).toBeTruthy();
    expect(screen.getByText('FSMS admins only')).toBeTruthy();
    expect(admin.reads.settings_get ?? 0).toBe(0);
  });

  it.each([
    ['limits', LimitsScreen, 'fsms-limits-load-forbidden'],
    ['the cleaning checklist', ChecklistScreen, 'fsms-checklist-load-forbidden'],
  ])('%s is the forbidden state when the server refuses the settings', async (_name, Screen, testID) => {
    await openAdmin(<Screen />, { admin: { refuseSettings: { status: 403, message: 'FSMS admins only' } } });

    expect(await screen.findByTestId(testID)).toBeTruthy();
    expect(screen.getByText('FSMS admins only')).toBeTruthy();
  });

  it('is the forbidden state when the server refuses a save', async () => {
    await openAdmin(<LimitsScreen />, { admin: { refuseSave: { settings_save: { status: 403, message: 'FSMS admins only' } } } });
    await fireEvent.changeText(await screen.findByTestId('fsms-limits-chiller:target'), '3');
    await fireEvent.press(screen.getByTestId('fsms-limits-save-button'));

    expect(await screen.findByTestId('fsms-limits-forbidden')).toBeTruthy();
  });

  it("keeps that refusal to the person it was said of: another person's session does not open under it", async () => {
    // On a shared phone the module's flag outlives the form that got the 403, so it is kept with the user it was said of.
    const Flag = () => {
      const forbidden = useSettingsForbidden();
      return <Text testID="test-flag">{forbidden ? 'forbidden' : 'allowed'}</Text>;
    };
    await openAdmin(
      <>
        <LimitsScreen />
        <Flag />
      </>,
      { admin: { refuseSave: { settings_save: { status: 403, message: 'FSMS admins only' } } } },
    );
    await fireEvent.changeText(await screen.findByTestId('fsms-limits-chiller:target'), '3');
    await fireEvent.press(screen.getByTestId('fsms-limits-save-button'));
    expect(await screen.findByTestId('fsms-limits-forbidden')).toBeTruthy();
    expect(screen.getByTestId('test-flag')).toHaveTextContent('forbidden');

    // The session of somebody else on the same phone.
    const refusedUser = getSession().userId;
    await act(async () => useSessionStore.setState({ userId: (refusedUser ?? 0) + 1 }));
    expect(screen.getByTestId('test-flag')).toHaveTextContent('allowed');

    // Back in the first person's session it still stands, until a settings read of theirs succeeds.
    await act(async () => useSessionStore.setState({ userId: refusedUser }));
    expect(screen.getByTestId('test-flag')).toHaveTextContent('forbidden');
  });

  it('confirms several saves made by one press of Save once, after the last of them', async () => {
    // The checklist's Save sends one save for each area that changed: one "Saved" and one haptic, not one each.
    const confirms: (boolean | undefined)[] = [];
    const save = async (_body: SettingsSaveBody, confirm?: boolean): Promise<string> => {
      confirms.push(confirm);
      return 'saved';
    };
    const Probe = () => {
      const { sendAll } = useSendSave(save);
      return <Button label="Save all" onPress={() => void sendAll([limit, limit, limit])} />;
    };
    await openAdmin(<Probe />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Save all' }));

    await waitFor(() => expect(confirms).toStrictEqual([false, false, true]));
  });

  it('leaves the cook out too: no capability at all', async () => {
    await openAdmin(<LimitsScreen />, { caps: COOK_CAPS });
    expect(await screen.findByTestId('fsms-limits-forbidden')).toBeTruthy();
  });
});
