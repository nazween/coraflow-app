import React from 'react';
import { View } from 'react-native';

import { Card, Skeleton, useTheme } from '@/ui';

import { IMAGE_ASPECT } from './MediaPager';

/** The height of a body line of a card (17 pt text on a 24 pt line), so the placeholder has the footprint of the real text. */
const LINE = 24;
const AVATAR = 44;

export interface FeedSkeletonProps {
  /** How many cards. Default 3. */
  count?: number;
  testID?: string;
}

/**
 * Placeholders with the footprint of the real cards: the 44 pt avatar and two lines of the header, three lines of text, the
 * 4 by 3 picture box and the 44 pt heart row. Shown while the first page loads. A screen reader hears one busy "Loading
 * the feed", not the grey bars.
 */
export function FeedSkeleton({ count = 3, testID = 'feed-skeleton' }: FeedSkeletonProps) {
  const { space } = useTheme();
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel="Loading the feed"
      accessibilityState={{ busy: true }}
      style={{ gap: space.md }}
    >
      {Array.from({ length: count }, (_, index) => (
        <Card key={index} padded>
          <View style={{ gap: space.md }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <Skeleton circle height={AVATAR} />
              <View style={{ flex: 1, gap: space.sm }}>
                <Skeleton width="45%" height={14} />
                <Skeleton width="25%" height={12} />
              </View>
            </View>
            <View style={{ gap: space.sm }}>
              <Skeleton height={LINE / 2} />
              <Skeleton height={LINE / 2} />
              <Skeleton width="70%" height={LINE / 2} />
            </View>
            {index % 2 === 0 ? <Skeleton height={1} style={{ height: undefined, aspectRatio: IMAGE_ASPECT }} radius={14} /> : null}
            <Skeleton width={72} height={space.hit - 12} radius={14} />
          </View>
        </Card>
      ))}
    </View>
  );
}
