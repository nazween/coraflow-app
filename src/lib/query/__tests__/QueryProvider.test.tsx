import { QueryClient, useIsRestoring, useQueryClient } from '@tanstack/react-query';
import { persistQueryClientSave, type PersistedClient, type Persister } from '@tanstack/react-query-persist-client';
import { act, render, waitFor } from '@testing-library/react-native';
import { useEffect, useRef, type ReactNode } from 'react';
import { Text } from 'react-native';

import { useApiQuery } from '../hooks';
import { keys } from '../keys';
import { clearAll, createPersister, PERSIST_KEY, type QueryPersistence } from '../persist';
import { QueryProvider } from '../QueryProvider';

const feedKeys = keys('feed');

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: jest.fn(async (key: string) => map.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      map.set(key, value);
    }),
    removeItem: jest.fn(async (key: string) => {
      map.delete(key);
    }),
  };
}

function setup() {
  const storage = memoryStorage();
  const state: { user: string | number | null; shared: boolean } = { user: 42, shared: false };
  const persistence = createPersister({
    getUserId: () => state.user,
    isSharedDevice: () => state.shared,
    noPersistModules: ['attendance'],
    appVersion: '3.0.0',
    storage,
    throttleTime: 0,
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const tree = (children: ReactNode) => (
    <QueryProvider client={client} persistence={persistence}>
      {children}
    </QueryProvider>
  );
  return { storage, state, persistence, client, tree };
}

/** Shows what the provider tells its children, and counts how often the child component was mounted. */
function Probe({ onMount }: { onMount?: () => void }) {
  const restoring = useIsRestoring();
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      onMount?.();
    }
  }, [onMount]);
  return <Text testID="state">{restoring ? 'restoring' : 'ready'}</Text>;
}

/** Makes the next read of the saved cache wait until the test opens the gate: the restore is then still running. */
function gateNextRead(storage: ReturnType<typeof memoryStorage>) {
  let open: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  storage.getItem.mockImplementationOnce(async (key: string) => {
    await gate;
    return storage.map.get(key) ?? null;
  });
  return { open };
}

const blobOf = (storage: ReturnType<typeof memoryStorage>) =>
  JSON.parse(storage.map.get(PERSIST_KEY) as string) as {
    buster: string;
    clientState: { queries: { queryKey: unknown[] }[] };
  };

async function saveBlobFor(user: string | number, data: unknown) {
  // A separate client and persister write the blob that the app finds when it starts.
  const first = setup();
  first.state.user = user;
  first.client.setQueryData(['feed', 'list'], data);
  await persistQueryClientSave({ queryClient: first.client, ...first.persistence.persistOptions });
  first.client.clear();
  return first.storage;
}

describe('QueryProvider', () => {
  it('holds the children back until the saved cache has been restored, then lets them go', async () => {
    const { storage, tree, client } = setup();
    // Seed the disk as an earlier run of the app would have left it.
    const seeded = await saveBlobFor(42, ['cached']);
    seeded.map.forEach((value, key) => storage.map.set(key, value));
    const read = gateNextRead(storage);

    const screen = await render(tree(<Probe />));
    expect(screen.getByTestId('state').props.children).toBe('restoring');
    expect(client.getQueryData(['feed', 'list'])).toBeUndefined();

    await act(async () => {
      read.open();
    });
    await waitFor(() => expect(screen.getByTestId('state').props.children).toBe('ready'));
    expect(client.getQueryData(['feed', 'list'])).toEqual(['cached']);
    await screen.unmount();
    client.clear();
  });

  it('does not run a query before the restore is done, and shows the restored data when it starts', async () => {
    const { storage, tree, client } = setup();
    const seeded = await saveBlobFor(42, { data: ['cached'], meta: {} });
    seeded.map.forEach((value, key) => storage.map.set(key, value));
    const read = gateNextRead(storage);
    const fetcher = jest.fn(async () => ({ data: ['fresh'], meta: {} }));
    const seen: unknown[] = [];

    function Feed() {
      const query = useApiQuery(feedKeys.list(), fetcher);
      seen.push(query.data);
      return <Text testID="feed">{query.isSuccess ? 'done' : 'waiting'}</Text>;
    }

    const screen = await render(tree(<Feed />));
    expect(fetcher).not.toHaveBeenCalled();

    await act(async () => {
      read.open();
    });
    await waitFor(() => expect(screen.getByTestId('feed').props.children).toBe('done'));
    // The restored page was there from the first render after the restore, before the new answer arrived.
    expect(seen).toContainEqual({ data: ['cached'], meta: {} });
    await screen.unmount();
    client.clear();
  });

  it('saves the cache when it changes, with the buster of the signed-in user', async () => {
    const { storage, tree, client } = setup();
    await render(tree(<Probe />));
    await waitFor(() => expect(storage.getItem).toHaveBeenCalled());

    await act(async () => {
      await client.fetchQuery({ queryKey: ['feed', 'list'], queryFn: async () => ['live'] });
      await client.fetchQuery({ queryKey: ['attendance', 'list'], queryFn: async () => ['hidden'] });
    });

    await waitFor(() => expect(storage.map.has(PERSIST_KEY)).toBe(true));
    await waitFor(() => expect(blobOf(storage).clientState.queries.map((query) => query.queryKey)).toEqual([['feed', 'list']]));
    expect(blobOf(storage).buster).toBe('3.0.0:42');
    client.clear();
  });

  it('writes nothing in shared-device mode and removes a blob left by an earlier session', async () => {
    const { storage, state, tree, client } = setup();
    const seeded = await saveBlobFor(42, ['cached']);
    seeded.map.forEach((value, key) => storage.map.set(key, value));
    state.shared = true;

    const screen = await render(tree(<Probe />));
    await waitFor(() => expect(screen.getByTestId('state').props.children).toBe('ready'));
    expect(client.getQueryData(['feed', 'list'])).toBeUndefined();
    expect(storage.map.has(PERSIST_KEY)).toBe(false);

    await act(async () => {
      await client.fetchQuery({ queryKey: ['feed', 'list'], queryFn: async () => ['live'] });
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(storage.map.has(PERSIST_KEY)).toBe(false);
    await screen.unmount();
    client.clear();
  });

  it('deletes the saved blob and stops saving when the phone is switched to shared-device mode', async () => {
    const { storage, state, tree, client } = setup();
    const screen = await render(tree(<Probe />));
    await waitFor(() => expect(screen.getByTestId('state').props.children).toBe('ready'));
    await act(async () => {
      await client.fetchQuery({ queryKey: ['feed', 'list'], queryFn: async () => ['live'] });
    });
    await waitFor(() => expect(storage.map.has(PERSIST_KEY)).toBe(true));

    state.shared = true;
    await screen.rerender(tree(<Probe />));
    await waitFor(() => expect(storage.map.has(PERSIST_KEY)).toBe(false));

    storage.setItem.mockClear();
    await act(async () => {
      await client.fetchQuery({ queryKey: ['feed', 'more'], queryFn: async () => ['later'] });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(storage.map.has(PERSIST_KEY)).toBe(false);
    await screen.unmount();
    client.clear();
  });

  it('restores again when another user signs in, without mounting the children again', async () => {
    const { storage, state, tree, client } = setup();
    const seeded = await saveBlobFor(7, ['for seven']);
    seeded.map.forEach((value, key) => storage.map.set(key, value));
    state.user = null; // nobody is signed in when the app starts

    const onMount = jest.fn();
    const screen = await render(tree(<Probe onMount={onMount} />));
    await waitFor(() => expect(screen.getByTestId('state').props.children).toBe('ready'));
    expect(client.getQueryData(['feed', 'list'])).toBeUndefined();
    // The blob stays for the user who signs in next.
    expect(storage.map.has(PERSIST_KEY)).toBe(true);

    state.user = 7;
    const read = gateNextRead(storage);
    await screen.rerender(tree(<Probe onMount={onMount} />));
    expect(screen.getByTestId('state').props.children).toBe('restoring');
    await act(async () => {
      read.open();
    });
    await waitFor(() => expect(screen.getByTestId('state').props.children).toBe('ready'));

    expect(client.getQueryData(['feed', 'list'])).toEqual(['for seven']);
    expect(onMount).toHaveBeenCalledTimes(1);
    await screen.unmount();
    client.clear();
  });

  it("never shows one user's saved cache to the next, and deletes it", async () => {
    const { storage, state, tree, client } = setup();
    const seeded = await saveBlobFor(7, ['for seven']);
    seeded.map.forEach((value, key) => storage.map.set(key, value));
    state.user = 8;

    const screen = await render(tree(<Probe />));
    await waitFor(() => expect(screen.getByTestId('state').props.children).toBe('ready'));

    expect(client.getQueryData(['feed', 'list'])).toBeUndefined();
    expect(storage.map.has(PERSIST_KEY)).toBe(false);
    await screen.unmount();
    client.clear();
  });

  it('does not hydrate a restore that a newer buster replaced while it was reading', async () => {
    const real = setup();
    let open: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const stale = {
      timestamp: Date.now(),
      buster: '3.0.0:42',
      clientState: {
        mutations: [],
        queries: [
          {
            queryKey: ['feed', 'list'],
            queryHash: '["feed","list"]',
            state: { data: ['stale'], dataUpdatedAt: Date.now(), status: 'success' },
          },
        ],
      },
    } as unknown as PersistedClient;
    let reads = 0;
    // A persister without its own guards: the first read is slow and returns the old blob whatever happened.
    const persister: Persister = {
      persistClient: async () => {},
      removeClient: async () => {},
      restoreClient: async () => {
        reads += 1;
        if (reads === 1) {
          await gate;
          return stale;
        }
        return undefined;
      },
    };
    const loose: QueryPersistence = {
      persister,
      dehydrateOptions: real.persistence.dehydrateOptions,
      maxAge: real.persistence.maxAge,
      get buster() {
        return real.persistence.buster;
      },
      get persistOptions() {
        return { ...real.persistence.persistOptions, persister };
      },
      canPersist: () => real.persistence.canPersist(),
      isPersistable: real.persistence.isPersistable,
    };
    const client = real.client;
    const tree = () => (
      <QueryProvider client={client} persistence={loose}>
        <Probe />
      </QueryProvider>
    );

    const screen = await render(tree());
    real.state.user = 'TEST0002';
    await screen.rerender(tree());
    await waitFor(() => expect(screen.getByTestId('state').props.children).toBe('ready'));
    await act(async () => {
      open();
    });

    expect(reads).toBe(2);
    expect(client.getQueryData(['feed', 'list'])).toBeUndefined();
    await screen.unmount();
    client.clear();
  });

  it('starts with an empty cache when the saved blob cannot be read', async () => {
    const { storage, tree, client } = setup();
    storage.map.set(PERSIST_KEY, '{ not json');
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});

    const screen = await render(tree(<Probe />));
    await waitFor(() => expect(screen.getByTestId('state').props.children).toBe('ready'));

    expect(client.getQueryCache().getAll()).toEqual([]);
    warn.mockRestore();
    error.mockRestore();
    await screen.unmount();
    client.clear();
  });

  it('gives children the client and lets clearAll(client) remove the blob without being told the persister', async () => {
    const { storage, tree, client } = setup();
    const onClient = jest.fn();
    function Grab() {
      const seen = useQueryClient();
      useEffect(() => {
        onClient(seen);
      }, [seen]);
      return null;
    }
    await render(tree(<Grab />));
    expect(onClient).toHaveBeenCalledWith(client);

    await act(async () => {
      await client.fetchQuery({ queryKey: ['feed', 'list'], queryFn: async () => ['live'] });
    });
    await waitFor(() => expect(storage.map.has(PERSIST_KEY)).toBe(true));

    await act(async () => {
      await clearAll(client);
    });

    expect(client.getQueryCache().getAll()).toEqual([]);
    expect(storage.map.has(PERSIST_KEY)).toBe(false);
  });

  it('stops saving when it unmounts', async () => {
    const { storage, tree, client } = setup();
    const screen = await render(tree(<Probe />));
    await waitFor(() => expect(screen.getByTestId('state').props.children).toBe('ready'));

    await screen.unmount();
    storage.setItem.mockClear();
    await act(async () => {
      await client.fetchQuery({ queryKey: ['feed', 'list'], queryFn: async () => ['late'] });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(storage.setItem).not.toHaveBeenCalled();
    client.clear();
  });
});
