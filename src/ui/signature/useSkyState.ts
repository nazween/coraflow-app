import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { skyFor, type SkyName } from '@/ui/theme';

const MINUTE_MS = 60_000;
/** The tick lands a moment after the minute starts, so the clock is surely past a boundary when it fires. */
const SLACK_MS = 25;

/**
 * The phone's clock, looked at again at the start of every minute and whenever the app returns to the foreground.
 * The Home sky takes its state from it (skyFor(now)), so a change of the phone's clock is noticed within a minute and
 * a phone that slept is right as soon as it wakes. The date of the greeting follows it too, so it turns over at
 * midnight in an app that was left open.
 *
 * Pass `false` to switch the clock off: a caller that shows a fixed sky still has to call the hook, and then does
 * not wake up every minute for nothing.
 */
export function useSkyClock(enabled = true): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (!enabled) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    // A look inside the same minute changes nothing, so the first one after mounting does not render twice.
    const look = () =>
      setNow((previous) => {
        const next = new Date();
        return Math.floor(previous.getTime() / MINUTE_MS) === Math.floor(next.getTime() / MINUTE_MS) ? previous : next;
      });
    const schedule = () => {
      timer = setTimeout(() => {
        look();
        schedule();
      }, MINUTE_MS - (Date.now() % MINUTE_MS) + SLACK_MS);
    };

    // The render and this effect can be a moment apart; start from the clock as it is now.
    look();
    schedule();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') look();
    });

    return () => {
      if (timer !== undefined) clearTimeout(timer);
      subscription.remove();
    };
  }, [enabled]);

  return now;
}

/** Which sky matches the phone's clock right now, in Maldives time: skyFor(useSkyClock()). */
export function useSkyState(enabled = true): SkyName {
  return skyFor(useSkyClock(enabled));
}
