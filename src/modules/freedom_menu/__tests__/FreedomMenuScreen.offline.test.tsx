/**
 * The Freedom Menu offline and when it is old: the list is readable from the copy saved on the phone (primed in the query cache,
 * and the real round trip through the persister's own rules), the screen says it is offline, and a copy older than five minutes is
 * read again when the screen opens, when the phone comes back online and on pull to refresh.
 */
import { dehydrate, hydrate, type QueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { formatTime } from '@/lib/format';
import { resetNetMonitor } from '@/lib/net';
import { createRegistry } from '@/lib/modules';
import { createPersister } from '@/lib/query/persist';
import { createFakeServer, createTestQueryClient, ok, type FakeServer } from '@/testing';

import { toFreedomMenu } from '../api';
import { STALE_AFTER_MS } from '../hooks';
import { FREEDOM_MENU_KEY } from '../keys';
import manifest from '../module';
import { freedomMenuAnswerSchema } from '../schemas';
import { openMenu } from '../testing/open';
import { ITEMS, answer, installMenuRoute } from '../testing/portal';

beforeEach(() => resetNetMonitor());

const MINUTE = 60 * 1000;
const menu = () => toFreedomMenu(freedomMenuAnswerSchema.parse(answer()));
const rowIds = () => screen.queryAllByTestId(/^freedom-menu-row-/).map((node) => node.props.testID as string);

/** A client that already holds a copy of the list, fetched `age` milliseconds ago. */
function primed(age: number) {
  const client = createTestQueryClient();
  const stamp = Date.now() - age;
  client.setQueryData(FREEDOM_MENU_KEY, { data: menu(), meta: {} }, { updatedAt: stamp });
  return { client, stamp };
}

function portal(body = answer()): FakeServer {
  const server = createFakeServer();
  installMenuRoute(server, body);
  return server;
}

/** Opens the screen on this server (its route is already installed). `offline` is a cold start without a connection. */
async function open(
  server: FakeServer,
  options: { client?: ReturnType<typeof createTestQueryClient>; offline?: boolean; beforeOpen?: (client: QueryClient) => void } = {},
) {
  const { app } = await openMenu({ server, route: false, ...options });
  return app;
}

describe('offline, from a copy saved on the phone', () => {
  it('shows the whole list with the offline banner, and no skeleton, no error and no request', async () => {
    const server = portal();
    const { client, stamp } = primed(2 * MINUTE);
    await open(server, { client, offline: true });

    expect(await screen.findByText('Water 500 ml')).toBeTruthy();
    expect(rowIds()).toHaveLength(10);
    expect(screen.getByText(`Offline · saved ${formatTime(stamp)}`)).toBeTruthy();
    expect(screen.getByText('You can still read what is saved.')).toBeTruthy();
    expect(screen.getByText('$2.50')).toBeTruthy();
    expect(screen.getByText('Prices are set by Finance and may change. Pay at the Freedom Shop counter.')).toBeTruthy();
    expect(screen.queryByTestId('freedom-menu-skeleton')).toBeNull();
    expect(screen.queryByTestId('freedom-menu-error')).toBeNull();
    expect(screen.queryByTestId('freedom-menu-offline-empty')).toBeNull();
    expect(server.requests('GET /freedom-menu')).toHaveLength(0);
  });

  it('searches and filters by category offline, because the phone does both', async () => {
    const server = portal();
    await open(server, { client: primed(MINUTE).client, offline: true });
    await screen.findByText('Water 500 ml');

    await fireEvent.press(screen.getByRole('radio', { name: 'Food, 4' }));
    await waitFor(() => expect(rowIds()).toHaveLength(4));
    await fireEvent.changeText(screen.getByTestId('freedom-menu-search'), 'plate');
    await waitFor(() => expect(rowIds()).toEqual(['freedom-menu-row-5', 'freedom-menu-row-6']));
    expect(screen.getByTestId('freedom-menu-offline')).toBeTruthy();
    expect(server.requests('GET /freedom-menu')).toHaveLength(0);
  });

  it('keeps the line under the title: the date is the server\'s, not the day of the copy', async () => {
    await open(portal(), { client: primed(MINUTE).client, offline: true });
    await screen.findByText('Water 500 ml');

    expect(screen.getByText(/^Freedom Shop prices \(USD\) · updated \d{1,2} [A-Z][a-z]{2}/)).toBeTruthy();
  });

  it('is saved by the persister, comes back from the disk copy and reads offline', async () => {
    // The first run: online, the list loads and the persister decides what goes to disk.
    const first = await open(portal());
    await screen.findByText('Water 500 ml');
    const persistence = createPersister({
      getUserId: () => 9001,
      isSharedDevice: () => false,
      noPersistModules: createRegistry([manifest]).noPersistModules(),
      storage: null,
    });
    const saved = dehydrate(first.client, persistence.dehydrateOptions);
    expect(saved.queries.map((query) => query.queryKey)).toContainEqual([...FREEDOM_MENU_KEY]);
    first.unmount();
    resetNetMonitor();

    // The next launch, offline: the blob is read back as text (what AsyncStorage holds) and hydrated into the new cache. The
    // second sign-in of this test wipes the cache like a new person's would, so the copy goes in once that has happened.
    const server = portal();
    await open(server, {
      offline: true,
      beforeOpen: (client) => hydrate(client, JSON.parse(JSON.stringify(saved))),
    });

    expect(await screen.findByText('Water 500 ml')).toBeTruthy();
    expect(rowIds()).toHaveLength(10);
    expect(screen.getByTestId('freedom-menu-offline')).toBeTruthy();
    expect(screen.getByText('Offline · saved', { exact: false })).toBeTruthy();
    expect(server.requests('GET /freedom-menu')).toHaveLength(0);
  });

  it('says it cannot load, with another try, when it is offline with nothing saved, and loads when the phone is back', async () => {
    const server = portal();
    const app = await open(server, { offline: true });

    expect(await screen.findByTestId('freedom-menu-offline-empty')).toBeTruthy();
    expect(screen.getByText("Couldn't load the price list")).toBeTruthy();
    expect(screen.getByText('Check your connection and try again.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByTestId('freedom-menu-skeleton')).toBeNull();
    expect(screen.queryByTestId('freedom-menu-search')).toBeNull();

    await app.setOnline(true);
    expect(await screen.findByText('Water 500 ml')).toBeTruthy();
    expect(screen.queryByTestId('freedom-menu-offline-empty')).toBeNull();
  });
});

describe('a copy older than five minutes', () => {
  it('is five minutes, as the plan says', () => {
    expect(STALE_AFTER_MS).toBe(5 * MINUTE);
  });

  it('is read again when the screen opens, and shows the saved copy meanwhile', async () => {
    // The server holds its answer until the test lets it go, so the saved copy can be seen while the new one is on its way.
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const server = createFakeServer();
    server.get('/freedom-menu', async () => {
      await held;
      return ok(answer({ items: ITEMS.map((item) => (item.id === 4 ? { ...item, price: '2.75' } : item)) }));
    });
    const { client } = primed(6 * MINUTE);
    await open(server, { client });

    // The saved copy is there at once, with no skeleton ...
    expect(screen.getByText('$2.50')).toBeTruthy();
    expect(screen.queryByTestId('freedom-menu-skeleton')).toBeNull();
    // ... and the new price replaces it.
    await act(async () => {
      release();
    });
    expect(await screen.findByText('$2.75')).toBeTruthy();
    expect(screen.queryByText('$2.50')).toBeNull();
    expect(server.requests('GET /freedom-menu')).toHaveLength(1);
  });

  it('is not read again when it is under five minutes old', async () => {
    const server = portal();
    const { client } = primed(4 * MINUTE);
    await open(server, { client });
    await screen.findByText('Water 500 ml');
    await act(async () => {
      await Promise.resolve();
    });

    expect(server.requests('GET /freedom-menu')).toHaveLength(0);
  });

  it('is read again when the phone comes back online, and the banner goes', async () => {
    const server = portal();
    const { client } = primed(6 * MINUTE);
    const app = await open(server, { client, offline: true });
    expect(await screen.findByTestId('freedom-menu-offline')).toBeTruthy();
    expect(server.requests('GET /freedom-menu')).toHaveLength(0);

    await app.setOnline(true);

    await waitFor(() => expect(server.requests('GET /freedom-menu')).toHaveLength(1));
    await waitFor(() => expect(screen.queryByTestId('freedom-menu-offline')).toBeNull());
    expect(rowIds()).toHaveLength(10);
  });
});

describe('pull to refresh', () => {
  const pull = async () => {
    await act(async () => {
      screen.getByTestId('freedom-menu-list').props.refreshControl.props.onRefresh();
    });
  };

  it('reads the list again, even when the copy is fresh', async () => {
    const server = portal();
    await open(server, { client: primed(MINUTE).client });
    await screen.findByText('Water 500 ml');
    expect(server.requests('GET /freedom-menu')).toHaveLength(0);

    await pull();

    await waitFor(() => expect(server.requests('GET /freedom-menu')).toHaveLength(1));
    await waitFor(() => expect(screen.getByTestId('freedom-menu-list').props.refreshControl.props.refreshing).toBe(false));
  });

  it('asks for a connection, and starts nothing, offline', async () => {
    const server = portal();
    await open(server, { client: primed(MINUTE).client, offline: true });
    await screen.findByText('Water 500 ml');

    await pull();

    expect(await screen.findByText('Needs a connection')).toBeTruthy();
    expect(screen.getByTestId('freedom-menu-list').props.refreshControl.props.refreshing).toBe(false);
    expect(server.requests('GET /freedom-menu')).toHaveLength(0);
  });
});

describe('what is saved', () => {
  it('is the whole module: the manifest does not switch persistence off', () => {
    expect(manifest.persist).toBe(true);
    expect(createRegistry([manifest]).noPersistModules()).toEqual([]);
  });

  it('is not written on a shared phone', async () => {
    const first = await open(portal());
    await screen.findByText('Water 500 ml');
    const persistence = createPersister({ getUserId: () => 9001, isSharedDevice: () => true, noPersistModules: [], storage: null });

    expect(persistence.canPersist()).toBe(false);
    expect(persistence.isPersistable([...FREEDOM_MENU_KEY])).toBe(true);
    first.unmount();
  });

  it('holds the mapped list in the envelope of plan section 5, the shape the disk copy keeps', async () => {
    const server = createFakeServer();
    server.get('/freedom-menu', () => ok(answer()));
    const app = await open(server);
    await screen.findByText('Water 500 ml');

    const held = app.client.getQueryData<{ data: { items: { id: string; price: string }[] }; meta: object }>([...FREEDOM_MENU_KEY]);
    expect(held?.data.items[3]).toMatchObject({ id: '4', price: '2.50' });
    expect(held?.meta).toEqual({});
  });
});
