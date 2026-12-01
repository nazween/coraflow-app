import React, { useCallback, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { endShift, useIsSharedDevice } from '@/lib/auth';
import { useOutbox } from '@/lib/outbox';
import { confirm } from '@/ui/overlays/confirm';
import { toast } from '@/ui/overlays/toast';
import { TAB_BAR_HEIGHT, TAB_BAR_SIDE, tabBarBottom } from '@/ui/overlays/metrics';
import { Button } from '@/ui/primitives/Button';

/** The sentence under "End your shift?": what it does, and what is lost if changes were still waiting to be sent. */
export function endShiftMessage(pending: number): string {
  const base = 'This signs you out and clears everything on this phone, so the next person starts fresh.';
  if (pending <= 0) return base;
  const changes = pending === 1 ? '1 change has' : `${pending} changes have`;
  return `${base} ${changes} not been sent yet and will be lost.`;
}

/** Said when the shift could not be ended (the token could not be removed): the person is still signed in. */
export const END_SHIFT_FAILED_MESSAGE = "We couldn't sign you out. Try again.";

/**
 * Ends a shift on a shared phone (the gate phone, review focus 4): it confirms, then runs `endShift()`, which deletes the
 * token and its push row and wipes the cache, the outbox, the downloads and the secure store, also when the phone is
 * offline (the ended session then waits in the parked logouts and is logged out with its own token when the connection
 * returns). The session changes when it is done and the shell shows the sign-in screen. When the end fails (the token
 * could not be removed, so the person is still signed in) a toast says so and the button can be pressed again.
 *
 * It renders nothing on a personal phone. Home and Me are filled by modules, so the shell's tab routes put an
 * `EndShiftDock` over them; a module that wants the button inside its own layout can render this one as well.
 */
export function EndShiftButton({ testID = 'end-shift' }: { testID?: string }) {
  const shared = useIsSharedDevice();
  const { pending } = useOutbox();
  const [working, setWorking] = useState(false);
  const busy = useRef(false);

  const run = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setWorking(true);
    try {
      const sure = await confirm({
        title: 'End your shift?',
        message: endShiftMessage(pending),
        confirmLabel: 'End shift',
        destructive: true,
      });
      if (sure) await endShift();
    } catch {
      // The wipe could not remove the token, so the session is still open. Say so: on a shared gate phone the guard
      // must never walk away believing the shift has ended. The button stays usable for another try.
      toast({ message: END_SHIFT_FAILED_MESSAGE, tone: 'danger' });
    } finally {
      busy.current = false;
      setWorking(false);
    }
  }, [pending]);

  if (!shared) return null;
  return (
    <Button
      testID={testID}
      label="End shift"
      icon="logout"
      variant="secondary"
      size="sm"
      loading={working}
      onPress={() => void run()}
      accessibilityHint="Signs you out and clears this phone for the next person"
    />
  );
}

/**
 * The End shift button floating above the tab bar, for the Home and Me tabs of a shared phone. It takes no room in the
 * screen under it and only appears when the phone is shared.
 */
export function EndShiftDock() {
  const shared = useIsSharedDevice();
  const insets = useSafeAreaInsets();
  if (!shared) return null;
  return (
    <View
      pointerEvents="box-none"
      testID="end-shift-dock"
      style={[styles.dock, { left: TAB_BAR_SIDE, right: TAB_BAR_SIDE, bottom: tabBarBottom(insets.bottom) + TAB_BAR_HEIGHT + 10 }]}
    >
      <EndShiftButton />
    </View>
  );
}

const styles = StyleSheet.create({
  dock: { position: 'absolute', alignItems: 'center', zIndex: 20 },
});
