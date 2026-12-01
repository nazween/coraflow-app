import React, { forwardRef } from 'react';
import { View } from 'react-native';

import { Pill, Row, Text, useTheme } from '@/ui';

import { MISSING, stayText } from '../format';
import { vipLabel, type RoomGroup } from '../schemas';

export interface GuestRowProps {
  room: RoomGroup;
  onPress: (room: RoomGroup) => void;
  testID?: string;
}

/**
 * One room of the guest list: the room number in a badge, the names, "nationality · stay dates", and the VIP level as a pill.
 * Every missing value shows as "—". The wrapper view is what a sheet gets as its opener.
 */
export const GuestRow = forwardRef<View, GuestRowProps>(function GuestRow({ room, onPress, testID }, ref) {
  const { color, radius, space } = useTheme();
  const names = room.names.length > 0 ? room.names.join(', ') : MISSING;
  const roomText = room.room ?? MISSING;
  const subtitle = `${room.nationality ?? MISSING} · ${stayText(room.arrival, room.departure)}`;
  const vip = vipLabel(room.vip);

  return (
    <View ref={ref} collapsable={false}>
      <Row
        testID={testID}
        leading={
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{
              minWidth: space.hit,
              minHeight: space.hit,
              paddingHorizontal: space.sm,
              borderRadius: radius.tile,
              backgroundColor: color.fill,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text role="subhead" tone="lagoon" tabular numberOfLines={1}>
              {roomText}
            </Text>
          </View>
        }
        title={names}
        subtitle={subtitle}
        trailing={vip ? <Pill label={vip} icon="sparkle" tone="coral" /> : undefined}
        separatorInset={space.lg + space.hit + space.md}
        accessibilityLabel={`Room ${roomText}, ${names}, ${subtitle}${vip ? `, ${vip}` : ''}`}
        onPress={() => onPress(room)}
      />
    </View>
  );
});
