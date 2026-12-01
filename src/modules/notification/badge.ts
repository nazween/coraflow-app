/**
 * The number on the app icon: the person's unread notifications (wave A plan 3.3). The portal puts the same number in every
 * push, so the icon stays right between pushes only if the app sets it when the unread number changes.
 *
 * `syncIconBadge` is called with each unread number (by `useInboxCounts`, whichever screen or shell hook is mounted), together
 * with the time of the counts answer it came from. The app is not the only writer of the icon: every push carries the server's
 * number and the system puts it on the icon without the app knowing. So every new answer from the server is written, even with
 * the number the app wrote last; only the same answer seen again (two mounted hooks, a re-render) is skipped, and so is a
 * number the app already wrote for that answer. Sign-out clears the icon: the push library does it when it
 * unregisters, and the wipe hook below does it again for a session that ended without a clean sign-out (a 401, End shift), and
 * forgets the number so the next person's first count is always written.
 */
import { clearBadge, setBadge } from '@/lib/push';
import { registerWipeHook } from '@/lib/storage';

/** The last number written (or being written) to the icon; null when nothing is known. */
let shown: number | null = null;
/** The counts answer (its `dataUpdatedAt`) that number came from; null when unknown. */
let shownFor: number | null = null;

/**
 * Writes `unread` to the app icon. `answeredAt` is the time of the counts answer the number comes from (the query's
 * `dataUpdatedAt`; an optimistic change keeps it and changes the number). Without it the number is written whenever it
 * differs from the last one written.
 */
export function syncIconBadge(unread: number, answeredAt?: number): void {
  const count = Number.isFinite(unread) && unread > 0 ? Math.floor(unread) : 0;
  const answer = typeof answeredAt === 'number' && Number.isFinite(answeredAt) ? answeredAt : null;
  if (count === shown && (answer === null || answer === shownFor)) return;
  shown = count;
  shownFor = answer;
  // A refusal (no permission yet, a launcher without badges) is retried with the next change: forget what was "shown".
  void setBadge(count).then((accepted) => {
    if (!accepted && shown === count) {
      shown = null;
      shownFor = null;
    }
  });
}

/** What the icon is believed to show. For the tests. */
export function shownIconBadge(): number | null {
  return shown;
}

export function resetIconBadgeMemo(): void {
  shown = null;
  shownFor = null;
}

// The module list is loaded when the app starts, so this exists before anybody signs in.
registerWipeHook('notification.badge', async () => {
  shown = null;
  shownFor = null;
  await clearBadge();
});
