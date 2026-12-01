import React from 'react';
import { View } from 'react-native';

import { Text, useTheme } from '@/ui';

import type { TrailEntry } from '../schemas';

/** What a line shows when the trail gave no time text. */
export const NO_TIME_LABEL = 'Time not recorded';

export interface TrailRowProps {
  entry: TrailEntry;
  /** The first line has no rail above its dot. */
  first?: boolean;
  /** The last line has no rail below its dot. */
  last?: boolean;
  testID?: string;
}

/**
 * One line of the timeline: a dot on a rail, the trail's own time text (`at_label`, never a reformatted time) in small
 * muted type, and the sentence under it. The rail joins the dots of neighbouring lines and is hidden from a screen reader;
 * the line is read as one sentence, time first.
 */
export function TrailRow({ entry, first = false, last = false, testID = 'trail-row' }: TrailRowProps) {
  const { color, space } = useTheme();
  const when = entry.at_label.trim() === '' ? NO_TIME_LABEL : entry.at_label;
  const rail = space.xs / 2;
  const dot = space.sm;

  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={`${when}. ${entry.text}`}
      style={{ flexDirection: 'row', gap: space.md }}
    >
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{ width: dot, alignItems: 'center' }}
      >
        <View style={{ width: rail, height: space.xs, backgroundColor: first ? 'transparent' : color.sep }} />
        <View style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: color.skyInk }} />
        <View style={{ width: rail, flex: 1, backgroundColor: last ? 'transparent' : color.sep }} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: space.xs / 2, paddingBottom: last ? 0 : space.lg }}>
        <Text role="caption" tone="muted">
          {when}
        </Text>
        <Text role="callout">{entry.text}</Text>
      </View>
    </View>
  );
}
