import React from 'react';
import { View } from 'react-native';

import { Card, Pill, Text, useTheme } from '@/ui';

import { EYEBROW, roomSpoken, roomTitle, shareLine } from '../format';
import type { MyRoom } from '../types';

export interface RoomHeroProps {
  room: MyRoom;
}

/**
 * The hero card of My Room: the room's name large in the display face (the numerals role), and under it the block and how many
 * share, as the website's page writes them ("Block A · 3 share"). The name is the server's label without its block part, so the
 * block is not said twice; a screen reader gets the whole room as one line ("Room A-07, Block A, 3 share").
 *
 * A flag on the room ("Needs repair") is a word with its icon under the room, in coral ink on the coral tint: coral itself is a
 * fill, never text. It is a stop of its own for a screen reader.
 */
export function RoomHero({ room }: RoomHeroProps) {
  const { space } = useTheme();
  const share = shareLine(room);

  return (
    <Card padded testID="my-room-hero">
      <View accessible accessibilityLabel={roomSpoken(room)} testID="my-room-hero-room">
        <Text role="caption" tone="muted">
          {EYEBROW}
        </Text>
        <Text role="numeralL" tone="lagoon" testID="my-room-label" style={{ marginTop: 6 }}>
          {roomTitle(room)}
        </Text>
        {share !== '' ? (
          <Text role="subhead" tone="muted" testID="my-room-share" style={{ marginTop: 2 }}>
            {share}
          </Text>
        ) : null}
      </View>
      {room.flagLabel !== null ? (
        <Pill
          testID="my-room-flag"
          tone="coral"
          icon="alert"
          label={room.flagLabel}
          accessibilityLabel={`Room flag: ${room.flagLabel}`}
          style={{ alignSelf: 'flex-start', marginTop: space.md }}
        />
      ) : null}
    </Card>
  );
}
