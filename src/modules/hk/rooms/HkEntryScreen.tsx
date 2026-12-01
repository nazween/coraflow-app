import React, { useEffect } from 'react';
import { router } from 'expo-router';

import { useCan } from '@/lib/modules';
import { ForbiddenState, NavBar, Screen, SkeletonRow } from '@/ui';

import type { Slot } from '../schemas';
import { ADMIN_ROUTE, MINIBAR_ROUTE, MyRoomsScreen, goBack } from './MyRoomsScreen';

export interface HkEntryScreenProps {
  /** The raw `?remind=` of the route: only `morning` and `evening` mean anything. */
  remind?: string;
}

/** Which screen the capabilities lead to. The first match wins, so an admin who also holds the Minibar role still gets the admin board. */
export function entryTarget(caps: { admin: boolean; minibarAttendant: boolean; rooms: boolean }): 'admin' | 'minibar' | 'rooms' | 'none' {
  if (caps.admin) return 'admin';
  if (caps.minibarAttendant) return 'minibar';
  return caps.rooms ? 'rooms' : 'none';
}

/**
 * `/m/hk`: the one entry of the module, a router by capability.
 *
 *   hk.admin               goes on to /m/hk/admin (the Admin Home's housekeeping card opens /m/hk and lands there)
 *   hk.minibar_attendant   goes on to /m/hk/minibar
 *   hk.attendant           My rooms (any other person who may work rooms)
 *   none of them           "You don't have access"
 *
 * The server enforces the same rules on every call; this only decides which screen to show.
 */
export function HkEntryScreen({ remind }: HkEntryScreenProps) {
  const admin = useCan('hk.admin');
  const minibarAttendant = useCan('hk.minibar_attendant');
  const attendant = useCan('hk.attendant');
  const roomService = useCan('hk.room_service');
  const target = entryTarget({ admin, minibarAttendant, rooms: attendant || roomService });

  useEffect(() => {
    if (target === 'admin') router.replace(ADMIN_ROUTE as never);
    else if (target === 'minibar') router.replace(MINIBAR_ROUTE as never);
  }, [target]);

  const navBar = <NavBar title="Housekeeping" leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />;

  if (target === 'rooms') return <MyRoomsScreen remind={remind === 'morning' || remind === 'evening' ? (remind as Slot) : null} />;

  if (target === 'none') {
    return (
      <Screen testID="hk-no-access-screen" navBar={navBar}>
        <ForbiddenState testID="hk-no-access" action={{ label: 'Go back', onPress: goBack }} />
      </Screen>
    );
  }

  // The admin board and the Minibar are the next screens; this one is on its way there.
  return (
    <Screen testID="hk-redirect" navBar={navBar}>
      <SkeletonRow count={2} card accessibilityLabel="Opening housekeeping" />
    </Screen>
  );
}
