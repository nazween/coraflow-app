import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/ui/theme';

import { Skeleton } from './Skeleton';

/** What sits at the left of each row: the 36 pt rounded square of a row icon, the 44 pt circle of a person, or nothing. */
export type SkeletonLeading = 'square' | 'circle' | 'none';

export interface SkeletonRowProps {
  /** How many rows. They sit under each other with a hairline between, and read as one "Loading". Default 1. */
  count?: number;
  /** Default "square". */
  leading?: SkeletonLeading;
  /** Lines of text beside the leading shape: a title and, with 2, a smaller line under it. Default 2. */
  lines?: 1 | 2;
  /** Draws the group on a card, as the mockup puts its rows. Default off, so a Group can hold them. */
  card?: boolean;
  /** What a screen reader says. Default "Loading". */
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** The mockup's ".sk-row": at least 58 pt high, 10 pt above and below, 16 pt in from the left and 14 pt from the right. */
const PAD_TOP = 10;
const PAD_LEFT = 16;
const PAD_RIGHT = 14;
const SQUARE = 36;
const SQUARE_RADIUS = 11;
const CIRCLE = 44;
/** The two text bars: widths are shares of the text column, so a row looks right on any phone. */
const TITLE = { height: 14, width: '62%' } as const;
const SUBTITLE = { height: 12, width: '42%' } as const;

/**
 * Skeleton rows with the footprint of a real list row, so nothing jumps when the content arrives. The group is one
 * screen reader element that says "Loading" and is marked busy.
 */
export function SkeletonRow({
  count = 1,
  leading = 'square',
  lines = 2,
  card = false,
  accessibilityLabel = 'Loading',
  style,
  testID = 'skeleton-row',
}: SkeletonRowProps) {
  const theme = useTheme();
  const rows = Math.max(1, Math.floor(count));

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ busy: true }}
      style={[
        card ? { backgroundColor: theme.color.card, borderRadius: theme.radius.card, overflow: 'hidden', ...theme.shadow.card } : null,
        style,
      ]}
    >
      {Array.from({ length: rows }, (_, index) => (
        <View
          key={index}
          testID={`${testID}-item`}
          style={[
            styles.row,
            {
              minHeight: theme.space.rowMinHeight,
              gap: theme.space.md,
              borderTopWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
              borderTopColor: theme.color.sep,
            },
          ]}
        >
          {leading === 'none' ? null : leading === 'circle' ? (
            <Skeleton circle height={CIRCLE} />
          ) : (
            <Skeleton width={SQUARE} height={SQUARE} radius={SQUARE_RADIUS} />
          )}
          <View style={styles.text}>
            <Skeleton width={TITLE.width} height={TITLE.height} />
            {lines === 2 ? <Skeleton width={SUBTITLE.width} height={SUBTITLE.height} /> : null}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: PAD_TOP,
    paddingBottom: PAD_TOP,
    paddingLeft: PAD_LEFT,
    paddingRight: PAD_RIGHT,
  },
  text: { flex: 1, gap: 8 },
});
