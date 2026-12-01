import React, { createContext, useContext, useEffect, useState } from 'react';

import { authHeaders } from '@/lib/api';

/** The headers a flag request carries, or null until they are known. */
export type FlagHeaders = Record<string, string> | null;

const FlagHeadersContext = createContext<FlagHeaders>(null);

/**
 * Resolves `authHeaders()` once and hands the result to every `TeamBadge` below it.
 *
 * A flag is a v1 URL, so it needs the bearer; expo-image takes it as `source={{uri, headers}}`. The headers are read once per
 * screen here, not once per row, and a badge shows the team code until they are known. If reading them fails the badges get
 * an empty set: the flags then fail to load and the code stays, which is the designed fallback.
 *
 * A sheet is drawn by the SheetHost at the root of the app, so this context does not reach into one: pass `headers` to the
 * `TeamBadge` there, from `useFlagHeaders()` read outside the sheet.
 */
export function FlagHeadersProvider({ children }: { children: React.ReactNode }) {
  const [headers, setHeaders] = useState<FlagHeaders>(null);

  useEffect(() => {
    let alive = true;
    authHeaders().then(
      (resolved) => {
        if (alive) setHeaders(resolved);
      },
      () => {
        if (alive) setHeaders({});
      },
    );
    return () => {
      alive = false;
    };
  }, []);

  return <FlagHeadersContext.Provider value={headers}>{children}</FlagHeadersContext.Provider>;
}

/** The flag headers of the nearest `FlagHeadersProvider`, or null while they load (and outside one). */
export function useFlagHeaders(): FlagHeaders {
  return useContext(FlagHeadersContext);
}
