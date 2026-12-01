import React, { useRef } from 'react';
import { View } from 'react-native';

import { Icon, PressableScale, Pill, Text, useTheme, type SheetProps } from '@/ui';

import { bedsText, captainOf, isFull, roomSummary } from '../format';
import type { Room } from '../schemas';

/** The diameter of one bed dot, and the room between two. */
const DOT = 12;

export interface BedDotsProps {
  filled: number;
  capacity: number;
  testID?: string;
}

/** One dot per bed: a filled dot for a bed that is taken, a ring for a bed that is free. The words next to it carry the same count. */
export function BedDots({ filled, capacity, testID }: BedDotsProps) {
  const { color } = useTheme();
  const dots = Array.from({ length: Math.max(0, capacity) }, (_, index) => index < filled);
  return (
    <View testID={testID} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {dots.map((taken, index) => (
        <View
          key={index}
          testID={taken ? 'bed-dot-filled' : 'bed-dot-free'}
          style={{
            width: DOT,
            height: DOT,
            borderRadius: DOT / 2,
            borderWidth: 1.5,
            borderColor: taken ? color.lagoon : color.lineStrong,
            backgroundColor: taken ? color.lagoon : 'transparent',
          }}
        />
      ))}
    </View>
  );
}

export interface RoomCardProps {
  room: Room;
  /** The card was pressed. `opener` is the card, so that screen reader focus returns to it when the room sheet closes. */
  onPress: (room: Room, opener: NonNullable<SheetProps['opener']>) => void;
  testID?: string;
}

/**
 * One room of the grid: its number in the display face, a dot for each bed, "2 of 4 beds", the flag as a pill (an icon and its
 * words), and the captain mark (an icon and the word "Captain" with the name). The whole card is one button for a screen reader,
 * and it says all of that in one sentence.
 */
export function RoomCard({ room, onPress, testID = `accommodation-room-${room.id}` }: RoomCardProps) {
  const { color, radius, shadow, space } = useTheme();
  const ref = useRef<View>(null);
  const captain = captainOf(room);
  const full = isFull(room);

  return (
    <PressableScale
      ref={ref}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={roomSummary(room)}
      accessibilityHint="Opens the room"
      onPress={() => onPress(room, ref)}
      style={[
        {
          flex: 1,
          minHeight: 44,
          padding: space.md,
          gap: space.sm,
          borderRadius: radius.card,
          backgroundColor: color.card,
        },
        shadow.card,
      ]}
    >
      <Text role="title2" numberOfLines={1} testID={`${testID}-number`}>
        {room.room_number}
      </Text>
      <BedDots filled={room.occupants.length} capacity={room.capacity} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
        {full ? <Icon name="check" size={14} color={color.tealInk} strokeWidth="strong" /> : null}
        <Text role="caption" tone="muted" testID={`${testID}-beds`}>
          {full ? `Full · ${bedsText(room)}` : bedsText(room)}
        </Text>
      </View>
      {room.flag_label ? <Pill testID={`${testID}-flag`} icon="alert" tone="danger" label={room.flag_label} style={{ alignSelf: 'flex-start' }} /> : null}
      {captain ? (
        <View testID={`${testID}-captain`} style={{ gap: 2 }}>
          <Pill icon="key" tone="coral" label="Captain" style={{ alignSelf: 'flex-start' }} />
          <Text role="caption" tone="muted" numberOfLines={1}>
            {captain.name}
          </Text>
        </View>
      ) : null}
    </PressableScale>
  );
}
