import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/** How often the times of the rows ("5 min ago") are worked out again while the screen is open. */
export const NOW_TICK_MS = 60_000;

/**
 * The current time in milliseconds, read when the screen mounts, every minute after that, and when the app returns to the
 * foreground. A row therefore never shows "Just now" for an hour, a day heading follows midnight, and a phone that was in a
 * pocket all night does not draw yesterday's notifications as today's. It is one interval for the list, not a timer in every row.
 */
export function useNow(everyMs: number = NOW_TICK_MS): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setNow(Date.now());
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [everyMs]);
  return now;
}
