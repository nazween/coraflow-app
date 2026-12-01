import React from 'react';
import { View } from 'react-native';

import { useCan } from '@/lib/modules';
import { GlassButton, useTheme } from '@/ui';

import { useGo } from '../../navigation';
import { MANAGE_ROUTE, SECURITY_ROUTE } from '../navigation';

/** What the person needs for the manager's list, and for the gate's list. */
export const MANAGE_LIST_CAP = 'trip.manage_list';
export const SECURITY_CAP = 'trip.security';

/**
 * The buttons in the header of the upcoming trips screen: "Manage" for a person who may manage trips (`trip.manage_list`, any
 * head of department and an Admin) and "Trip desk" for the gate (`trip.security`, Security and an Admin). Each is behind its own
 * capability; a person who has neither gets nothing at all. The server enforces both again, so this only hides the buttons.
 */
export function HubHeaderButtons() {
  const { space } = useTheme();
  const canManage = useCan(MANAGE_LIST_CAP);
  const canDesk = useCan(SECURITY_CAP);
  const go = useGo();

  if (!canManage && !canDesk) return null;
  return (
    <View testID="trip-hub-actions" style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
      {canManage ? (
        <GlassButton testID="trip-hub-manage" label="Manage" accessibilityLabel="Manage trips" onPress={() => go(MANAGE_ROUTE)} />
      ) : null}
      {canDesk ? (
        <GlassButton testID="trip-hub-desk" label="Trip desk" accessibilityLabel="Open the trip desk" onPress={() => go(SECURITY_ROUTE)} />
      ) : null}
    </View>
  );
}
