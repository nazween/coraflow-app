import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { msUntilNextSkyChange, skyFor, type SkyName } from './sky';

/** Timers fire a moment late at worst; this slack makes sure the clock is past the boundary when they do. */
const SLACK_MS = 50;

/**
 * The sky that matches the phone's clock right now (Maldives time), updated by itself when the day moves on:
 * a timer to the next boundary, and a fresh look whenever the app returns to the foreground (timers do not run
 * while the app sleeps). There is no way to set it by hand.
 */
export function useSkyName(): SkyName {
  const [name, setName] = useState<SkyName>(() => skyFor(new Date()));

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    const sync = () => {
      if (timer !== undefined) clearTimeout(timer);
      const now = new Date();
      setName(skyFor(now));
      timer = setTimeout(sync, msUntilNextSkyChange(now) + SLACK_MS);
    };

    sync();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') sync();
    });

    return () => {
      if (timer !== undefined) clearTimeout(timer);
      subscription.remove();
    };
  }, []);

  return name;
}
