/**
 * Gate pass flow (SET-22) through the harness: the two approver groups, the "Add approver" sheet with its search (two characters
 * at least), removal from a row's action sheet, a Save that sends both lists of staff IDs, a staff ID that matches nobody any
 * more, the portal's default approvers when a list is empty, and the states of a screen. Staff IDs and names are made up.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { apiError } from '@/testing';

import { GatePassScreen } from '../screens/GatePassScreen';
import { BASE } from '../testing/fakeSettings';
import { renderSettingsScreen } from '../testing/render';

const GET = `GET ${BASE}/gate-pass`;
const PUT = `PUT ${BASE}/gate-pass`;
const SEARCH = `GET ${BASE}/gate-pass/approver-search`;

/** A promise a test settles by hand, so a save can be held while the screen is looked at. */
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const save = () => screen.getByRole('button', { name: /^Sav(e|ing…)$/ });
const saveDisabled = () => Boolean(save().props.accessibilityState?.disabled);

async function open(options: Parameters<typeof renderSettingsScreen>[1] = {}) {
  const app = await renderSettingsScreen(<GatePassScreen />, options);
  await screen.findByTestId('approver-purchasing-TP9001');
  return app;
}

/** Opens the Add approver sheet of a step and types a search. */
async function search(group: 'purchasing' | 'finance', text: string) {
  await fireEvent.press(screen.getByTestId(`gate-pass-add-${group}`));
  const field = await screen.findByTestId('approver-search');
  await fireEvent.changeText(field, text);
}

/** Taps a person's row and then Remove in its action sheet. */
async function remove(group: 'purchasing' | 'finance', staffId: string) {
  await fireEvent.press(screen.getByTestId(`approver-${group}-${staffId}`));
  await fireEvent.press(await screen.findByRole('button', { name: 'Remove' }));
}

describe('the two groups', () => {
  it('list the people on each step, with who they are', async () => {
    await open();

    expect(screen.getByText('STEP 1 · PURCHASING AND STORE')).toBeTruthy();
    expect(screen.getByText('STEP 2 · FINANCE')).toBeTruthy();
    expect(within(screen.getByTestId('gate-pass-purchasing')).getByText('Test Buyer')).toBeTruthy();
    expect(screen.getByText('TP9001 · Test Stores · Buyer')).toBeTruthy();
    expect(within(screen.getByTestId('gate-pass-finance')).getByText('Test Cashier')).toBeTruthy();
    expect(screen.getByText('TP9002 · Test Finance · Cashier')).toBeTruthy();
  });

  it('keep a staff ID that matches nobody, with its ID and a plain note, so that it can be removed', async () => {
    await open();

    const stale = screen.getByTestId('approver-finance-TP9099');
    expect(within(stale).getByText('TP9099')).toBeTruthy();
    expect(within(stale).getByText('TP9099 · Not on the staff list any more')).toBeTruthy();
  });

  it('keep Save grey until a list changes', async () => {
    await open();
    expect(saveDisabled()).toBe(true);
  });

  it('stay out of the disk cache: names and staff IDs are kept in memory only', async () => {
    const app = await open();

    expect(app.client.getQueryCache().find({ queryKey: ['settings', 'gate-pass'], exact: true })?.meta).toMatchObject({ persist: false });
  });
});

describe('Add approver', () => {
  it('asks for two characters before it searches, and makes no request for fewer', async () => {
    const app = await open();

    await search('purchasing', 't');
    expect(await screen.findByText('Type at least 2 characters to search.')).toBeTruthy();
    await act(async () => {
      await new Promise((done) => setTimeout(done, 450));
    });

    expect(app.server.requests(SEARCH)).toHaveLength(0);
  });

  it('searches from two characters and lists the people it finds, leaving out someone who is Inactive', async () => {
    const app = await open();

    await search('purchasing', 'te');

    expect(await screen.findByTestId('approver-result-TP9004')).toBeTruthy();
    expect(app.server.requests(SEARCH).at(-1)?.query.q).toBe('te');
    expect(screen.getByTestId('approver-result-TP9003')).toBeTruthy();
    expect(screen.queryByTestId('approver-result-TP9005')).toBeNull();
    // The person who is on this step already shows as added.
    expect(within(screen.getByTestId('approver-result-TP9001')).getByText('Added')).toBeTruthy();
  });

  it('says so when no one matches', async () => {
    await open();

    await search('finance', 'zzz');

    expect(await screen.findByText('No one matches "zzz".')).toBeTruthy();
  });

  it('adds the person chosen to that step only, closes the sheet, and sends both lists on Save', async () => {
    const app = await open();

    await search('purchasing', 'store');
    await fireEvent.press(await screen.findByTestId('approver-result-TP9004'));

    expect(await screen.findByTestId('approver-purchasing-TP9004')).toBeTruthy();
    expect(screen.queryByTestId('approver-finance-TP9004')).toBeNull();
    await waitFor(() => expect(screen.queryByTestId('approver-search')).toBeNull());

    // The stale ID would be refused by the server, so take it off before saving.
    await remove('finance', 'TP9099');
    await waitFor(() => expect(saveDisabled()).toBe(false));
    await fireEvent.press(save());

    await waitFor(() => expect(app.server.applied(PUT)).toHaveLength(1));
    const [sent] = app.server.requests(PUT);
    expect(sent.body).toEqual({ purchasing_approvers: ['TP9001', 'TP9004'], finance_approvers: ['TP9002'] });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(await screen.findByText('Approvers saved')).toBeTruthy();
    expect(app.fake.state.gatePass).toEqual({ purchasing: ['TP9001', 'TP9004'], finance: ['TP9002'] });
    await waitFor(() => expect(saveDisabled()).toBe(true));
  });

  it('does not add the same person twice', async () => {
    await open();

    await search('purchasing', 'buyer');
    const row = await screen.findByTestId('approver-result-TP9001');
    expect(row.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(row);

    // The sheet is still open over the screen, which is hidden from screen readers meanwhile.
    expect(screen.getAllByTestId('approver-purchasing-TP9001', { includeHiddenElements: true })).toHaveLength(1);
    const hiddenSave = screen.getByRole('button', { name: 'Save', hidden: true });
    expect(hiddenSave.props.accessibilityState?.disabled).toBe(true);
  });
});

describe('removing', () => {
  it('asks in the row action sheet and takes the person off the list, but only for that step', async () => {
    await open();

    await remove('purchasing', 'TP9001');

    await waitFor(() => expect(screen.queryByTestId('approver-purchasing-TP9001')).toBeNull());
    expect(screen.getByTestId('approver-finance-TP9002')).toBeTruthy();
    expect(saveDisabled()).toBe(false);
  });

  it('says the portal uses its default approvers when a list ends up empty, and sends an empty list', async () => {
    const app = await open();

    await remove('purchasing', 'TP9001');
    expect(await screen.findByText('No one is listed, so the portal uses its own default approvers for this step.')).toBeTruthy();
    await remove('finance', 'TP9099');
    await waitFor(() => expect(saveDisabled()).toBe(false));
    await fireEvent.press(save());

    await waitFor(() => expect(app.server.applied(PUT)).toHaveLength(1));
    expect(app.server.requests(PUT)[0].body).toEqual({ purchasing_approvers: [], finance_approvers: ['TP9002'] });
  });

  it('puts the list back and keeps Save grey when the change is undone by hand', async () => {
    await open();

    await remove('purchasing', 'TP9001');
    await search('purchasing', 'buyer');
    await fireEvent.press(await screen.findByTestId('approver-result-TP9001'));

    await waitFor(() => expect(screen.getByTestId('approver-purchasing-TP9001')).toBeTruthy());
    expect(saveDisabled()).toBe(true);
  });
});

describe('saving', () => {
  it('shows the server\'s sentence for a staff ID that matches nobody, and changes nothing', async () => {
    const app = await open();
    await remove('purchasing', 'TP9001');
    await waitFor(() => expect(saveDisabled()).toBe(false));

    await fireEvent.press(save());

    // The stale TP9099 is still on the finance list, so the portal refuses the whole save.
    expect(await screen.findByText('No employee has the staff ID TP9099.')).toBeTruthy();
    expect(app.fake.state.gatePass.purchasing).toEqual(['TP9001']);
    expect(screen.queryByText('Approvers saved')).toBeNull();
    // The edit is still there to fix.
    expect(screen.queryByTestId('approver-purchasing-TP9001')).toBeNull();
  });

  it('shows a toast when the save fails for another reason, and the edit stays', async () => {
    const app = await open();
    app.server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: PUT, times: 1 });
    await remove('finance', 'TP9099');
    await waitFor(() => expect(saveDisabled()).toBe(false));

    await fireEvent.press(save());

    expect(await screen.findByText('Something went wrong on our side. Try again in a moment.')).toBeTruthy();
    expect(screen.queryByTestId('approver-finance-TP9099')).toBeNull();
    await waitFor(() => expect(saveDisabled()).toBe(false));
  });

  it('sends one request for a double tap on Save', async () => {
    const app = await open();
    await remove('finance', 'TP9099');
    await waitFor(() => expect(saveDisabled()).toBe(false));

    await fireEvent.press(save());
    await fireEvent.press(save());

    await waitFor(() => expect(app.server.applied(PUT)).toHaveLength(1));
    expect(app.server.requests(PUT)).toHaveLength(1);
  });

  it('locks Add approver and Remove while the save is out, so no edit made then is lost', async () => {
    const app = await open();
    await remove('finance', 'TP9099');
    await waitFor(() => expect(saveDisabled()).toBe(false));
    const hold = deferred();
    app.fake.gate = hold.promise;

    await fireEvent.press(save());

    await waitFor(() => expect(save().props.accessibilityState).toMatchObject({ disabled: true }));
    expect(screen.getByTestId('gate-pass-add-purchasing').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('gate-pass-add-finance').props.accessibilityState).toMatchObject({ disabled: true });
    // Remove in the row's action sheet is grey and does nothing now.
    await fireEvent.press(screen.getByTestId('approver-purchasing-TP9001'));
    const removeButton = await screen.findByRole('button', { name: 'Remove' });
    expect(removeButton.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(removeButton);
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull());
    expect(screen.getByTestId('approver-purchasing-TP9001')).toBeTruthy();

    await act(async () => {
      hold.resolve();
    });
    expect(await screen.findByText('Approvers saved')).toBeTruthy();
    expect(app.fake.state.gatePass).toEqual({ purchasing: ['TP9001'], finance: ['TP9002'] });
    expect(screen.getByTestId('approver-purchasing-TP9001')).toBeTruthy();
  });

  it('tells the top list how many approvers there are now', async () => {
    const app = await open();
    app.client.setQueryData(['settings', 'overview'], { data: app.fake.overview(), meta: {} });
    await remove('finance', 'TP9099');
    await waitFor(() => expect(saveDisabled()).toBe(false));

    await fireEvent.press(save());
    await waitFor(() => expect(app.server.applied(PUT)).toHaveLength(1));

    await waitFor(() => {
      const cached = app.client.getQueryData<{ data: { gate_pass: { purchasing: number; finance: number } } }>(['settings', 'overview']);
      expect(cached?.data.gate_pass).toMatchObject({ purchasing: 1, finance: 1 });
    }, { timeout: 4000 });
  });
});

describe('the states of a screen', () => {
  it('greys Add approver and Save while the phone is offline, with the lists still readable', async () => {
    const app = await open();
    await app.setOnline(false);

    expect(await screen.findByText("Offline · settings can't be changed")).toBeTruthy();
    expect(screen.getByTestId('gate-pass-add-purchasing').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('gate-pass-add-finance').props.accessibilityState).toMatchObject({ disabled: true });
    expect(saveDisabled()).toBe(true);
    expect(screen.getByText('Test Buyer')).toBeTruthy();
  });

  it('shows nothing and asks for nothing without settings.access', async () => {
    const app = await renderSettingsScreen(<GatePassScreen />, { caps: [] });

    expect(await screen.findByText("You don't have access")).toBeTruthy();
    expect(screen.queryByTestId('gate-pass-add-purchasing')).toBeNull();
    expect(app.server.requests(GET)).toHaveLength(0);
  });

  it('says the approvers could not load, with Try again', async () => {
    await renderSettingsScreen(<GatePassScreen />, {
      setup: (server) => server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: GET, times: 1 }),
    });

    expect(await screen.findByText("Couldn't load the approvers")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('approver-purchasing-TP9001')).toBeTruthy();
  });

  it('follows the server while nothing is edited, and keeps an edit when the server changes', async () => {
    const app = await open();

    app.fake.state.gatePass.purchasing = ['TP9001', 'TP9003'];
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: ['settings', 'gate-pass'] });
    });
    expect(await screen.findByTestId('approver-purchasing-TP9003')).toBeTruthy();

    await remove('finance', 'TP9099');
    app.fake.state.gatePass.purchasing = ['TP9001'];
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: ['settings', 'gate-pass'] });
    });
    // The person is editing: the draft stays as it was shown, minus the removed ID.
    expect(screen.queryByTestId('approver-finance-TP9099')).toBeNull();
    expect(screen.getByTestId('approver-purchasing-TP9003')).toBeTruthy();
  });
});
