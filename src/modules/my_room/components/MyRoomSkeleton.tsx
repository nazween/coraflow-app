import React from 'react';
import { View } from 'react-native';

import { Card, Group, Skeleton, SkeletonRow, useTheme } from '@/ui';

/**
 * What the screen shows while the room loads: placeholders with the footprint of the real blocks, so nothing jumps when the
 * content arrives. The hero (its small line, the 40 pt name, the share line), the captain row (a 36 pt icon and two lines), and
 * three rows with a 44 pt avatar. The whole block is one element for a screen reader, which says "Loading your room" and marks
 * it busy.
 */
export function MyRoomSkeleton() {
  const { space } = useTheme();

  return (
    <View
      testID="my-room-skeleton"
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading your room"
      accessibilityState={{ busy: true }}
    >
      <Group>
        <Card padded testID="my-room-skeleton-hero">
          {/* The caption line (17), the numerals line (44), the subhead line (20). */}
          <Skeleton width={72} height={17} />
          <Skeleton width="64%" height={40} radius={10} style={{ marginTop: 6 }} />
          <Skeleton width="44%" height={20} radius={8} style={{ marginTop: 2 }} />
        </Card>
      </Group>

      <Group>
        <Card testID="my-room-skeleton-captain">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: space.rowMinHeight, paddingVertical: 10, paddingHorizontal: space.lg }}>
            <Skeleton width={36} height={36} radius={11} />
            <View style={{ flex: 1, gap: space.sm }}>
              <Skeleton width="70%" height={16} />
              <Skeleton width="96%" height={12} />
            </View>
          </View>
        </Card>
      </Group>

      <Group testID="my-room-skeleton-mates">
        <SkeletonRow count={3} leading="circle" lines={2} card accessibilityLabel="Loading your room" />
      </Group>
    </View>
  );
}
