/**
 * One person's WiFi code (acceptance 5, 6, 7 and 8): the screen of the approver under a person's name, and the card that a later
 * wave embeds in the employee profile. The code starts hidden (and is not in the view tree while hidden), Show, Hide and Copy, status,
 * device limit and devices online, "Reset code" and the MAC-lock switch, each behind a confirmation that says what it does, a person
 * with no code ("No code yet", "Create code"), and no access.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, ok } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import { copyText } from '../../copy';
import { MASKED_CODE } from '../../constants';
import { wifiAdminKeys } from '../keys';
import { forgetPeople, rememberPerson } from '../people';
import { UserCodeScreen } from '../UserCodeScreen';
import { WifiAdminUserCard } from '../WifiAdminUserCard';
import { deferred } from '../testing/deferred';
import { APPROVER_CAPS, STAFF_CAPS, openWith } from '../testing/open';
import { SECRET_CODE, codeRow, person } from '../testing/portal';
import { treeText } from '../testing/tree';

jest.mock('../../copy', () => ({ copyText: jest.fn() }));
// The spinner turns for ever; the "Updating" note draws one while a change is applied.
jest.mock('@/ui/primitives/Spinner', () => ({ Spinner: () => null }));

const copy = copyText as jest.MockedFunction<typeof copyText>;
const USER = 'GET /wifi/admin/users/:staffId';
const CODE_RESET = 'POST /wifi/admin/codes/:id/reset';
const USER_RESET = 'POST /wifi/admin/users/:staffId/reset';
const MAC_LOCK = 'POST /wifi/admin/codes/:id/mac-lock';

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  forgetPeople();
  copy.mockResolvedValue('copied');
});

/** The screen as the codes list opens it: the list remembers who the staff ID is (people.ts), the route says only the staff ID. */
const screenOf = (staffId = 'TEST0101', name: string | null = 'Ali Testson') => {
  if (name !== null) rememberPerson({ staffId, name, department: 'Housekeeping' });
  return <UserCodeScreen staffId={staffId} />;
};
const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));

describe('the screen', () => {
  it("is titled with the person's name and staff ID and shows the three facts", async () => {
    const { server } = await openWith(screenOf());

    expect(await screen.findByTestId('wifi-user-code-card')).toBeTruthy();
    expect(screen.getByText('Ali Testson')).toBeTruthy();
    expect(screen.getByText('TEST0101 · Housekeeping')).toBeTruthy();
    expect(server.requests(USER)[0].path).toBe('/wifi/admin/users/TEST0101');

    expect(within(screen.getByTestId('wifi-user-status')).getByText('Active')).toBeTruthy();
    expect(within(screen.getByTestId('wifi-user-limit')).getByText('2 devices')).toBeTruthy();
    expect(within(screen.getByTestId('wifi-user-online')).getByText('1')).toBeTruthy();
    expect(screen.getByText('Changed 3 days ago')).toBeTruthy();
  });

  it('is titled "WiFi code" when the codes list did not say who it is', async () => {
    await openWith(screenOf('TEST0101', null));

    expect(await screen.findByTestId('wifi-user-code-card')).toBeTruthy();
    expect(screen.getByText('WiFi code')).toBeTruthy();
    expect(screen.queryByText('Ali Testson')).toBeNull();
  });
});

describe('the code', () => {
  it('starts hidden as ten dots, and is not in the view tree at all until it is shown', async () => {
    await openWith(screenOf());
    await screen.findByTestId('wifi-user-code-card');

    expect(screen.getByText(MASKED_CODE)).toBeTruthy();
    expect(screen.getByLabelText('Code hidden')).toBeTruthy();
    expect(screen.queryByText(SECRET_CODE)).toBeNull();
    expect(treeText()).not.toContain(SECRET_CODE);
    expect(screen.getByRole('button', { name: 'Show code' })).toBeTruthy();
  });

  it('shows with Show, reads as words and digits, and hides again with Hide', async () => {
    await openWith(screenOf());
    await screen.findByTestId('wifi-user-code-card');

    await press('Show code');

    expect(await screen.findByText(SECRET_CODE)).toBeTruthy();
    expect(screen.getByLabelText('WiFi code: coralmoon 4 7')).toBeTruthy();
    expect(screen.queryByText(MASKED_CODE)).toBeNull();
    expect(Haptics.selectionAsync).toHaveBeenCalled();

    await press('Hide code');

    expect(await screen.findByText(MASKED_CODE)).toBeTruthy();
    expect(screen.queryByText(SECRET_CODE)).toBeNull();
    expect(treeText()).not.toContain(SECRET_CODE);
  });

  it('copies the code while it is hidden, and says it was copied', async () => {
    await openWith(screenOf());
    await screen.findByTestId('wifi-user-code-card');

    await press('Copy code');

    await waitFor(() => expect(copy).toHaveBeenCalledWith(SECRET_CODE));
    expect(await screen.findByText('Code copied')).toBeTruthy();
    expect(await screen.findByText('Copied')).toBeTruthy();
    expect(screen.queryByText(SECRET_CODE)).toBeNull();
  });

  it('does not claim a copy when only the share sheet opened, and says so when copying failed', async () => {
    copy.mockResolvedValueOnce('shared');
    await openWith(screenOf());
    await screen.findByTestId('wifi-user-code-card');

    await press('Copy code');
    await waitFor(() => expect(copy).toHaveBeenCalledTimes(1));
    expect(screen.queryByText('Code copied')).toBeNull();

    copy.mockResolvedValueOnce('failed');
    await press('Copy code');
    expect(await screen.findByText("Couldn't copy the code.")).toBeTruthy();
  });
});

describe('reset code', () => {
  it('asks first, naming the person and what happens, and sends nothing when the approver says no', async () => {
    const { server } = await openWith(screenOf());
    await screen.findByTestId('wifi-user-code-card');

    await fireEvent.press(screen.getByTestId('wifi-user-reset'));

    expect(await screen.findByText('Reset Ali Testson’s WiFi code?')).toBeTruthy();
    expect(screen.getByText('Every device using the old code is signed out, and a new code is made. This takes about a minute.')).toBeTruthy();
    await press('Cancel');
    await waitFor(() => expect(screen.queryByText('Reset Ali Testson’s WiFi code?')).toBeNull());
    expect(server.requests(CODE_RESET)).toHaveLength(0);
    expect(server.requests(USER_RESET)).toHaveLength(0);
  });

  it('resets the code row once with the approver\'s own token, shows "Updating", and shows the new code (hidden) when the on-site machine is done', async () => {
    const { app, server, admin } = await openWith(screenOf());
    await screen.findByTestId('wifi-user-code-card');
    await press('Show code');
    await screen.findByText(SECRET_CODE);

    await fireEvent.press(screen.getByTestId('wifi-user-reset'));
    await press('Reset code');

    await waitFor(() => expect(server.applied(CODE_RESET)).toHaveLength(1));
    const [sent] = server.requests(CODE_RESET);
    expect(sent.path).toBe('/wifi/admin/codes/201/reset');
    expect(sent.bearer).toBe(app.token);
    expect(sent.idempotencyKey).toBeTruthy();
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('warning');

    expect(await screen.findByTestId('wifi-user-updating')).toBeTruthy();
    expect(within(screen.getByTestId('wifi-user-status')).getByText('Updating')).toBeTruthy();
    expect(screen.getByText('Change in progress')).toBeTruthy();
    expect(screen.getByTestId('wifi-user-reset').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByRole('button', { name: 'Copy code' }).props.accessibilityState).toMatchObject({ disabled: true });

    // The on-site machine finishes; the card asks again every 5 seconds while it waits.
    admin.applyChange('TEST0101');
    await waitFor(() => expect(within(screen.getByTestId('wifi-user-status')).getByText('Active')).toBeTruthy(), { timeout: 9000 });

    // The new code is hidden again, however the old one was left; the approver shows it when they want it.
    expect(screen.getByText(MASKED_CODE)).toBeTruthy();
    expect(screen.queryByText('reefshell61')).toBeNull();
    await press('Show code');
    expect(await screen.findByText('reefshell61')).toBeTruthy();
  });

  it('says the server\'s sentence and reads again when a change is already in progress', async () => {
    const { server } = await openWith(screenOf(), { admin: { codes: [codeRow(201, person(101, 'Ali Testson', 'Housekeeping'), { status: 'active' })] } });
    await screen.findByTestId('wifi-user-code-card');
    // Another change is started elsewhere between the read and the press.
    server.post('/wifi/admin/codes/:id/reset', () => apiError('validation_failed', 'A change for this person is already in progress.', 422), { idempotency: 'required' });

    await fireEvent.press(screen.getByTestId('wifi-user-reset'));
    await press('Reset code');

    expect(await screen.findByText('A change for this person is already in progress.')).toBeTruthy();
    await waitFor(() => expect(server.requests(USER).length).toBeGreaterThanOrEqual(2));
  });
});

describe('the MAC lock', () => {
  it('shows the lock as it is, and asks first: it issues a new code and signs every device out', async () => {
    const { server } = await openWith(screenOf());
    await screen.findByTestId('wifi-user-code-card');
    const lock = screen.getByRole('switch', { name: 'MAC lock' });
    expect(lock.props.accessibilityState).toMatchObject({ checked: false });

    await fireEvent.press(lock);

    expect(await screen.findByText('Turn MAC lock on?')).toBeTruthy();
    expect(screen.getByText('Turning it on issues a new code and signs every device out.')).toBeTruthy();
    await press('Cancel');
    await waitFor(() => expect(screen.queryByText('Turn MAC lock on?')).toBeNull());
    expect(server.requests(MAC_LOCK)).toHaveLength(0);
    expect(screen.getByRole('switch', { name: 'MAC lock' }).props.accessibilityState).toMatchObject({ checked: false });
  });

  it('turns it on once confirmed: one POST with enabled true, the switch on, the card "Updating"', async () => {
    const { server, admin } = await openWith(screenOf());
    await screen.findByTestId('wifi-user-code-card');

    await fireEvent.press(screen.getByRole('switch', { name: 'MAC lock' }));
    await press('Turn on');

    await waitFor(() => expect(server.applied(MAC_LOCK)).toHaveLength(1));
    const [sent] = server.requests(MAC_LOCK);
    expect(sent.path).toBe('/wifi/admin/codes/201/mac-lock');
    expect(sent.body).toEqual({ enabled: true });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(admin.codes.find((row) => row.id === 201)?.mac_lock).toBe(true);
    expect(await screen.findByTestId('wifi-user-updating')).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'MAC lock' }).props.accessibilityState).toMatchObject({ checked: true, disabled: true });
  });

  it('turns it off the same way, with its own question', async () => {
    const { server } = await openWith(screenOf('TEST0102', 'Shaz Testova'));
    await screen.findByTestId('wifi-user-code-card');
    expect(screen.getByRole('switch', { name: 'MAC lock' }).props.accessibilityState).toMatchObject({ checked: true });

    await fireEvent.press(screen.getByRole('switch', { name: 'MAC lock' }));
    expect(await screen.findByText('Turn MAC lock off?')).toBeTruthy();
    expect(screen.getByText('Turning it off issues a new code and signs every device out.')).toBeTruthy();
    await press('Turn off');

    await waitFor(() => expect(server.applied(MAC_LOCK)).toHaveLength(1));
    expect(server.requests(MAC_LOCK)[0].body).toEqual({ enabled: false });
  });
});

describe('a person with no code', () => {
  it('says "No code yet" with "Create code", and makes the code with the user reset route', async () => {
    const { server } = await openWith(screenOf('TEST0199', 'Nobody Tested'));

    expect(await screen.findByText('No code yet')).toBeTruthy();
    expect(screen.getByText('TEST0199 signs in with their staff ID until a code is made.')).toBeTruthy();
    expect(screen.queryByRole('switch', { name: 'MAC lock' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Show code' })).toBeNull();

    await press('Create code');

    await waitFor(() => expect(server.applied(USER_RESET)).toHaveLength(1));
    expect(server.requests(USER_RESET)[0].path).toBe('/wifi/admin/users/TEST0199/reset');
    expect(server.requests(CODE_RESET)).toHaveLength(0);
    expect(await screen.findByTestId('wifi-user-updating')).toBeTruthy();
  });
});

describe('a change that failed', () => {
  it('shows what the gateway said, and "Try again" asks before it resets', async () => {
    const { server } = await openWith(screenOf(), {
      admin: { codes: [codeRow(201, person(101, 'Ali Testson', 'Housekeeping'), { status: 'failed', error: 'The gateway did not answer.' })] },
    });

    expect(await screen.findByTestId('wifi-user-failed')).toBeTruthy();
    expect(screen.getByText("The last change didn't go through")).toBeTruthy();
    expect(screen.getByText('The gateway did not answer.')).toBeTruthy();
    expect(within(screen.getByTestId('wifi-user-status')).getByText('Failed')).toBeTruthy();

    await press('Try again');
    expect(await screen.findByText('Reset Ali Testson’s WiFi code?')).toBeTruthy();
    expect(server.requests(CODE_RESET)).toHaveLength(0);
  });
});

describe('without a connection', () => {
  it('keeps the card, still shows and copies the code, and answers "Needs a connection" to every change', async () => {
    const { app, server } = await openWith(screenOf());
    await screen.findByTestId('wifi-user-code-card');
    await app.setOnline(false);

    expect(await screen.findByTestId('wifi-user-offline')).toBeTruthy();
    expect(screen.getByText('Offline · changes need a connection')).toBeTruthy();
    expect(screen.getByTestId('wifi-user-reset').props.accessibilityState).toMatchObject({ disabled: true });

    await press('Show code');
    expect(await screen.findByText(SECRET_CODE)).toBeTruthy();
    await press('Copy code');
    await waitFor(() => expect(copy).toHaveBeenCalledWith(SECRET_CODE));

    await fireEvent.press(screen.getByTestId('wifi-user-reset'));
    expect(await screen.findByText('Needs a connection')).toBeTruthy();
    expect(screen.queryByText('Reset Ali Testson’s WiFi code?')).toBeNull();
    expect(server.requests(CODE_RESET)).toHaveLength(0);
  });
});

describe('what stays in memory', () => {
  it('keeps the code in memory only: persist is false, nothing is written to the disk, and it is gone when the screen closes', async () => {
    const { app } = await openWith(screenOf());
    await screen.findByTestId('wifi-user-code-card');
    await press('Show code');
    await screen.findByText(SECRET_CODE);

    const queries = app.client.getQueryCache().findAll({ queryKey: wifiAdminKeys.user('TEST0101') });
    expect(queries).toHaveLength(1);
    expect(queries[0].meta).toMatchObject({ persist: false });
    const stored = await AsyncStorage.multiGet(await AsyncStorage.getAllKeys());
    expect(JSON.stringify(stored)).not.toContain(SECRET_CODE);

    app.unmount();

    await waitFor(() => expect(app.client.getQueryCache().findAll({ queryKey: wifiAdminKeys.all() })).toHaveLength(0));
  });
});

describe('no access, a missing person and a failed read', () => {
  it('shows the no-access state to a person without wifi.admin, and asks the server for nothing', async () => {
    const { server } = await openWith(screenOf(), { caps: STAFF_CAPS });

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(screen.queryByTestId('wifi-user-code-card')).toBeNull();
    expect(server.requests(USER)).toHaveLength(0);
  });

  it('shows the no-access state when the server answers 403', async () => {
    await openWith(screenOf(), { caps: APPROVER_CAPS, admin: { forbidden: true } });

    expect(await screen.findByTestId('wifi-user-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('wifi-user-code-card')).toBeNull();
  });

  it('says "We couldn\'t find that person" for a staff ID nobody has', async () => {
    await openWith(screenOf('TEST0777', null));

    expect(await screen.findByTestId('wifi-user-missing')).toBeTruthy();
    expect(screen.getByText("We couldn't find that person")).toBeTruthy();
  });

  it('says so, without asking the server, for a staff ID that has no route', async () => {
    const { server } = await openWith(screenOf('../etc', null));

    expect(await screen.findByTestId('wifi-user-missing')).toBeTruthy();
    expect(server.requests(USER)).toHaveLength(0);
  });

  it('shows a skeleton with the footprint of the card while it loads', async () => {
    const held = deferred();
    await openWith(screenOf(), {
      customize: (fake, admin) =>
        fake.get('/wifi/admin/users/:staffId', async () => {
          await held.promise;
          return ok({ id: 201, exists: true, code: SECRET_CODE, device_limit: 2, devices_online: 1, mac_lock: false, status: 'active', error: null, last_rotated_at: admin.codes[0].last_rotated_at });
        }),
    });

    expect(await screen.findByTestId('wifi-user-skeleton')).toBeTruthy();
    expect(screen.getByLabelText('Loading')).toBeTruthy();
    expect(screen.queryByTestId('wifi-user-code-card')).toBeNull();

    held.release();
    expect(await screen.findByTestId('wifi-user-code-card')).toBeTruthy();
  });

  it('says it could not load, and reads again on "Try again"', async () => {
    let broken = true;
    const { server } = await openWith(screenOf(), {
      customize: (fake, admin) => {
        fake.get('/wifi/admin/users/:staffId', () =>
          broken
            ? apiError('server_error', 'Something broke.', 500)
            : ok({ id: 201, exists: true, code: SECRET_CODE, device_limit: 2, devices_online: 1, mac_lock: false, status: 'active', error: null, last_rotated_at: admin.codes[0].last_rotated_at }),
        );
      },
    });

    expect(await screen.findByTestId('wifi-user-error')).toBeTruthy();
    expect(screen.getByText("Couldn't load this code")).toBeTruthy();
    broken = false;
    await press('Try again');

    expect(await screen.findByTestId('wifi-user-code-card')).toBeTruthy();
    expect(server.requests(USER).length).toBeGreaterThanOrEqual(2);
  });
});

describe('the card on its own (for a profile)', () => {
  it('is the same card without a title, and takes only the staff ID', async () => {
    await openWith(<WifiAdminUserCard staffId="TEST0101" />);

    expect(await screen.findByTestId('wifi-user-card')).toBeTruthy();
    expect(screen.getByTestId('wifi-user-code-card')).toBeTruthy();
    expect(screen.getByTestId('wifi-user-details-card')).toBeTruthy();
    expect(screen.getByText(MASKED_CODE)).toBeTruthy();
    // Without a name it asks about "this WiFi code".
    await fireEvent.press(screen.getByTestId('wifi-user-reset'));
    expect(await screen.findByText('Reset this WiFi code?')).toBeTruthy();
  });

  it('draws nothing at all for a person without wifi.admin, and asks nothing', async () => {
    const { server } = await openWith(<WifiAdminUserCard staffId="TEST0101" />, { caps: STAFF_CAPS });

    await waitFor(() => expect(screen.queryByTestId('wifi-user-card')).toBeNull());
    expect(screen.queryByTestId('wifi-user-code-card')).toBeNull();
    expect(screen.queryByTestId('forbidden-state')).toBeNull();
    expect(server.requests(USER)).toHaveLength(0);
  });

  it('draws nothing when the server answers 403, unless the host asked for the no-access state', async () => {
    await openWith(<WifiAdminUserCard staffId="TEST0101" />, { admin: { forbidden: true } });
    await waitFor(() => expect(screen.queryByTestId('wifi-user-skeleton')).toBeNull());
    expect(screen.queryByTestId('wifi-user-card')).toBeNull();
    expect(screen.queryByTestId('wifi-user-forbidden')).toBeNull();
  });
});
