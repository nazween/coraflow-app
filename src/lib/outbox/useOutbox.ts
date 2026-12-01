import { useEffect, useState, useSyncExternalStore } from 'react';

import { getOutbox, subscribeOutbox } from './instance';
import type { Outbox, OutboxEntry } from './types';

export interface OutboxView {
  /** Entries of the signed-in person still to send (waiting, retrying or in flight). */
  pending: number;
  /** Those entries plus the ones that were refused (`dead`), oldest first. */
  entries: OutboxEntry[];
  /** False until the first read of the database finished. */
  loaded: boolean;
}

const EMPTY: OutboxView = { pending: 0, entries: [], loaded: false };

/** A view together with the outbox and module it was read for, so a stale one is never shown for another. */
interface Snapshot {
  outbox: Outbox;
  module: string | undefined;
  view: OutboxView;
}

function sameEntries(a: OutboxEntry[], b: OutboxEntry[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((entry, index) => {
    const other = b[index];
    return (
      entry.id === other.id &&
      entry.state === other.state &&
      entry.attempts === other.attempts &&
      entry.nextAt === other.nextAt
    );
  });
}

/**
 * The pending count and the entries of one module (or of every module when `module` is left out), kept up to
 * date while the component is mounted. It reads the outbox the shell registered with `setOutbox`, or the one
 * passed as the second argument. The list refreshes on every change the outbox reports; a change of the
 * signed-in person is reported when the auth code calls `resume(userId)` or `clear(userId)`.
 */
export function useOutbox(module?: string, source?: Outbox | null): OutboxView {
  const registered = useSyncExternalStore(subscribeOutbox, getOutbox, getOutbox);
  const outbox = source ?? registered;
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);

  useEffect(() => {
    if (!outbox) return undefined;
    let active = true;
    let latest = 0;
    const refresh = () => {
      const mine = ++latest;
      outbox.list({ module }).then(
        (entries) => {
          if (!active || mine !== latest) return;
          setSnapshot((previous) =>
            previous &&
            previous.outbox === outbox &&
            previous.module === module &&
            sameEntries(previous.view.entries, entries)
              ? previous
              : {
                  outbox,
                  module,
                  view: {
                    entries,
                    pending: entries.filter((entry) => entry.state === 'pending' || entry.state === 'sending').length,
                    loaded: true,
                  },
                },
          );
        },
        () => undefined,
      );
    };
    refresh();
    const stop = outbox.subscribe(refresh);
    return () => {
      active = false;
      stop();
    };
  }, [outbox, module]);

  return snapshot && snapshot.outbox === outbox && snapshot.module === module ? snapshot.view : EMPTY;
}
