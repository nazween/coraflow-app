import { useEffect, useState } from 'react';

/**
 * The clock for sentences that depend on the time ("Changed 3 days ago", "Since 07:12", "Just now"). It is read once when the
 * screen mounts and then again every `everyMs`, so the words stay right while the screen is open without reading the clock while
 * rendering.
 */
export function useNow(everyMs: number = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}
