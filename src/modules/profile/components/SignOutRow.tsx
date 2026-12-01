import React, { useCallback, useRef } from 'react';

import { getPendingOutboxCount, signOut, useIsSharedDevice } from '@/lib/auth';
import { Card, Row, confirm, toast } from '@/ui';

/** Said when the sign-out could not finish (the token could not be removed): the person is still signed in. */
export const SIGN_OUT_FAILED_MESSAGE = "We couldn't sign you out. Try again.";

/** The sentence under "Sign out?": what it does, and what is lost when changes were still waiting to be sent. */
export function signOutMessage(pending: number): string {
  if (pending <= 0) return 'Sign out of CoraFlow on this phone? You will need to sign in again.';
  const changes = pending === 1 ? '1 change has' : `${pending} changes have`;
  return `${changes} not been sent yet. If you sign out now, ${pending === 1 ? 'it' : 'they'} will be lost.`;
}

/**
 * "Sign out" (AUTH-11). It asks first. With changes still in the outbox the sheet says how many and offers "Sign out anyway" or
 * "Stay"; the answer "Sign out anyway" ends the session with `force`. The shell moves to the sign-in screen by itself when the
 * session ends. When the token could not be removed the person is still signed in, and a toast says so.
 *
 * On a shared phone there is no such row: the shell's End shift button takes its place (it floats over the bottom of this tab).
 */
export function SignOutRow() {
  const shared = useIsSharedDevice();
  const busy = useRef(false);

  const run = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const pending = await getPendingOutboxCount();
      const sure = await confirm(
        pending > 0
          ? { title: 'Sign out with unsent changes?', message: signOutMessage(pending), confirmLabel: 'Sign out anyway', cancelLabel: 'Stay', destructive: true }
          : { title: 'Sign out?', message: signOutMessage(0), confirmLabel: 'Sign out', destructive: true },
      );
      if (!sure) return;

      const result = await signOut({ force: pending > 0 });
      if (result === 'needs_confirmation') {
        // A change was queued while the sheet was open: ask again with the new count.
        const now = await getPendingOutboxCount();
        const again = await confirm({
          title: 'Sign out with unsent changes?',
          message: signOutMessage(now),
          confirmLabel: 'Sign out anyway',
          cancelLabel: 'Stay',
          destructive: true,
        });
        if (!again) return;
        await signOut({ force: true });
      }
    } catch {
      toast({ message: SIGN_OUT_FAILED_MESSAGE, tone: 'danger' });
    } finally {
      busy.current = false;
    }
  }, []);

  if (shared) return null;
  return (
    <Card testID="sign-out-card">
      <Row testID="sign-out-row" icon="logout" title="Sign out" destructive chevron={false} onPress={() => void run()} accessibilityRole="button" />
    </Card>
  );
}
