import {
  IsRestoringProvider,
  QueryClientProvider,
  type QueryClient,
} from '@tanstack/react-query';
import {
  persistQueryClientRestore,
  persistQueryClientSubscribe,
  type Persister,
} from '@tanstack/react-query-persist-client';
import { useEffect, useState, type ReactNode } from 'react';

import { attachPersister, type QueryPersistence } from './persist';

export interface QueryProviderProps {
  client: QueryClient;
  persistence: QueryPersistence;
  children: ReactNode;
}

/**
 * Provides the QueryClient and keeps it in step with the saved cache: it restores the blob first (queries wait
 * while that runs, as with TanStack's PersistQueryClientProvider) and saves again whenever the cache changes.
 *
 * It is built from the same two functions as PersistQueryClientProvider, `persistQueryClientRestore` and
 * `persistQueryClientSubscribe`, instead of using that component, for one reason: the component restores once,
 * with the buster of its first render, and a changed `key` would remount the whole app below it. Here the buster
 * (`<appVersion>:<userId>`) is read on every render, and a different one runs restore and save again without
 * touching the children. Mount this above the app, and re-render it when the signed-in user or the shared-device
 * mode changes (it sits under whatever component reads the auth state). Switching to shared-device mode while
 * someone is signed in deletes the saved blob at once (with nobody signed in it goes on the next save or
 * sign-in; it is never restored in shared mode). Signing out is `clearAll(client)`, which the auth core calls.
 */
export function QueryProvider({ client, persistence, children }: QueryProviderProps) {
  // Lets clearAll(client) find the blob. Setting the same pair twice changes nothing.
  attachPersister(client, persistence.persister);

  const buster = persistence.buster;
  // Read at render time, so that switching the phone into shared-device mode (or signing out) runs the effect again.
  // The restore step then deletes a blob that must no longer be on the disk.
  const persistable = persistence.canPersist();
  const [restoredFor, setRestoredFor] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let stopSaving: (() => void) | undefined;
    const base = persistence.persistOptions;
    // A restore that a newer run of this effect (another buster, another persistence) has replaced must not hydrate
    // what it read: the buster it is checked against was taken before the read. The persister itself also drops a
    // read that a removal, a user change or shared-device mode overtook; this covers everything else.
    const persister: Persister = {
      persistClient: (persisted) => base.persister.persistClient(persisted),
      removeClient: () => base.persister.removeClient(),
      restoreClient: async () => {
        const restored = await base.persister.restoreClient();
        return cancelled ? undefined : restored;
      },
    };
    const options = { ...base, persister, buster, queryClient: client };

    persistQueryClientRestore(options)
      // A blob that cannot be read has been deleted already; the app just starts with an empty cache.
      .catch(() => {})
      .then(() => {
        if (cancelled) return;
        stopSaving = persistQueryClientSubscribe(options);
        setRestoredFor(buster);
      });

    return () => {
      cancelled = true;
      stopSaving?.();
    };
    // `persistable` is not read inside: it only makes the effect start over when the rule changes.
  }, [client, persistence, buster, persistable]);

  return (
    <QueryClientProvider client={client}>
      <IsRestoringProvider value={restoredFor !== buster}>{children}</IsRestoringProvider>
    </QueryClientProvider>
  );
}
