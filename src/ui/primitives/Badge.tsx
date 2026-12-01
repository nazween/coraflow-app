import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/ui/theme';

import { Text } from './Text';

/** From the mockup's ".badge": at least 22 pt high and wide, 6 pt of side padding, a 11 pt radius. */
const SIZE = 22;
const SIDE_PADDING = 6;
/** Digits scale with the text size, but the badge stays a badge: the numeral cap, not the running-text one. */
const FONT_CAP = 1.3;

/** The text a count shows: its digits, or "99+" above the cap. */
export function badgeText(count: number, max = 99): string {
  return count > max ? `${max}+` : String(Math.floor(count));
}

export interface BadgeProps {
  /** The number to show. Zero, a negative or a missing number hides the badge. */
  count: number | null | undefined;
  /** The largest number shown in full; above it the badge reads "99+". Default 99. */
  max?: number;
  /** What a screen reader says instead of the digits ("3 unread messages"). */
  accessibilityLabel?: string;
  /** For placing it, for example on a corner of an icon button. */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * A count in a coral pill with black digits. The coral is a fill and the digits are the theme's onCoral, never white.
 * It renders nothing at zero.
 */
export function Badge({ count, max = 99, accessibilityLabel, style, testID = 'badge' }: BadgeProps) {
  const theme = useTheme();
  if (typeof count !== 'number' || !Number.isFinite(count) || count < 1) return null;

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="text"
      accessibilityLabel={accessibilityLabel}
      style={[
        {
          minWidth: SIZE,
          minHeight: SIZE,
          paddingHorizontal: SIDE_PADDING,
          borderRadius: SIZE / 2,
          backgroundColor: theme.color.coral,
          alignItems: 'center',
          justifyContent: 'center',
        },
        style,
      ]}
    >
      <Text role="caption" tone="onCoral" tabular maxFontSizeMultiplier={FONT_CAP} style={{ textAlign: 'center' }}>
        {badgeText(count, max)}
      </Text>
    </View>
  );
}
