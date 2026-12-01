import React from 'react';
import { router } from 'expo-router';

import { useCan } from '@/lib/modules';
import { Card, Group, Row } from '@/ui';

import { DEVICES_ROUTE } from '../navigation';

/**
 * "Devices waiting for approval": for an Admin (guest_id_devices.access) the way to the list of phones that asked for Guest ID.
 * It is on every state of the entry screen, because an Admin may have no approved phone of their own and still has to approve
 * the phones of others. The other module is reached by route.
 */
export interface DevicesRowProps {
  /**
   * Whether the row brings its own side margins (a Group). Default true, for a screen whose content runs edge to edge; false
   * inside a frame that already insets its content, so the card lines up with the cards above it.
   */
  inset?: boolean;
}

export function DevicesRow({ inset = true }: DevicesRowProps) {
  const allowed = useCan('guest_id_devices.access');
  if (!allowed) return null;
  return (
    <Group style={inset ? undefined : { marginHorizontal: 0 }}>
      <Card>
        <Row
          testID="guest-id-devices-row"
          icon="tablet"
          iconTone="sand"
          title="Devices waiting for approval"
          subtitle="Approve or reject phones that asked for Guest ID"
          onPress={() => router.push(DEVICES_ROUTE as never)}
        />
      </Card>
    </Group>
  );
}
