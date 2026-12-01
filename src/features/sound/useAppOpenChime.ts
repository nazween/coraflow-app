import { useCallback, useEffect, useRef, useState } from 'react';

import { toast } from '@/ui';

import { playAppOpenChime } from './chime';
import { readAppOpenChime, writeAppOpenChime } from './preferences';
import type { ChimeDeps } from './types';

export interface AppOpenChimeSetting {
  /** The choice. On until the saved one has been read, which is the default. */
  enabled: boolean;
  /** The saved choice has been read; until then the switch should not be pressed. */
  loaded: boolean;
  /** Saves a new choice. The switch moves at once and goes back, with a toast, when it could not be saved. */
  change: (next: boolean) => Promise<void>;
}

/**
 * The state behind "Play a chime when the app opens" in "Notifications & sounds". The value lives on this phone only (see
 * preferences.ts). Switching it on plays the chime once as a preview, which is silent when the phone is on silent, like the
 * chime itself.
 */
export function useAppOpenChime(overrides?: Partial<ChimeDeps>): AppOpenChimeSetting {
  const [enabled, setEnabled] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const mounted = useRef(true);
  const deps = useRef(overrides);

  useEffect(() => {
    mounted.current = true;
    let alive = true;
    void readAppOpenChime(deps.current).then((value) => {
      if (!alive) return;
      setEnabled(value);
      setLoaded(true);
    });
    return () => {
      alive = false;
      mounted.current = false;
    };
  }, []);

  const change = useCallback(async (next: boolean) => {
    setEnabled(next);
    try {
      await writeAppOpenChime(next, deps.current);
    } catch {
      if (!mounted.current) return;
      setEnabled(!next);
      toast({ message: "Couldn't save that. Try again.", tone: 'danger' });
      return;
    }
    // The preview. It never throws and nothing waits on it.
    if (next) void playAppOpenChime(deps.current);
  }, []);

  return { enabled, loaded, change };
}
