import React from 'react';
import { View } from 'react-native';

import { Card, Group, Section, Skeleton, SkeletonRow, Widget, WidgetGrid, useTheme, type IconName } from '@/ui';

export const SKELETON_CARD_COUNT = 4;

export interface SkeletonCardLabel {
  label: string;
  icon: IconName;
}

export interface HomeSkeletonProps {
  /**
   * The names of the cards of a layout seen before (from another cached entry), so the placeholders carry their real
   * labels. Without them each placeholder is a grey card of the same size.
   */
  labels?: readonly SkeletonCardLabel[];
}

/** A grey card with the footprint of a `Widget` (at least 132 pt, the same corners, padding and number height). */
function CardPlaceholder() {
  const { color, radius, shadow } = useTheme();
  return (
    <View
      testID="home-card-placeholder"
      style={[{ minHeight: 132, padding: 14, borderRadius: radius.card, backgroundColor: color.card }, shadow.card]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Skeleton width={28} height={28} radius={9} />
        <Skeleton width={84} height={15} />
      </View>
      <View style={{ flex: 1, minHeight: 8 }} />
      <Skeleton width={64} height={36} />
      <Skeleton width={96} height={12} style={{ marginTop: 8 }} />
    </View>
  );
}

/**
 * What Home shows while the first answer is on its way and nothing is cached: two skeleton rows for "Needs you" and the
 * count cards as placeholders. The greeting above them is real (the name comes from the cached `me`). A card with a
 * known label shows it, with skeletons in place of the number and the caption. The whole block reads as one "Loading".
 */
export function HomeSkeleton({ labels = [] }: HomeSkeletonProps) {
  return (
    <View testID="home-skeleton" accessible accessibilityRole="progressbar" accessibilityLabel="Loading" accessibilityState={{ busy: true }}>
      <Group>
        <Section title="Needs you">
          <Card>
            <SkeletonRow count={2} accessibilityLabel="Loading needs you" testID="home-skeleton-rows" />
          </Card>
        </Section>
      </Group>
      <Group>
        <WidgetGrid>
          {labels.length > 0
            ? labels.map((item, index) => <Widget key={`${item.label}-${index}`} icon={item.icon} label={item.label} state="loading" />)
            : Array.from({ length: SKELETON_CARD_COUNT }, (_, index) => <CardPlaceholder key={index} />)}
        </WidgetGrid>
      </Group>
    </View>
  );
}
