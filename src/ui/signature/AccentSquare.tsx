import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { Icon, type IconName, type IconStroke } from '@/ui/Icon';
import { withAlpha } from '@/ui/display/withAlpha';
import { useTheme } from '@/ui/theme';
import { accentColorsFor, type AccentName } from '@/ui/theme/color';

/** How strong the ring around the square is, and how strong the glow of a held square is, as a share of the glyph colour. */
export const RING_ALPHA = 0.16;
export const PRESSED_GLOW_ALPHA = 0.16;

export interface AccentSquareProps {
  icon: IconName;
  accent: AccentName;
  /** Side of the square in points. */
  size: number;
  radius: number;
  /** Side of the glyph in points. */
  iconSize: number;
  strokeWidth?: IconStroke;
  /** A finger is on it: a soft glow of the glyph colour shows over the tint (not motion, so Reduce Motion keeps it). */
  pressed?: boolean;
  /** A hairline lift under the square (the launcher tile has it, the quick action sits on a card that has its own). */
  lifted?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * The icon square of an app: a soft tint that deepens a step from the top-left to the bottom-right corner, a hairline ring in
 * the glyph's colour, and the glyph in the stronger shade of the same hue (see `accentColorsFor`). Decorative: the control
 * around it carries the name for a screen reader. The `${testID}` view is the square, its first child the gradient.
 */
export function AccentSquare({
  icon,
  accent,
  size,
  radius,
  iconSize,
  strokeWidth,
  pressed = false,
  lifted = false,
  style,
  testID = 'accent-square',
}: AccentSquareProps) {
  const theme = useTheme();
  const colors = accentColorsFor(theme.scheme)[accent];

  return (
    <View
      testID={testID}
      style={[
        {
          width: size,
          height: size,
          borderRadius: radius,
          overflow: 'hidden',
          borderWidth: 1,
          borderColor: withAlpha(colors.ink, RING_ALPHA),
        },
        lifted ? theme.shadow.card : null,
        style,
      ]}
    >
      <LinearGradient
        colors={[colors.from, colors.to]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
      >
        {pressed ? (
          <View
            testID={`${testID}-glow`}
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { backgroundColor: withAlpha(colors.ink, PRESSED_GLOW_ALPHA) }]}
          />
        ) : null}
        <Icon name={icon} size={iconSize} color={colors.ink} strokeWidth={strokeWidth} cutoutColor={colors.from} />
      </LinearGradient>
    </View>
  );
}
