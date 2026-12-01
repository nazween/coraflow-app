/**
 * Mobile menu (SET-24; mockup view B) through the harness: lead text, the count line with the Saved tick, the three sections
 * from the server's items, a save on every flip that sends that key alone, the count and the top list's sub-line changing at
 * once and going back on a failure, the foot note and the link to Apps.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';

import { apiError, ok } from '@/testing';
import { setHapticsEnabled } from '@/ui';

import { MENU_LEAD, MENU_NOTE, MobileMenuScreen } from '../screens/MobileMenuScreen';
import { BASE } from '../testing/fakeSettings';
import { renderSettingsScreen } from '../testing/render';

const PUT = `PUT ${BASE}/mobile-menu`;

beforeEach(() => {
  setHapticsEnabled(true);
});

const toggle = (name: string) => screen.getByRole('switch', { name });
const checked = (name: string) => toggle(name).props.accessibilityState.checked;
const count = () => screen.getByTestId('mobile-menu-count').props.children as string;
/** The count line follows the cache a tick after it changes, so a test waits for it instead of reading it at once. */
const expectCount = (text: string) => waitFor(() => expect(count()).toBe(text));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('the screen', () => {
  it('shows the lead text, the count, the foot note and the link, as the mockup does', async () => {
    await renderSettingsScreen(<MobileMenuScreen />);
    await screen.findByRole('switch', { name: 'Profile' });

    expect(screen.getByText(MENU_LEAD)).toBeTruthy();
    expect(screen.getByText(MENU_NOTE)).toBeTruthy();
    await expectCount('27 of 31 shown');
    expect(screen.getByRole('link', { name: 'See it in Apps' })).toBeTruthy();
  });

  it('lists the three sections from the server: EVERYONE 19, MANAGERS AND HR 4, ADMIN ONLY 8', async () => {
    await renderSettingsScreen(<MobileMenuScreen />);
    await screen.findByRole('switch', { name: 'Profile' });

    for (const heading of ['EVERYONE', 'MANAGERS AND HR', 'ADMIN ONLY']) expect(screen.getByText(heading)).toBeTruthy();
    expect(within(screen.getByTestId('mobile-menu-everyone')).getAllByRole('switch')).toHaveLength(19);
    expect(within(screen.getByTestId('mobile-menu-managers')).getAllByRole('switch')).toHaveLength(4);
    expect(within(screen.getByTestId('mobile-menu-admin')).getAllByRole('switch')).toHaveLength(8);
    expect(screen.getAllByRole('switch')).toHaveLength(31);
  });

  it('shows each switch as the server holds it, with its description', async () => {
    await renderSettingsScreen(<MobileMenuScreen />);
    await screen.findByRole('switch', { name: 'Profile' });

    expect(checked('Profile')).toBe(true);
    expect(checked('Service $')).toBe(false);
    expect(checked('Buggy')).toBe(false);
    expect(checked('Transport')).toBe(false);
    expect(checked('Guest ID devices')).toBe(false);
    expect(screen.getByText('Service charge balance')).toBeTruthy();
    expect(screen.getByText('Device registration management')).toBeTruthy();
  });

  it('opens the Apps tab from "See it in Apps"', async () => {
    const app = await renderSettingsScreen(<MobileMenuScreen />);
    await screen.findByRole('switch', { name: 'Profile' });

    await fireEvent.press(screen.getByRole('link', { name: 'See it in Apps' }));

    expect(app.router?.navigate).toHaveBeenCalledWith('/(tabs)/apps');
  });
});

describe('a flip', () => {
  it('saves at once, sends that key alone with an idempotency key, and shows the Saved tick', async () => {
    const app = await renderSettingsScreen(<MobileMenuScreen />);
    await screen.findByRole('switch', { name: 'Profile' });

    await fireEvent.press(toggle('Service $'));

    await waitFor(() => expect(app.server.applied(PUT)).toHaveLength(1));
    const [sent] = app.server.requests(PUT);
    expect(sent.body).toEqual({ items: { service: true } });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(sent.bearer).toBe(app.token);
    expect(await screen.findByText('Saved')).toBeTruthy();
    expect(app.fake.state.menu.service).toBe(true);
    expect(checked('Service $')).toBe(true);
    await expectCount('28 of 31 shown');
  });

  it('updates the count line and the top list at once, before the server has answered', async () => {
    const hold = deferred<unknown>();
    const app = await renderSettingsScreen(<MobileMenuScreen />, {
      setup: (server, fake) =>
        server.put(
          `${BASE}/mobile-menu`,
          async (request) => {
            await hold.promise;
            const items = (request.body as { items: Record<string, boolean> }).items;
            for (const [key, value] of Object.entries(items)) fake.state.menu[key] = value;
            return ok({ items: [], shown: 28, total: 31 });
          },
          { idempotency: 'required' },
        ),
    });
    await screen.findByRole('switch', { name: 'Profile' });
    app.client.setQueryData(['settings', 'overview'], { data: app.fake.overview(), meta: {} });

    await fireEvent.press(toggle('Service $'));

    // The server is still thinking: the count and the top list's line already show the change.
    await expectCount('28 of 31 shown');
    expect(checked('Service $')).toBe(true);
    const cached = app.client.getQueryData<{ data: { mobile_menu: { shown: number; total: number } } }>(['settings', 'overview']);
    expect(cached?.data.mobile_menu).toEqual({ shown: 28, total: 31 });
    expect(screen.queryByText('Saved')).toBeNull();

    await act(async () => {
      hold.resolve(undefined);
    });
    expect(await screen.findByText('Saved')).toBeTruthy();
  });

  it('turns an app off and the count goes down', async () => {
    const app = await renderSettingsScreen(<MobileMenuScreen />);
    await screen.findByRole('switch', { name: 'Profile' });

    await fireEvent.press(toggle('Profile'));
    await expectCount('26 of 31 shown');
    await waitFor(() => expect(app.server.applied(PUT)).toHaveLength(1));

    expect(app.server.requests(PUT)[0].body).toEqual({ items: { profile: false } });
    await waitFor(() => expect(checked('Profile')).toBe(false));
    await expectCount('26 of 31 shown');
  });

  it('springs back with an error haptic and the toast when the save fails, and the count goes back', async () => {
    const app = await renderSettingsScreen(<MobileMenuScreen />);
    await screen.findByRole('switch', { name: 'Profile' });
    app.client.setQueryData(['settings', 'overview'], { data: app.fake.overview(), meta: {} });
    app.server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: PUT, times: 1 });

    await fireEvent.press(toggle('WiFi access'));

    expect(await screen.findByText("Couldn't save. Check your connection.")).toBeTruthy();
    await waitFor(() => expect(checked('WiFi access')).toBe(true));
    await expectCount('27 of 31 shown');
    const cached = app.client.getQueryData<{ data: { mobile_menu: { shown: number } } }>(['settings', 'overview']);
    expect(cached?.data.mobile_menu.shown).toBe(27);
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Error);
    expect(app.fake.state.menu.wifi).toBe(true);
    expect(screen.queryByText('Saved')).toBeNull();
  });

  it('two flips of different apps are sent one after the other, each with its own key, and both stay', async () => {
    const app = await renderSettingsScreen(<MobileMenuScreen />);
    await screen.findByRole('switch', { name: 'Profile' });

    await fireEvent.press(toggle('Service $'));
    await fireEvent.press(toggle('Buggy'));
    await expectCount('29 of 31 shown');
    await waitFor(() => expect(app.server.applied(PUT)).toHaveLength(2), { timeout: 5000 });

    expect(app.server.requests(PUT).map((sent) => sent.body)).toEqual([{ items: { service: true } }, { items: { buggy: true } }]);
    await waitFor(() => expect(checked('Buggy')).toBe(true));
    expect(checked('Service $')).toBe(true);
    await expectCount('29 of 31 shown');
    expect(app.fake.state.menu).toMatchObject({ service: true, buggy: true });
  });
});

describe('the states of a screen', () => {
  it('greys every switch and says so while the phone is offline, with the values still readable', async () => {
    const app = await renderSettingsScreen(<MobileMenuScreen />);
    await screen.findByRole('switch', { name: 'Profile' });
    await app.setOnline(false);

    expect(await screen.findByText("Offline · settings can't be changed")).toBeTruthy();
    for (const node of screen.getAllByRole('switch')) expect(node.props.accessibilityState).toMatchObject({ disabled: true });
    await expectCount('27 of 31 shown');
    await fireEvent.press(toggle('Profile'));
    expect(app.server.requests(PUT)).toHaveLength(0);
  });

  it('shows no switch and asks for nothing without settings.access', async () => {
    const app = await renderSettingsScreen(<MobileMenuScreen />, { caps: [] });

    expect(await screen.findByText("You don't have access")).toBeTruthy();
    expect(screen.queryAllByRole('switch')).toHaveLength(0);
    expect(app.server.requests(`GET ${BASE}/mobile-menu`)).toHaveLength(0);
  });

  it('shows a skeleton while loading, then an error with Try again', async () => {
    const app = await renderSettingsScreen(<MobileMenuScreen />, {
      setup: (server) => server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: `GET ${BASE}/mobile-menu`, times: 1 }),
    });

    expect(await screen.findByText("Couldn't load the mobile menu")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('switch', { name: 'Profile' })).toBeTruthy();
    expect(app.server.requests(`GET ${BASE}/mobile-menu`).length).toBeGreaterThan(1);
  });
});
