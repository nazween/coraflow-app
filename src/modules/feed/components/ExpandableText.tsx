import React from 'react';
import { View } from 'react-native';
import { useRecyclingState } from '@shopify/flash-list';

import { LinkButton, Text, useTheme } from '@/ui';

/** "See more" after this many lines (wave A plan 3.2). */
export const COLLAPSED_LINES = 6;

/**
 * A text this short cannot reach six lines, even at the largest text size (about 22 characters a line), so it is not
 * measured at all. Longer text, or text with many line breaks, is measured by an invisible copy.
 */
const MEASURE_FROM_LENGTH = 100;
const MEASURE_FROM_BREAKS = 4;

function mayOverflow(text: string): boolean {
  return text.length > MEASURE_FROM_LENGTH || (text.match(/\n/g)?.length ?? 0) >= MEASURE_FROM_BREAKS;
}

export interface ExpandableTextProps {
  text: string;
  /** The entry's key. FlashList hands a card to another entry when it recycles it; the open state starts again then. */
  itemKey: string;
  /** Show every line, with no "See more" (the post screen). */
  full?: boolean;
  testID?: string;
}

/**
 * The text of a card: six lines, then "See more" when there is more. Whether there is more is read from an invisible copy of
 * the text laid out without a limit, because the visible one is cut and the platforms disagree on what a cut text reports.
 * The button says "See less" while it is open. Both the open state and the measurement belong to the entry, not to the
 * recycled view.
 */
export function ExpandableText({ text, itemKey, full = false, testID = 'feed-text' }: ExpandableTextProps) {
  const { space } = useTheme();
  const [expanded, setExpanded] = useRecyclingState(false, [itemKey]);
  const [overflows, setOverflows] = useRecyclingState(false, [itemKey, text]);
  const measure = !full && mayOverflow(text);
  const open = full || expanded;

  return (
    <View>
      <Text role="body" light numberOfLines={open ? undefined : COLLAPSED_LINES} testID={testID}>
        {text}
      </Text>
      {measure ? (
        <Text
          role="body"
          light
          testID={`${testID}-measure`}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          pointerEvents="none"
          style={{ position: 'absolute', left: 0, right: 0, top: 0, opacity: 0 }}
          onTextLayout={(event) => setOverflows(event.nativeEvent.lines.length > COLLAPSED_LINES)}
        >
          {text}
        </Text>
      ) : null}
      {measure && overflows ? (
        <LinkButton
          testID={`${testID}-toggle`}
          label={expanded ? 'See less' : 'See more'}
          size="sm"
          accessibilityState={{ expanded }}
          onPress={() => setExpanded(!expanded)}
          style={{ alignSelf: 'flex-start', marginLeft: -space.md }}
        />
      ) : null}
    </View>
  );
}
