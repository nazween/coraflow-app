/**
 * The Settings top list through the harness: a fake portal that keeps the settings in memory, the real screen, the real
 * rows. One group per behaviour of the task (D-APP-10 acceptance 2 to 4 and 9): the four groups and their live sub-lines,
 * skeletons while the summary loads, the rows that need a capability, where each row goes, the WhatsApp capsule from the
 * server's cache (never fresh=1, never a poll, never in the way), and the states of a screen.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { apiError, ok } from '@/testing';

import { SettingsHomeScreen } from '../screens/SettingsHomeScreen';
import { BASE, WHATSAPP_PATH, initialState } from '../testing/fakeSettings';
import { ADMIN_CAPS, renderSettingsScreen } from '../testing/render';

const OVERVIEW = `GET ${BASE}`;
const WHATSAPP = `GET ${WHATSAPP_PATH}`;

const row = (id: string) => screen.getByTestId(`settings-row-${id}`);
const hasRow = (id: string) => screen.queryByTestId(`settings-row-${id}`) !== null;
/** A skeleton bar is hidden from screen readers on purpose, so the query has to look at hidden elements too. */
const skeleton = (id: string) => screen.queryByTestId(`settings-row-${id}-skeleton`, { includeHiddenElements: true });

/** A promise a test settles by hand, so a request can be held while the screen is looked at. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('the top list', () => {
  it('shows the four groups of the mockup, each row with its live sub-line, and the footer', async () => {
    await renderSettingsScreen(<SettingsHomeScreen />);

    expect(await screen.findByText('14 departments')).toBeTruthy();
    for (const heading of ['RESORT', 'MESSAGES AND FEED', 'PEOPLE AND SECURITY', 'APP']) expect(screen.getByText(heading)).toBeTruthy();

    // RESORT
    expect(within(row('general')).getByText('General')).toBeTruthy();
    expect(screen.getByText('4 of 5 calendar items shown')).toBeTruthy();
    expect(screen.getByText('15 per page · ledger credit limit 500')).toBeTruthy();
    // MESSAGES AND FEED
    expect(screen.getByText('Email and WhatsApp on · SMS off')).toBeTruthy();
    expect(screen.getByText('smtp.example.test · TLS')).toBeTruthy();
    expect(screen.getByText('TripAdvisor, Booking.com, Google')).toBeTruthy();
    expect(screen.getByText('3 review sources on')).toBeTruthy();
    // PEOPLE AND SECURITY
    expect(screen.getByText('268 people')).toBeTruthy();
    expect(screen.getByText('Session 120 min · code expires in 5 min')).toBeTruthy();
    expect(screen.getByText('Purchasing: 1 approver · Finance: 2 approvers')).toBeTruthy();
    // APP
    expect(screen.getByText('27 of 31 apps shown')).toBeTruthy();

    expect(screen.getByText('Changes apply to the portal and to CoraFlow, for everyone.')).toBeTruthy();
    expect(screen.getAllByText('Settings').length).toBeGreaterThan(0);
    expect(screen.getByText('Cora Cora Maldives · Admin')).toBeTruthy();
  });

  it('has one row for each of the twelve areas, titles in the order of the mockup', async () => {
    await renderSettingsScreen(<SettingsHomeScreen />);
    await screen.findByText('14 departments');

    const order = [
      'General',
      'Calendar',
      'Branding',
      'Notifications',
      'Email authentication',
      'Feed',
      'Scraper',
      'Permissions',
      'Security',
      'Gate pass flow',
      'Guest ID devices',
      'Activity log',
      'Sign-in log',
      'Mobile menu',
    ];
    const shown = screen.getAllByTestId(/^settings-row-[a-z_]+$/).map((node) => within(node).getAllByText(/./)[0].props.children);
    expect(shown).toEqual(order);
  });

  it('draws a skeleton for every live sub-line while the summary loads, with the titles already real', async () => {
    const hold = deferred<unknown>();
    await renderSettingsScreen(<SettingsHomeScreen />, {
      setup: (server, fake) =>
        server.get(BASE, async () => {
          await hold.promise;
          return ok(fake.overview());
        }),
    });

    expect(await screen.findByText('General')).toBeTruthy();
    expect(skeleton('general')).toBeTruthy();
    expect(skeleton('mobile_menu')).toBeTruthy();
    // The rows with words of their own do not wait for the summary.
    expect(skeleton('activity_log')).toBeNull();
    expect(screen.getByText('Who did what, and when')).toBeTruthy();
    expect(screen.queryByText('14 departments')).toBeNull();

    // The answer comes: the bars are replaced by the words.
    hold.resolve(undefined);
    expect(await screen.findByText('14 departments')).toBeTruthy();
    expect(skeleton('general')).toBeNull();
  });

  it('says so when the summary cannot be read, keeps every row open, and reads it again on "Try again"', async () => {
    const app = await renderSettingsScreen(<SettingsHomeScreen />, {
      setup: (server) => server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: OVERVIEW, times: 1 }),
    });

    expect(await screen.findByText("Couldn't load the summary")).toBeTruthy();
    expect(skeleton('general')).toBeNull();
    for (const id of ['general', 'calendar', 'security', 'mobile_menu']) expect(hasRow(id)).toBe(true);

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('14 departments')).toBeTruthy();
    expect(screen.queryByText("Couldn't load the summary")).toBeNull();
    expect(app.server.requests(OVERVIEW).length).toBeGreaterThan(1);
  });
});

describe('the rows that need a capability', () => {
  it('hides Email authentication, Guest ID devices and both logs from an Admin who lacks their keys', async () => {
    const app = await renderSettingsScreen(<SettingsHomeScreen />, { caps: ['settings.access'] });
    await screen.findByText('14 departments');

    for (const id of ['email_authentication', 'guest_id_devices', 'activity_log', 'signin_log']) expect(hasRow(id)).toBe(false);
    expect(screen.queryByText('Email authentication')).toBeNull();
    // Everything else is there.
    for (const id of ['general', 'calendar', 'branding', 'notifications', 'feed', 'scraper', 'permissions', 'security', 'gate_pass', 'mobile_menu']) {
      expect(hasRow(id)).toBe(true);
    }
    expect(app.server.requests(OVERVIEW)).toHaveLength(1);
  });

  it.each([
    ['settings.email_auth', ['email_authentication']],
    ['guest_id_devices.access', ['guest_id_devices']],
    ['activity_log.access', ['activity_log', 'signin_log']],
  ])('%s shows its row alone', async (cap, shown) => {
    await renderSettingsScreen(<SettingsHomeScreen />, { caps: ['settings.access', cap] });
    await screen.findByText('14 departments');

    const gated = ['email_authentication', 'guest_id_devices', 'activity_log', 'signin_log'];
    for (const id of gated) expect(hasRow(id)).toBe(shown.includes(id));
  });

  it('shows nothing and asks for nothing without settings.access', async () => {
    const app = await renderSettingsScreen(<SettingsHomeScreen />, { caps: [] });

    expect(await screen.findByText("You don't have access")).toBeTruthy();
    expect(screen.queryByTestId('settings-row-general')).toBeNull();
    expect(app.server.requests(OVERVIEW)).toHaveLength(0);
    expect(app.server.requests(WHATSAPP)).toHaveLength(0);
  });
});

describe('where the rows go', () => {
  it.each([
    ['general', '/m/settings/general'],
    ['calendar', '/m/settings/calendar'],
    ['branding', '/m/settings/branding'],
    ['notifications', '/m/settings/notifications'],
    ['email_authentication', '/m/settings/email-authentication'],
    ['feed', '/m/feed_settings'],
    ['scraper', '/m/settings/scraper'],
    ['permissions', '/m/settings/permissions'],
    ['security', '/m/settings/security'],
    ['gate_pass', '/m/settings/gate-pass'],
    ['guest_id_devices', '/m/guest_id_devices'],
    ['activity_log', '/m/activity_log/users'],
    ['signin_log', '/m/activity_log/signins'],
    ['mobile_menu', '/m/settings/mobile-menu'],
  ])('%s pushes %s', async (id, route) => {
    const app = await renderSettingsScreen(<SettingsHomeScreen />, { caps: ADMIN_CAPS });
    await screen.findByText('14 departments');

    await fireEvent.press(row(id));

    expect(app.router?.push).toHaveBeenCalledWith(route);
  });

  it('has a Back button that says where it goes', async () => {
    await renderSettingsScreen(<SettingsHomeScreen />);
    await screen.findByText('14 departments');
    expect(screen.getByRole('button', { name: 'Back to Apps' })).toBeTruthy();
  });
});

describe('the WhatsApp capsule on the Notifications row', () => {
  it('shows the state from the server and asks without fresh=1, once, with no polling', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    try {
      const app = await renderSettingsScreen(<SettingsHomeScreen />);
      expect(await screen.findByText('Disconnected')).toBeTruthy();
      expect(within(screen.getByTestId('whatsapp-pill')).getByText('Disconnected')).toBeTruthy();

      const [request] = app.server.requests(WHATSAPP);
      expect(request.query.fresh).toBeUndefined();
      expect(Object.keys(request.query)).toEqual([]);

      // Two minutes pass: nothing asks again (no refetch interval).
      await jest.advanceTimersByTimeAsync(120_000);
      expect(app.server.requests(WHATSAPP)).toHaveLength(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps the state under ["settings", "whatsapp"] for 30 seconds, with no refetch interval, no retries and nothing on disk', async () => {
    const app = await renderSettingsScreen(<SettingsHomeScreen />);
    await screen.findByText('Disconnected');

    const query = app.client.getQueryCache().find({ queryKey: ['settings', 'whatsapp'] });
    expect(query).toBeDefined();
    expect(query?.meta).toMatchObject({ persist: false });
    const options = query?.observers[0].options;
    expect(options?.staleTime).toBe(30_000);
    expect(options?.refetchInterval).toBe(false);
    expect(options?.retry).toBe(false);
  });

  it.each([
    [{ state: 'open', connected: true }, 'Connected'],
    [{ state: 'connecting', connected: false }, 'Connecting'],
    [{ state: 'offline', connected: false }, 'Gateway offline'],
    [{ state: 'disabled', enabled: false, connected: false }, 'Turned off'],
    [{ state: 'unknown', connected: false }, 'Not checked'],
  ])('shows %j as "%s"', async (patch, label) => {
    const state = initialState();
    Object.assign(state.whatsapp, patch);
    await renderSettingsScreen(<SettingsHomeScreen />, { state });

    expect(await within(await screen.findByTestId('whatsapp-pill')).findByText(label)).toBeTruthy();
  });

  it('says "Not checked" until the answer comes', async () => {
    const hold = deferred<unknown>();
    await renderSettingsScreen(<SettingsHomeScreen />, { setup: (server) => server.get(WHATSAPP_PATH, () => hold.promise) });

    expect(await within(await screen.findByTestId('whatsapp-pill')).findByText('Not checked')).toBeTruthy();
  });

  it('shows "Gateway offline" when the request fails, and never holds up the list', async () => {
    const app = await renderSettingsScreen(<SettingsHomeScreen />, {
      setup: (server) => server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: WHATSAPP, times: 5 }),
    });

    // The rows and their sub-lines are there, whatever the gateway does.
    expect(await screen.findByText('14 departments')).toBeTruthy();
    expect(await within(await screen.findByTestId('whatsapp-pill')).findByText('Gateway offline')).toBeTruthy();
    expect(screen.getByText('27 of 31 apps shown')).toBeTruthy();
    // No retry storm: one request, because the query does not retry.
    await waitFor(() => expect(app.server.requests(WHATSAPP)).toHaveLength(1));
  });

  it('shows "Gateway offline" when a later check fails, even with an earlier answer in the cache', async () => {
    const state = initialState();
    Object.assign(state.whatsapp, { state: 'open', connected: true });
    const app = await renderSettingsScreen(<SettingsHomeScreen />, { state });
    expect(await within(await screen.findByTestId('whatsapp-pill')).findByText('Connected')).toBeTruthy();

    app.server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: WHATSAPP, times: 5 });
    await act(async () => {
      await app.client.refetchQueries({ queryKey: ['settings', 'whatsapp'] });
    });

    expect(await within(screen.getByTestId('whatsapp-pill')).findByText('Gateway offline')).toBeTruthy();
    expect(within(screen.getByTestId('whatsapp-pill')).queryByText('Connected')).toBeNull();
  });

  it('lets a screen reader hear the state too: it is in the hint of the row', async () => {
    await renderSettingsScreen(<SettingsHomeScreen />);
    await screen.findByText('Disconnected');

    expect(screen.getByRole('button', { name: 'Notifications' }).props.accessibilityHint).toBe('Email and WhatsApp on · SMS off. WhatsApp: Disconnected');
  });

  it('shows the capsule only on the Notifications row', async () => {
    await renderSettingsScreen(<SettingsHomeScreen />);
    await screen.findByText('Disconnected');

    expect(screen.getAllByTestId('whatsapp-pill')).toHaveLength(1);
    expect(within(row('notifications')).getByTestId('whatsapp-pill')).toBeTruthy();
  });
});

describe('the states of a screen', () => {
  it('says the settings cannot be changed while the phone is offline, and keeps the rows', async () => {
    const app = await renderSettingsScreen(<SettingsHomeScreen />);
    await screen.findByText('14 departments');

    await app.setOnline(false);

    expect(await screen.findByText("Offline · settings can't be changed")).toBeTruthy();
    expect(screen.getByText('14 departments')).toBeTruthy();
    expect(hasRow('general')).toBe(true);
  });

  it('goes offline with no saved summary: no endless skeleton, a way to try again', async () => {
    const app = await renderSettingsScreen(<SettingsHomeScreen />);
    await screen.findByText('14 departments');

    await app.setOnline(false);
    // Nothing saved any more: the summary query now waits for a connection.
    await act(async () => {
      await app.client.resetQueries({ queryKey: ['settings', 'overview'] });
    });

    expect(await screen.findByText("Offline · settings can't be changed")).toBeTruthy();
    expect(await screen.findByText("Couldn't load the summary")).toBeTruthy();
    expect(skeleton('general')).toBeNull();
    expect(hasRow('general')).toBe(true);

    // Back online, the waiting query goes out by itself.
    await app.setOnline(true);
    expect(await screen.findByText('14 departments')).toBeTruthy();
  });

  it('refreshes the summary again when the screen is pulled down', async () => {
    const app = await renderSettingsScreen(<SettingsHomeScreen />);
    await screen.findByText('14 departments');

    app.fake.state.departments = 15;
    const refresh = screen.getByTestId('screen-scroll').props.refreshControl;
    await refresh.props.onRefresh();

    expect(await screen.findByText('15 departments')).toBeTruthy();
  });
});
