/**
 * Access through the harness (acceptance 3, 4 and 5): who has access and what each person does; what one person does changed and
 * saved; every form a person can be given, the equipment forms too; a portal admin's role that stays; a person the server
 * refuses, whose sheet shows the server's sentence; a person looked up and found; and the states of plan 9.6.
 */
import React from 'react';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer } from '@/testing';

import { fsmsKeys } from '../../keys';
import { AccessScreen } from '../screens/AccessScreen';
import { resetSharedRetryKeys } from '../retryKey';
import { PEOPLE } from '../testing/fixtures';
import { ADMIN_CAPS, COOK_CAPS, VERIFIER_CAPS, openAdmin } from '../testing/open';

configure({ asyncUtilTimeout: 4000 });

beforeEach(() => {
  resetNetMonitor();
  resetSharedRetryKeys();
});

/** An FSMS admin who may also search the staff directory: `GET /events/staff-search` sits behind `event.create`. */
const SEARCH_CAPS = [...ADMIN_CAPS, 'event.create'];

const VERIFY = 'Can verify records and see reports';
const NO_ACCESS = 'This person does not have FSMS access in the portal';

const sentence = async () => {
  const banner = await screen.findByTestId('fsms-person-sheet-save-error');
  return within(banner).getByText(NO_ACCESS);
};

describe('who has access', () => {
  it('lists everybody with what they do', async () => {
    const { admin } = await openAdmin(<AccessScreen />);
    await screen.findByTestId('fsms-person-7003');

    const cook = screen.getByTestId('fsms-person-7003');
    expect(within(cook).getByText('Test Cook')).toBeTruthy();
    expect(within(cook).getByText('2 forms · Test Kitchen, Test Bakery')).toBeTruthy();
    expect(within(screen.getByTestId('fsms-person-7001')).getByText('Admin: every form, every outlet, verifies, settings')).toBeTruthy();
    expect(within(screen.getByTestId('fsms-person-7001')).getByText('Portal admin')).toBeTruthy();
    expect(within(screen.getByTestId('fsms-person-7002')).getByText('1 form · Test Kitchen · verifies')).toBeTruthy();
    // A person on the list who cannot open food safety yet says so: an icon and a word.
    expect(within(screen.getByTestId('fsms-person-7004')).getByText('No portal access')).toBeTruthy();
    expect(within(screen.getByTestId('fsms-person-7004')).getByText('No forms yet · every outlet')).toBeTruthy();
    expect(admin.reads.access_list).toBe(1);
  });

  it('narrows the list to what is typed, and says when nobody matches', async () => {
    await openAdmin(<AccessScreen />);
    await screen.findByTestId('fsms-person-7003');

    await fireEvent.changeText(screen.getByTestId('fsms-access-search'), 'steward');
    expect(screen.getByTestId('fsms-person-7004')).toBeTruthy();
    expect(screen.queryByTestId('fsms-person-7003')).toBeNull();

    await fireEvent.changeText(screen.getByTestId('fsms-access-search'), 'nobody');
    expect(await screen.findByTestId('fsms-access-no-match')).toBeTruthy();
  });

  it('says so when nobody has access yet', async () => {
    await openAdmin(<AccessScreen />, { admin: { people: [] } });
    expect(await screen.findByTestId('fsms-access-empty')).toBeTruthy();
    expect(screen.getByText('Nobody yet')).toBeTruthy();
  });
});

describe('what one person does', () => {
  it('sets which forms a person fills in, where, and whether they verify', async () => {
    const { admin } = await openAdmin(<AccessScreen />);
    await screen.findByTestId('fsms-person-7003');

    await fireEvent.press(screen.getByTestId('fsms-person-7003'));
    await screen.findByRole('switch', { name: VERIFY, checked: false });

    await fireEvent.press(screen.getByRole('switch', { name: VERIFY }));
    await fireEvent.press(screen.getByTestId('fsms-person-sheet-forms-personal_hygiene'));
    await fireEvent.press(screen.getByTestId('fsms-person-sheet-outlets-3'));
    await fireEvent.press(screen.getByTestId('fsms-person-sheet-save-button'));

    await waitFor(() => expect(admin.writes).toHaveLength(1));
    expect(admin.writes[0]).toStrictEqual({
      action: 'access_save',
      body: { user_id: 7003, fsms_role: 'user', can_verify: true, forms: ['cooking', 'thawing', 'personal_hygiene'], outlets: [2] },
    });
    // The list is the server's answer.
    await waitFor(() => expect(within(screen.getByTestId('fsms-person-7003')).getByText('3 forms · Test Kitchen · verifies')).toBeTruthy());
  });

  it('makes a person an FSMS admin: every form and every outlet, with nothing left to choose', async () => {
    const { admin } = await openAdmin(<AccessScreen />);
    await screen.findByTestId('fsms-person-7003');

    await fireEvent.press(screen.getByTestId('fsms-person-7003'));
    await screen.findByTestId('fsms-person-sheet-outlets');

    await fireEvent.press(screen.getByRole('radio', { name: 'Admin' }));
    expect(screen.queryByTestId('fsms-person-sheet-outlets')).toBeNull();
    expect(screen.queryByTestId('fsms-person-sheet-forms-personal_hygiene')).toBeNull();

    await fireEvent.press(screen.getByTestId('fsms-person-sheet-save-button'));
    await waitFor(() => expect(admin.writes).toHaveLength(1));
    expect(admin.writes[0].body).toStrictEqual({ user_id: 7003, fsms_role: 'admin', can_verify: false, forms: ['cooking', 'thawing'], outlets: [2, 3] });
    await waitFor(() => expect(within(screen.getByTestId('fsms-person-7003')).getByText('Admin: every form, every outlet, verifies, settings')).toBeTruthy());
  });

  it("does not let a portal admin's role be changed", async () => {
    const { admin } = await openAdmin(<AccessScreen />);
    await screen.findByTestId('fsms-person-7001');

    await fireEvent.press(screen.getByTestId('fsms-person-7001'));
    await screen.findByRole('radio', { name: 'Admin', checked: true });

    expect(screen.getByRole('radio', { name: 'User' })).toBeDisabled();
    await fireEvent.press(screen.getByRole('radio', { name: 'User' }));
    expect(screen.getByRole('radio', { name: 'Admin', checked: true })).toBeTruthy();
    expect(screen.queryByTestId('fsms-person-sheet-outlets')).toBeNull();

    await fireEvent.press(screen.getByTestId('fsms-person-sheet-save-button'));
    await waitFor(() => expect(admin.writes).toHaveLength(1));
    expect(admin.writes[0].body).toMatchObject({ user_id: 7001, fsms_role: 'admin' });
  });

  it('makes an FSMS admin who is not a portal admin a user again', async () => {
    // Made up: an FSMS admin by their FSMS role only. Only a portal admin's role is fixed, as on the website.
    const chef = { ...PEOPLE[2], id: 7005, name: 'Test Head Chef', employee_no: 'TEST0005', fsms_role: 'admin', can_verify: true, forms: [], outlets: [] };
    const people = [...PEOPLE.map((person) => ({ ...person, forms: [...person.forms], outlets: [...person.outlets] })), chef];
    const { admin } = await openAdmin(<AccessScreen />, { admin: { people } });
    await screen.findByTestId('fsms-person-7005');

    await fireEvent.press(screen.getByTestId('fsms-person-7005'));
    await screen.findByRole('radio', { name: 'Admin', checked: true });
    expect(screen.getByRole('radio', { name: 'User' })).not.toBeDisabled();
    expect(screen.queryByText('A portal admin is an FSMS admin whatever is chosen here.')).toBeNull();

    await fireEvent.press(screen.getByRole('radio', { name: 'User' }));
    expect(await screen.findByTestId('fsms-person-sheet-outlets')).toBeTruthy();
    await fireEvent.press(await screen.findByTestId('fsms-person-sheet-forms-cooking'));
    await fireEvent.press(screen.getByTestId('fsms-person-sheet-save-button'));

    await waitFor(() => expect(admin.writes).toHaveLength(1));
    expect(admin.writes[0].body).toStrictEqual({ user_id: 7005, fsms_role: 'user', can_verify: true, forms: ['cooking'], outlets: [] });
    await waitFor(() => expect(within(screen.getByTestId('fsms-person-7005')).getByText('1 form · every outlet · verifies')).toBeTruthy());
  });

  it('ticks every form at once, and clears them', async () => {
    await openAdmin(<AccessScreen />);
    await screen.findByTestId('fsms-person-7003');

    await fireEvent.press(screen.getByTestId('fsms-person-7003'));
    // Tick all waits for the form definitions and ticks every form the server defines: the seven of the stand-in's bootstrap.
    await screen.findByTestId('fsms-person-sheet-forms-temp_log');
    await fireEvent.press(screen.getByTestId('fsms-person-sheet-tick-all'));
    expect(screen.getByText('7 of 7 ticked')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('fsms-person-sheet-clear'));
    expect(screen.getByText('0 of 7 ticked')).toBeTruthy();
  });

  it('gives a person an equipment form, and takes it back again, as the website sheet does', async () => {
    const { admin } = await openAdmin(<AccessScreen />);
    await screen.findByTestId('fsms-person-7003');

    await fireEvent.press(screen.getByTestId('fsms-person-7003'));
    // The sheet lists every form, the equipment forms too: `access_save` takes any form the server defines.
    await fireEvent.press(await screen.findByTestId('fsms-person-sheet-forms-temp_log'));
    expect(screen.getByText('3 of 7 ticked')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('fsms-person-sheet-save-button'));

    await waitFor(() => expect(admin.writes).toHaveLength(1));
    expect(admin.writes[0].body).toStrictEqual({ user_id: 7003, fsms_role: 'user', can_verify: false, forms: ['cooking', 'thawing', 'temp_log'], outlets: [2, 3] });

    // The sheet opens again on the server's answer, with the equipment form ticked, and takes it back.
    await waitFor(() => expect(screen.queryByTestId('fsms-person-sheet-save-button')).toBeNull());
    await fireEvent.press(screen.getByTestId('fsms-person-7003'));
    await screen.findByTestId('fsms-person-sheet-forms-temp_log');
    expect(screen.getByText('3 of 7 ticked')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('fsms-person-sheet-forms-temp_log'));
    expect(screen.getByText('2 of 7 ticked')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('fsms-person-sheet-save-button'));

    await waitFor(() => expect(admin.writes).toHaveLength(2));
    expect(admin.writes[1].body).toStrictEqual({ user_id: 7003, fsms_role: 'user', can_verify: false, forms: ['cooking', 'thawing'], outlets: [2, 3] });
  });

  it('sends nothing while the phone is offline', async () => {
    const { app, admin } = await openAdmin(<AccessScreen />);
    await screen.findByTestId('fsms-person-7003');
    await app.setOnline(false);

    await fireEvent.press(screen.getByTestId('fsms-person-7003'));
    expect(await screen.findByTestId('fsms-person-sheet-save-button')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('fsms-person-sheet-save-button'));
    expect(admin.writes).toHaveLength(0);
  });
});

describe('a person the server refuses', () => {
  it('shows the sentence of the server in their sheet, saves nothing, and stays open', async () => {
    const { admin } = await openAdmin(<AccessScreen />);
    await screen.findByTestId('fsms-person-7004');

    await fireEvent.press(screen.getByTestId('fsms-person-7004'));
    await screen.findByTestId('fsms-person-sheet-outlets');
    await fireEvent.press(screen.getByTestId('fsms-person-sheet-forms-cooking'));
    await fireEvent.press(screen.getByTestId('fsms-person-sheet-save-button'));

    expect(await sentence()).toBeTruthy();
    expect(admin.writes).toHaveLength(0);
    expect(screen.getByTestId('fsms-person-sheet-save-button')).toBeTruthy();
  });

  it('is somebody looked up who is not on the list: their sheet opens, and Save brings the sentence back', async () => {
    const { admin, server } = await openAdmin(<AccessScreen />, { caps: SEARCH_CAPS });
    await screen.findByTestId('fsms-person-7003');

    await fireEvent.press(screen.getByTestId('fsms-access-find'));
    await fireEvent.changeText(await screen.findByPlaceholderText('Search by name or staff ID'), 'garden');
    await fireEvent.press(await screen.findByText('Test Gardener'));

    expect(await screen.findByText('Test Gardener')).toBeTruthy();
    await fireEvent.press(await screen.findByTestId('fsms-person-sheet-save-button'));

    expect(await sentence()).toBeTruthy();
    expect(admin.writes).toHaveLength(0);
    expect(server.requests('GET /events/staff-search').length).toBeGreaterThanOrEqual(1);
  });

  it('keeps the sentence the server actually sent when it is another one', async () => {
    await openAdmin(<AccessScreen />, { admin: { refuseSave: { access_save: { message: 'You cannot remove your own admin role' } } } });
    await screen.findByTestId('fsms-person-7003');

    await fireEvent.press(screen.getByTestId('fsms-person-7003'));
    await fireEvent.press(await screen.findByTestId('fsms-person-sheet-save-button'));

    const banner = await screen.findByTestId('fsms-person-sheet-save-error');
    expect(within(banner).getByText('You cannot remove your own admin role')).toBeTruthy();
  });
});

describe('finding a person', () => {
  it('has no Find a person for an FSMS admin who cannot search the staff directory', async () => {
    await openAdmin(<AccessScreen />);
    await screen.findByTestId('fsms-person-7003');

    // The search behind it answers 403 to them, so the control is not shown and nothing is asked of that search.
    expect(screen.queryByTestId('fsms-access-find')).toBeNull();
    expect(screen.queryByTestId('fsms-access-picker')).toBeNull();
  });

  it('opens the sheet of somebody who is already on the list, as the list knows them', async () => {
    const { server } = await openAdmin(<AccessScreen />, { caps: SEARCH_CAPS });
    await screen.findByTestId('fsms-person-7003');

    await fireEvent.press(screen.getByTestId('fsms-access-find'));
    await fireEvent.changeText(await screen.findByPlaceholderText('Search by name or staff ID'), 'cook');
    await fireEvent.press(await screen.findByText('Test Cook'));

    expect(await screen.findByTestId('fsms-person-sheet-outlets')).toBeTruthy();
    // Their saved forms and outlets are ticked, not empty.
    expect(screen.getByRole('switch', { name: VERIFY, checked: false })).toBeTruthy();
    expect(screen.getByText('2 of 7 ticked')).toBeTruthy();
    expect(server.requests('GET /events/staff-search').length).toBeGreaterThanOrEqual(1);
  });

  it('opens the sheet a link names', async () => {
    await openAdmin(<AccessScreen person={7002} />);
    // Seven forms the server defines, and the equipment form this person holds is one of them, ticked.
    expect(await screen.findByText('1 of 7 ticked')).toBeTruthy();
    expect(screen.getByRole('switch', { name: VERIFY, checked: true })).toBeTruthy();
    expect(screen.getByTestId('fsms-person-sheet-forms-temp_log')).toBeTruthy();
  });
});

describe('the forms of the sheet while their definitions are missing', () => {
  it('has Tick all ready once the form definitions are on the phone', async () => {
    await openAdmin(<AccessScreen />);
    await screen.findByTestId('fsms-person-7003');

    await fireEvent.press(screen.getByTestId('fsms-person-7003'));
    // Tick all waits for the definitions; it ticks every form the server defines.
    await screen.findByTestId('fsms-person-sheet-forms-temp_log');
    expect(screen.queryByTestId('fsms-person-sheet-forms-loading')).toBeNull();
    expect(screen.getByTestId('fsms-person-sheet-tick-all')).not.toBeDisabled();
  });

  it('offers Try again in the sheet when the definitions could not be loaded', async () => {
    const server = createFakeServer();
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /fsms/bootstrap', times: 3 });
    await openAdmin(<AccessScreen />, { server });

    // The list does not depend on the bootstrap: it loads, and the sheet says its forms did not.
    await fireEvent.press(await screen.findByTestId('fsms-person-7003'));
    expect(await screen.findByTestId('fsms-person-sheet-forms-error')).toBeTruthy();
    expect(screen.getByTestId('fsms-person-sheet-tick-all')).toBeDisabled();

    server.clearFailures();
    await fireEvent.press(within(screen.getByTestId('fsms-person-sheet-forms-error')).getByRole('button', { name: 'Try again' }));

    expect(await screen.findByTestId('fsms-person-sheet-forms-cooking')).toBeTruthy();
    expect(screen.queryByTestId('fsms-person-sheet-forms-error')).toBeNull();
    expect(screen.getByText('2 of 7 ticked')).toBeTruthy();
  });
});

describe('the states of the screen', () => {
  it('is the forbidden state for a person who is not an FSMS admin, before anything is asked', async () => {
    const { admin } = await openAdmin(<AccessScreen />, { caps: VERIFIER_CAPS });

    expect(await screen.findByTestId('fsms-access-forbidden')).toBeTruthy();
    expect(screen.getByText('FSMS admins only')).toBeTruthy();
    expect(admin.reads.access_list ?? 0).toBe(0);
  });

  it('is the forbidden state for a cook', async () => {
    await openAdmin(<AccessScreen />, { caps: COOK_CAPS });
    expect(await screen.findByTestId('fsms-access-forbidden')).toBeTruthy();
  });

  it('is the forbidden state when the server refuses the list', async () => {
    await openAdmin(<AccessScreen />, { admin: { refuseAccess: { status: 403, message: 'FSMS admins only' } } });
    expect(await screen.findByTestId('fsms-access-load-forbidden')).toBeTruthy();
  });

  it('is the forbidden state when the server refuses a save', async () => {
    await openAdmin(<AccessScreen />, { admin: { refuseSave: { access_save: { status: 403, message: 'FSMS admins only' } } } });
    await screen.findByTestId('fsms-person-7003');

    await fireEvent.press(screen.getByTestId('fsms-person-7003'));
    await fireEvent.press(await screen.findByTestId('fsms-person-sheet-save-button'));

    expect(await screen.findByTestId('fsms-access-forbidden')).toBeTruthy();
  });

  it("keeps the access list off the phone's disk", async () => {
    const { app } = await openAdmin(<AccessScreen />);
    await screen.findByTestId('fsms-person-7003');
    expect(app.client.getQueryCache().find({ queryKey: fsmsKeys.access() })?.meta).toMatchObject({ persist: false });
  });

  it('offers Try again when the list cannot be loaded', async () => {
    const server = createFakeServer();
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /fsms/read/access_list', times: 3 });
    await openAdmin(<AccessScreen />, { server });
    expect(await screen.findByTestId('fsms-access-load-error')).toBeTruthy();

    server.clearFailures();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('fsms-person-7003')).toBeTruthy();
  });
});
