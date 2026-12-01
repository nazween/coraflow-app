import React, { createContext, useContext, type ReactNode } from 'react';

import { usePendingChanges } from './hooks';
import type { PendingChange } from './types';

const NONE: ReadonlyMap<number, PendingChange> = new Map();
const PendingContext = createContext<ReadonlyMap<number, PendingChange>>(NONE);

/**
 * Reads the outbox once for a whole list and hands the joins and leaves that are still on their way to the cards through
 * context. A row of a recycling list is only drawn again when its own item changes, so a "Waiting to send" pill could not follow
 * the outbox as a prop; a context reader is drawn again whenever the value changes.
 */
export function PendingProvider({ children }: { children: ReactNode }) {
  const pending = usePendingChanges();
  return <PendingContext.Provider value={pending}>{children}</PendingContext.Provider>;
}

/** The join or leave of this trip that is still on its way to the server, if any. */
export function usePendingFor(id: number): PendingChange | undefined {
  return useContext(PendingContext).get(id);
}
