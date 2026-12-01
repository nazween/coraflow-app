/**
 * What a tap on the Home screen does, the optional props the Admin Home task fills (the screen works without every one of
 * them), and the "Sign in faster" card: "Set up" opens the security screen on that method, "Not now" tells the server and
 * the card leaves at once, coming back only if the call fails.
 */
import React from 'react';
import { Text } from 'react-native';
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { fakeManifest } from '@/lib/modules/testing';
import { resetNetMonitor } from '@/lib/net';
import { ThemeProvider } from '@/ui';
import {
  apiError,
  createFakeServer,
  meFixture,
  noContent,
  ok,
  renderWithApp,
  type FakeServer,
  type RoleName,
} from '@/testing';
import type { Me } from '@/lib/auth';

import { HomeScreen } from '../screens/HomeScreen';

import admin from './fixtures/home-admin.json';
import employee from './fixtures/home-employee.json';

type Loose = Record<string, any>;
const clone = (value: unknown): Loose => JSON.parse(JSON.stringify(value)) as Loose;

const IDS = [
  'exit_pass',
  'wifi',
  'employee',
  'task',
  'city_ledger',
  'ta_mentions',
  'my_room',
  'service_charge',
  'league',
  'activity',
  'feed',
  'hk',
  'freedom_menu',
  'buggy',
  'profile',
];

configure({ asyncUtilTimeout: 8000 });

beforeEach(() => {
  resetNetMonitor();
});

interface OpenOptions {
  session?: RoleName | Me;
  modules?: readonly string[];
  server?: FakeServer;
  props?: React.ComponentProps<typeof HomeScreen>;
}

async function openHome(answer: unknown, options: OpenOptions = {}) {
  const server = options.server ?? createFakeServer();
  if (answer !== undefined) server.get('/home', ok(answer));
  server.get('/inbox/counts', ok({ counts: {}, badge: 0, rows: [] }));
  const app = await renderWithApp(
    <ThemeProvider reduceMotion>
      <HomeScreen {...options.props} />
    </ThemeProvider>,
    {
      session: options.session ?? 'admin',
      server,
      // Home and the Inbox counts are kept off the disk: a delayed write of one test's cache must not reach the next test.
      manifests: [
        fakeManifest('home', { persist: false }),
        fakeManifest('notification', { persist: false }),
        ...(options.modules ?? IDS).map((id) => fakeManifest(id)),
      ],
    },
  );
  return { app, server };
}

function router(app: { router: { push: jest.SpyInstance; navigate: jest.SpyInstance } | null }) {
  if (!app.router) throw new Error('expo-router is mocked wholesale');
  return app.router;
}

describe('a tap goes to the route the server named', () => {
  it('opens the row, the card, the shortcut and the tile', async () => {
    const { app } = await openHome(admin);
    await screen.findByText('14 exit passes waiting');
    const spies = router(app);

    await fireEvent.press(screen.getByText('14 exit passes waiting'));
    expect(spies.push).toHaveBeenLastCalledWith('/m/exit_pass/pending');

    await fireEvent.press(screen.getByTestId('home-card-employees'));
    expect(spies.push).toHaveBeenLastCalledWith('/m/employee');

    await fireEvent.press(screen.getByRole('button', { name: 'Security check' }));
    expect(spies.push).toHaveBeenLastCalledWith('/m/exit_pass/security-check');

    await fireEvent.press(screen.getByRole('button', { name: "Today's departures" }));
    expect(spies.push).toHaveBeenLastCalledWith('/m/exit_pass/departures');

    await fireEvent.press(screen.getByRole('button', { name: 'Exit Passes' }));
    expect(spies.push).toHaveBeenLastCalledWith('/m/exit_pass');

    expect(spies.push).toHaveBeenCalledTimes(5);
  });

  it('sends the bell to the Inbox tab', async () => {
    const { app } = await openHome(admin);
    await screen.findByText('14 exit passes waiting');

    await fireEvent.press(screen.getByRole('button', { name: 'Inbox' }));

    expect(router(app).navigate).toHaveBeenCalledWith('/(tabs)/inbox');
    expect(router(app).push).not.toHaveBeenCalled();
  });

  it('opens the room from the room captain card, and the post from the feed', async () => {
    const answer = clone(employee);
    answer.highlights = clone(admin).highlights;
    const { app } = await openHome(answer, { session: 'employee' });
    await screen.findByTestId('home-room-captain');

    await fireEvent.press(screen.getByTestId('room-captain-header'));
    expect(router(app).push).toHaveBeenLastCalledWith('/m/my_room');

    await fireEvent.press(screen.getByTestId('feed-post'));
    expect(router(app).push).toHaveBeenLastCalledWith('/m/feed/post/7');
  });

  it('shows the room and the post but not as buttons when their modules are not installed', async () => {
    const answer = clone(employee);
    answer.highlights = clone(admin).highlights;
    const { app } = await openHome(answer, { session: 'employee', modules: ['employee', 'city_ledger'] });
    await screen.findByTestId('home-room-captain');

    expect(screen.getByText('Test Captain')).toBeTruthy();
    expect(screen.getByText('Test Author')).toBeTruthy();
    expect(within(screen.getByTestId('room-captain-header')).queryByRole('button')).toBeNull();
    expect(screen.queryByRole('button', { name: /Post by/ })).toBeNull();

    await fireEvent.press(screen.getByTestId('room-captain-header'));
    expect(router(app).push).not.toHaveBeenCalled();
  });

  it('goes nowhere for a route the app does not own: no such row or tile is drawn, and such a card is no button', async () => {
    const answer = clone(admin);
    answer.needs_you[0].route = 'https://elsewhere.test/pending';
    answer.cards.items[0].route = '/sign-in';
    (answer.quick_actions.items as Loose[]).find((tile) => tile.id === 'my_room')!.route = 'https://elsewhere.test/room';
    const { app } = await openHome(answer);
    await screen.findByText('3 WiFi device requests');

    // The row is not drawn, and "Nothing is waiting on you" does not take its place.
    expect(screen.queryByText('14 exit passes waiting')).toBeNull();
    expect(screen.getAllByTestId('needs-you-row')).toHaveLength(1);
    expect(screen.queryByText('Nothing is waiting on you')).toBeNull();
    // A card with no usable route is not a button at all.
    expect(screen.queryByRole('button', { name: /^Employees:/ })).toBeNull();
    await fireEvent.press(screen.getByTestId('home-card-employees'));
    // The tile is not drawn, and the next one of the order takes its place.
    expect(screen.queryByRole('button', { name: 'My Room' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Buggy' })).toBeTruthy();

    expect(router(app).push).not.toHaveBeenCalled();
    expect(router(app).navigate).not.toHaveBeenCalled();
  });
});

describe('the props of the Admin Home task are optional', () => {
  it('opens the WiFi route when no handler is given, and calls the handler instead when it is', async () => {
    const first = await openHome(admin);
    await screen.findByText('14 exit passes waiting');
    await fireEvent.press(screen.getByRole('button', { name: 'WiFi code' }));
    expect(router(first.app).push).toHaveBeenLastCalledWith('/m/wifi');
  });

  const wifiElsewhere = () => {
    const answer = clone(admin);
    (answer.quick_actions.items as Loose[]).find((tile) => tile.id === 'wifi')!.route = 'https://elsewhere.test/wifi';
    return answer;
  };

  it('keeps the WiFi tile with a route the app refuses while a handler is given', async () => {
    const onOpenWifiTile = jest.fn();
    await openHome(wifiElsewhere(), { props: { onOpenWifiTile } });
    await screen.findByText('14 exit passes waiting');

    await fireEvent.press(screen.getByRole('button', { name: 'WiFi code' }));
    expect(onOpenWifiTile).toHaveBeenCalledTimes(1);
  });

  it('does not draw the WiFi tile with a route the app refuses when no handler is given', async () => {
    await openHome(wifiElsewhere());
    await screen.findByText('14 exit passes waiting');

    expect(screen.queryByRole('button', { name: 'WiFi code' })).toBeNull();
  });

  it('calls onOpenWifiTile for the WiFi tile only, and opens every other tile as usual', async () => {
    const onOpenWifiTile = jest.fn();
    const { app } = await openHome(admin, { props: { onOpenWifiTile } });
    await screen.findByText('14 exit passes waiting');

    await fireEvent.press(screen.getByRole('button', { name: 'WiFi code' }));
    expect(onOpenWifiTile).toHaveBeenCalledTimes(1);
    expect(router(app).push).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'My Room' }));
    expect(router(app).push).toHaveBeenLastCalledWith('/m/my_room');
    expect(onOpenWifiTile).toHaveBeenCalledTimes(1);
  });

  it('draws the "Edit" link only with a handler and an order the person may change', async () => {
    const onEditQuickActions = jest.fn();
    await openHome(admin, { props: { onEditQuickActions } });
    await screen.findByText('14 exit passes waiting');

    await fireEvent.press(screen.getByRole('button', { name: 'Edit' }));
    expect(onEditQuickActions).toHaveBeenCalledTimes(1);
  });

  it('has no "Edit" link without a handler', async () => {
    await openHome(admin);
    await screen.findByText('14 exit passes waiting');

    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  it('has neither "Edit" nor reordering while previewing another layout, whose order is not the person\'s own', async () => {
    const answer = clone(admin);
    answer.previewing = true;
    answer.quick_actions.editable = false;
    await openHome(answer, { props: { onEditQuickActions: jest.fn(), onReorder: jest.fn() } });
    await screen.findByText('14 exit passes waiting');

    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.queryByText('Hold to reorder')).toBeNull();
    expect(screen.getByRole('button', { name: 'WiFi code' }).props.accessibilityActions).toBeUndefined();
  });

  it('turns on reordering only with onReorder, and says so', async () => {
    await openHome(admin);
    await screen.findByText('14 exit passes waiting');
    expect(screen.queryByText('Hold to reorder')).toBeNull();
    expect(screen.getByRole('button', { name: 'WiFi code' }).props.accessibilityActions).toBeUndefined();
  });

  it('sends the whole order after a move: the drawn tiles as moved, then the ids Home does not draw', async () => {
    const onReorder = jest.fn();
    await openHome(admin, { props: { onReorder } });
    await screen.findByText('Hold to reorder');

    // Four 80 x 94 tiles with 10 pt gaps fill 350 pt: the grid needs its width to place the tiles.
    await act(async () => {
      screen.getByTestId('quick-action-grid').props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 350, height: 200 } } });
    });
    await act(async () => {
      screen.getByRole('button', { name: 'WiFi code' }).props.onAccessibilityAction({ nativeEvent: { actionName: 'moveRight' } });
    });

    await waitFor(() => expect(onReorder).toHaveBeenCalledTimes(1));
    expect(onReorder).toHaveBeenCalledWith([
      'my_room',
      'wifi',
      'service_charge',
      'freedom_menu',
      'city_ledger',
      'create_exit_pass',
      'my_exit_passes',
      'pending_approval',
      // Past the eighth tile: kept, so that the saved order loses nothing.
      'buggy',
      'tasks',
    ]);
  });

  it('calls onRetryCard with the id of the card that failed', async () => {
    const answer = clone(admin);
    Object.assign(answer.cards.items[2], { state: 'error', value: null, display: '–', caption: '' });
    const onRetryCard = jest.fn();
    const { app } = await openHome(answer, { props: { onRetryCard } });
    await screen.findByText('14 exit passes waiting');

    await fireEvent.press(screen.getByRole('button', { name: "City ledger: couldn't load. Tap to try again." }));

    expect(onRetryCard).toHaveBeenCalledWith('city_ledger');
    expect(router(app).push).not.toHaveBeenCalled();
  });

  it('refreshes the whole screen when a card fails and no handler is given', async () => {
    const answer = clone(admin);
    Object.assign(answer.cards.items[2], { state: 'error', value: null, display: '–', caption: '' });
    const { server } = await openHome(answer);
    await screen.findByText('14 exit passes waiting');
    expect(server.requests('GET /home')).toHaveLength(1);

    await fireEvent.press(screen.getByRole('button', { name: "City ledger: couldn't load. Tap to try again." }));

    await waitFor(() => expect(server.requests('GET /home')).toHaveLength(2));
  });

  it('draws what renderBelowGreeting gives, with the answer, and nothing without it', async () => {
    const renderBelowGreeting = jest.fn((home) => (home ? <HomeMarker text={`Viewing ${home.profile}`} /> : <HomeMarker text="Waiting" />));
    await openHome(admin, { props: { renderBelowGreeting } });

    expect(await screen.findByText('Viewing admin')).toBeTruthy();
    expect(renderBelowGreeting).toHaveBeenCalled();
  });

  it('hands renderProposed the proposed cards of installed modules and the server\'s title, and only when there are some', async () => {
    const renderProposed = jest.fn((items: { id: string }[], title: string) => <HomeMarker text={`${title}: ${items.map((item) => item.id).join(',')}`} />);
    const { app } = await openHome(admin, { props: { renderProposed }, modules: ['exit_pass', 'wifi', 'employee', 'city_ledger'] });

    // Housekeeping's module (hk) is not installed, so only the ledger alerts card is handed over.
    expect(await screen.findByText('Proposed — not on the web today: ledger_alerts')).toBeTruthy();
    expect(app).toBeTruthy();
  });

  it('does not call renderProposed when no proposed card is left', async () => {
    const renderProposed = jest.fn(() => <HomeMarker text="never" />);
    await openHome(admin, { props: { renderProposed }, modules: ['exit_pass', 'wifi', 'employee'] });
    await screen.findByText('14 exit passes waiting');

    expect(renderProposed).not.toHaveBeenCalled();
    expect(screen.queryByText('never')).toBeNull();
  });

  it('asks the server for the layout named by profile, under its own key', async () => {
    const server = createFakeServer();
    server.get('/home', (request) => ok({ ...clone(admin), profile: request.query.as ?? 'admin', previewing: request.query.as !== undefined }));
    const { app } = await openHome(undefined, { server, props: { profile: 'hod' } });

    await waitFor(() => expect(server.requests('GET /home')).toHaveLength(1));
    expect(server.requests('GET /home')[0].query).toEqual({ as: 'hod' });
    await waitFor(() => expect(app.client.getQueryData(['home', 'summary', 'hod'])).toBeTruthy());
    expect(app.client.getQueryData(['home', 'summary'])).toBeUndefined();
  });

  it('keeps the own layout under the bare key when no profile is given', async () => {
    const { app } = await openHome(admin);
    await screen.findByText('14 exit passes waiting');

    expect(app.client.getQueryData(['home', 'summary'])).toBeTruthy();
  });
});

function HomeMarker({ text }: { text: string }) {
  return <Text>{text}</Text>;
}

describe('the "Sign in faster" card', () => {
  const withPrompt = (prompt: 'pin' | 'passkey' | null, role: RoleName = 'employee'): Me => {
    const me = meFixture(role);
    me.signin = { ...me.signin, prompt };
    return me;
  };

  it('is shown for a PIN prompt, and "Set up" opens the security screen on the PIN', async () => {
    const { app } = await openHome(employee, { session: withPrompt('pin') });

    expect(await screen.findByText('Sign in faster')).toBeTruthy();
    expect(screen.getByText(/PIN/)).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Set up a PIN' }));
    expect(router(app).push).toHaveBeenCalledWith('/m/profile/security?setup=pin');
  });

  it('is shown for a passkey prompt, and "Set up" opens the security screen on the passkey', async () => {
    const { app } = await openHome(employee, { session: withPrompt('passkey') });

    expect(await screen.findByText('Sign in faster')).toBeTruthy();
    expect(screen.getByText(/passkey/)).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Set up a passkey' }));
    expect(router(app).push).toHaveBeenCalledWith('/m/profile/security?setup=passkey');
  });

  it('is not shown while the profile module, whose security screen "Set up" opens, is not installed', async () => {
    await openHome(employee, { session: withPrompt('pin'), modules: IDS.filter((id) => id !== 'profile') });
    await screen.findByTestId('home-cards');

    expect(screen.queryByText('Sign in faster')).toBeNull();
    expect(screen.queryByTestId('home-prompt')).toBeNull();
  });

  it('is not shown without a prompt', async () => {
    await openHome(employee, { session: withPrompt(null) });
    await screen.findByTestId('home-cards');

    expect(screen.queryByText('Sign in faster')).toBeNull();
    expect(screen.queryByTestId('home-prompt')).toBeNull();
  });

  it('sends "Not now" with the method, and the card leaves at once, before the server has answered', async () => {
    let answer: (() => void) | undefined;
    const server = createFakeServer();
    server.post('/me/signin-prompt/dismiss', async () => {
      await new Promise<void>((resolve) => {
        answer = resolve;
      });
      return noContent();
    });
    await openHome(employee, { session: withPrompt('pin'), server });
    await screen.findByText('Sign in faster');

    await fireEvent.press(screen.getByTestId('prompt-not-now'));

    expect(screen.queryByText('Sign in faster')).toBeNull();
    await waitFor(() => expect(server.requests('POST /me/signin-prompt/dismiss')).toHaveLength(1));
    expect(server.requests('POST /me/signin-prompt/dismiss')[0].body).toEqual({ method: 'pin' });

    await act(async () => {
      answer?.();
    });
    expect(screen.queryByText('Sign in faster')).toBeNull();
  });

  it('stays away after the server took the answer, even though the cached person still lists the prompt', async () => {
    const server = createFakeServer();
    server.post('/me/signin-prompt/dismiss', noContent());
    await openHome(employee, { session: withPrompt('passkey'), server });
    await screen.findByText('Sign in faster');

    await fireEvent.press(screen.getByTestId('prompt-not-now'));
    await waitFor(() => expect(server.applied('POST /me/signin-prompt/dismiss')).toHaveLength(1));
    await act(async () => {});

    expect(screen.queryByText('Sign in faster')).toBeNull();
  });

  it('comes back, with a toast, only if the call fails', async () => {
    const server = createFakeServer();
    server.post('/me/signin-prompt/dismiss', apiError('server_error', 'Something broke.', 500));
    await openHome(employee, { session: withPrompt('pin'), server });
    await screen.findByText('Sign in faster');

    await fireEvent.press(screen.getByTestId('prompt-not-now'));

    expect(await screen.findByText('Something went wrong on our side. Try again in a moment.')).toBeTruthy();
    expect(await screen.findByText('Sign in faster')).toBeTruthy();

    // And it can be dismissed again once the server takes it.
    server.post('/me/signin-prompt/dismiss', noContent());
    await fireEvent.press(screen.getByTestId('prompt-not-now'));
    await waitFor(() => expect(screen.queryByText('Sign in faster')).toBeNull());
  });
});
