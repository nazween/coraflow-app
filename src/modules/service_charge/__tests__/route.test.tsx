/**
 * The routes /m/service_charge and /m/service_charge/manage through the real app: the route files, the boot gate and the navigator, with the
 * module's own manifest next to Home's. They prove (acceptance 5 and 6) that Home's service charge card and tile, drawn by Home from the
 * server's answer, open the screen; that a change notice makes the screen and Home read again; and that the screen reads again when it is
 * opened from the "Service Charge Updated" notification, with the push extras of the portal switched on and switched off.
 */
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import { openLinkInput } from '@/features/shell/wiring';
import { fakeManifest } from '@/lib/modules/testing';
import homeManifest from '@/modules/home/module';
import { createFakeServer, fakeNotice, fakeSocket, ok, renderApp, type RoutedHarness } from '@/testing';

import manifest from '../module';
import { EVERYONE_CAPS, MANAGER_CAPS, patient, pinToday, quietNativeBits, reduceMotion, settle, unpinToday } from '../testing/open';
import { createPortal, installServiceChargeRoutes, type ServiceChargePortal } from '../testing/portal';

// Jest hoists this above the imports: the app's realtime manager gets the fake client instead of the real library.
jest.mock('pusher-js/react-native', () => jest.requireActual('@/testing/socket').pusherModule);

patient();

/** The Home tab and the Inbox are kept off the disk here: a delayed write of one test's cache must not reach the next test. */
const manifests = () => [{ ...homeManifest, persist: false }, { ...manifest, persist: false }, fakeManifest('notification', { persist: false })];

/** What GET /home answers: Home draws the service charge card and the tile from it, and opens the route it names. */
const HOME = {
  profile: 'employee',
  as_of: '2026-11-22T09:41:00+05:00',
  greeting: { first_name: 'Testo', date: '2026-11-22', line: 'Test Kitchen', line_icon: 'clock' },
  cards: {
    title: 'Resort today',
    items: [
      {
        id: 'service_charge',
        label: 'Service charge',
        kind: 'money',
        value: 1500.5,
        display: '$1,500.50',
        caption: 'November',
        icon: 'coins',
        module: 'service_charge',
        route: '/m/service_charge',
        // The resource on the portal always sends these three; Home drops a card that leaves one out.
        state: 'ok',
        progress: null,
        tone: 'default',
      },
    ],
  },
  quick_actions: {
    order: ['service_charge'],
    editable: false,
    items: [
      {
        id: 'service_charge',
        label: 'Service Charge',
        icon: 'coins',
        module: 'service_charge',
        route: '/m/service_charge',
        badge: { kind: 'money', display: '$1,500.50' },
      },
    ],
  },
};

/** The data of the "Service Charge Updated" push, as the portal sends it with its extras on and with them off. */
const PUSH = [
  ['with the extras on (a route in the data)', { type: 'service_charge_updated', url: '/service-charge', notification_id: '7', route: '/m/service_charge' }],
  ['with the extras off (the web path)', { type: 'service_charge_updated', url: '/service-charge', notification_id: '7' }],
] as const;

const SCREEN = '/m/service_charge';
const MANAGE = '/m/service_charge/manage';
const SETTINGS = { realtime: { versions: true, socket: true, poll_seconds: 30, host: 'relay.test', port: 443, key: 'test-app-key', scheme: 'https' } };

/** What the numeral shows on the screen that is on top. */
const amountText = () => {
  const numerals = screen.getAllByTestId('service-charge-amount');
  return String(numerals[numerals.length - 1].props.children);
};

let restoreNativeBits: () => void = () => undefined;
let reduceMotionSpy: jest.SpyInstance | null = null;

beforeEach(() => {
  configure({ defaultIncludeHiddenElements: true });
  pinToday();
  restoreNativeBits = quietNativeBits();
  reduceMotionSpy = reduceMotion();
});

afterEach(() => {
  restoreNativeBits();
  reduceMotionSpy?.mockRestore();
  reduceMotionSpy = null;
  unpinToday();
});

interface Opened {
  app: RoutedHarness;
  server: ReturnType<typeof createFakeServer>;
  portal: ServiceChargePortal;
}

interface OpenOptions {
  caps?: readonly string[];
  session?: 'employee' | 'admin';
  /** For a realtime test: the socket is on. */
  live?: boolean;
}

/** The whole app, signed in, on the Home tab, with the service charge routes and Home's answer on the server. */
async function openApp(options: OpenOptions = {}): Promise<Opened> {
  const server = createFakeServer();
  const portal = createPortal();
  installServiceChargeRoutes(server, portal);
  server.get('/home', ok(HOME));
  server.get('/inbox/counts', ok({ counts: {}, badge: 0, rows: [] }));
  const app = await renderApp({
    session: options.session ?? 'employee',
    caps: options.caps ?? EVERYONE_CAPS,
    server,
    manifests: manifests(),
    settings: options.live ? SETTINGS : undefined,
    // No `noJitter` here: it pins Math.random, and the real navigator needs it for its state keys (the gate then never moves).
  });
  await screen.findByTestId('tabs-layout');
  return { app, server, portal };
}

async function push(href: string, testID: string): Promise<void> {
  await act(async () => {
    router.push(href as never);
  });
  expect(await screen.findByTestId(testID)).toBeTruthy();
}

async function backHome(): Promise<void> {
  await act(async () => {
    router.back();
  });
  await screen.findByTestId('tabs-layout');
}

/** Brings the socket up, as the relay would. */
async function goLive(app: RoutedHarness) {
  const socket = fakeSocket(app.me?.user.id ?? 0);
  await waitFor(() => expect(socket.exists).toBe(true));
  await act(async () => {
    socket.connect();
  });
  await waitFor(() => expect(socket.live).toBe(true));
  return socket;
}

describe(SCREEN, () => {
  it('opens from its route file and shows the latest amount and the months', async () => {
    const { app } = await openApp();

    await push(SCREEN, 'service-charge-screen');

    expect(await screen.findByTestId('service-charge-months')).toBeTruthy();
    expect(amountText()).toBe('$1,500.50');
    expect(app.pathname()).toBe(SCREEN);
  });

  it('leaves through the Back button, back to the screen it was opened from', async () => {
    const { app } = await openApp();
    await push(SCREEN, 'service-charge-screen');
    await screen.findByTestId('service-charge-months');

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

    await screen.findByTestId('tabs-layout');
    expect(app.pathname()).not.toBe(SCREEN);
  });

  it('has a tile in the Apps tab for a person who holds service_charge.menu, and opens from it', async () => {
    await openApp();
    await act(async () => {
      router.navigate('/apps');
    });
    await screen.findByTestId('apps-screen');

    await fireEvent.press(await screen.findByRole('button', { name: /^Service Charge$/ }));

    expect(await screen.findByTestId('service-charge-months')).toBeTruthy();
  });

  it('is no tile in the Apps tab for a person without service_charge.menu', async () => {
    await openApp({ caps: ['service_charge.access'] });
    await act(async () => {
      router.navigate('/apps');
    });

    // Home's tile for the same module sits under the Apps screen and says the same words: only the Apps screen is looked at.
    const apps = await screen.findByTestId('apps-screen');
    expect(within(apps).queryByText('Service Charge')).toBeNull();
  });
});

describe(MANAGE, () => {
  it('opens from its route file for a manager', async () => {
    const { app } = await openApp({ caps: MANAGER_CAPS, session: 'admin' });

    await push(MANAGE, 'service-charge-manage-screen');

    expect(await screen.findByTestId('service-charge-manage-row-100')).toBeTruthy();
    expect(app.pathname()).toBe(MANAGE);
  });

  it('shows the forbidden state on the route for a person without service_charge.manage', async () => {
    const { server } = await openApp({ caps: EVERYONE_CAPS, session: 'admin' });

    await push(MANAGE, 'service-charge-manage-screen');

    expect(await screen.findByTestId('service-charge-manage-forbidden')).toBeTruthy();
    expect(server.requests('/admin/service-charge')).toEqual([]);
  });

  it('is reached from the Manage button of the screen, and Back returns to the screen', async () => {
    const { app } = await openApp({ caps: MANAGER_CAPS, session: 'admin' });
    await push(SCREEN, 'service-charge-screen');
    await screen.findByTestId('service-charge-months');

    await fireEvent.press(screen.getByTestId('service-charge-manage'));
    await screen.findByTestId('service-charge-manage-row-100');
    expect(app.pathname()).toBe(MANAGE);

    // The screen under it also has a Back button (hidden elements are included here): the one of the Manage screen is pressed.
    await fireEvent.press(within(screen.getByTestId('service-charge-manage-screen')).getByRole('button', { name: 'Back' }));

    await screen.findByTestId('service-charge-months');
    await waitFor(() => expect(app.pathname()).toBe(SCREEN));
  });
});

describe("Home's service charge card and tile", () => {
  it('are drawn by Home from the server, and each opens the Service charge screen', async () => {
    const { app, server } = await openApp();

    const card = await screen.findByTestId('home-card-service_charge');
    // A widget holds several texts (its label, its number, its caption), so its words are matched in part.
    expect(card).toHaveTextContent('Service charge', { exact: false });
    expect(card).toHaveTextContent('$1,500.50', { exact: false });
    const tile = () => screen.findByRole('button', { name: 'Service Charge, $1,500.50' });
    expect(await tile()).toBeTruthy();
    expect(server.requests('GET /service-charge')).toHaveLength(0);

    await fireEvent.press(card);

    expect(await screen.findByTestId('service-charge-months')).toBeTruthy();
    expect(app.pathname()).toBe(SCREEN);
    expect(server.requests('GET /service-charge')).toHaveLength(1);

    await backHome();

    await fireEvent.press(await tile());

    expect(await screen.findByTestId('service-charge-hero')).toBeTruthy();
    expect(app.pathname()).toBe(SCREEN);
  });

  it('paint the hero from GET /service-charge/current as soon as the screen opens', async () => {
    const { server } = await openApp();

    await fireEvent.press(await screen.findByTestId('home-card-service_charge'));
    await screen.findByTestId('service-charge-hero');

    expect(server.requests('GET /service-charge/current')).toHaveLength(1);
    expect(server.requests('GET /service-charge')).toHaveLength(1);
  });
});

describe('a change notice while the screen is open over Home', () => {
  it('makes the screen and Home read again, so the card and the hero agree', async () => {
    const { app, server, portal } = await openApp({ live: true });
    await goLive(app);
    await push(SCREEN, 'service-charge-screen');
    await settle(app);
    const home = server.requests('GET /home').length;
    const list = server.requests('GET /service-charge').length;
    expect(amountText()).toBe('$1,500.50');

    portal.months[0].amount = 1600;
    const socket = fakeSocket(app.me?.user.id ?? 0);
    socket.emit([fakeNotice('service_charge', 'charge', 100, 'updated')]);

    await waitFor(() => expect(server.requests('GET /service-charge').length).toBe(list + 1));
    await waitFor(() => expect(amountText()).toBe('$1,600.00'));
    await waitFor(() => expect(server.requests('GET /home').length).toBe(home + 1));
  });
});

describe('opened from the "Service Charge Updated" notification', () => {
  it.each(PUSH)('reads again and shows the amount that was saved, although what it has is not stale (%s)', async (_name, data) => {
    const { app, server, portal } = await openApp();
    await push(SCREEN, 'service-charge-screen');
    await settle(app);
    await backHome();
    const list = server.requests('GET /service-charge').length;

    // A manager saved a new amount while this phone had no socket: nothing told it, and its answers are a moment old.
    portal.months[0].amount = 1600;

    expect(openLinkInput(data, { router })).toBe('opened');

    await screen.findByTestId('service-charge-months');
    await waitFor(() => expect(server.requests('GET /service-charge').length).toBe(list + 1));
    await waitFor(() => expect(amountText()).toBe('$1,600.00'));
    expect(app.pathname()).toBe(SCREEN);
  });

  it('reads again although the screen is already open', async () => {
    const { app, server, portal } = await openApp();
    await push(SCREEN, 'service-charge-screen');
    await settle(app);
    const list = server.requests('GET /service-charge').length;
    portal.months[0].amount = 1600;

    expect(openLinkInput(PUSH[0][1], { router })).toBe('opened');

    await waitFor(() => expect(server.requests('GET /service-charge').length).toBe(list + 1));
    await waitFor(() => expect(amountText()).toBe('$1,600.00'));
    expect(app.pathname()).toBe(SCREEN);
  });

  it('leads a person without service_charge.access to the Inbox instead, and the screen is never asked for anything', async () => {
    const { app, server } = await openApp({ caps: [] });

    // A push tap always ends somewhere: without the module's capability the shell shows the Inbox (the row of the push when it
    // names one), never the screen.
    for (const data of [PUSH[0][1], PUSH[1][1]]) {
      expect(openLinkInput(data, { router })).toBe('opened');
      await waitFor(() => expect(app.pathname()).toContain('inbox'));
      expect(app.pathname()).not.toBe(SCREEN);
    }
    expect(server.requests('GET /service-charge')).toEqual([]);
    expect(screen.queryByTestId('service-charge-screen')).toBeNull();
  });

  it('opens the Manage screen from the managers page of the website', async () => {
    const { app } = await openApp({ caps: MANAGER_CAPS, session: 'admin' });

    expect(openLinkInput({ type: 'service_charge_updated', url: '/admin/service-charge' }, { router })).toBe('opened');

    expect(await screen.findByTestId('service-charge-manage-row-100')).toBeTruthy();
    expect(app.pathname()).toBe(MANAGE);
  });

  it('opens the Manage screen for a person who may not manage onto the forbidden state', async () => {
    await openApp({ caps: EVERYONE_CAPS });

    expect(openLinkInput('/admin/service-charge', { router })).toBe('opened');

    expect(await screen.findByTestId('service-charge-manage-forbidden')).toBeTruthy();
  });
});
