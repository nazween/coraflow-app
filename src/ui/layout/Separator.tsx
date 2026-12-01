import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/ui/theme';

/** Where a row's line starts: 16 pt of padding, a 36 pt icon circle and a 12 pt gap, so it lines up with the title. */
export const SEPARATOR_INSET = 64;

export interface SeparatorProps {
  /** How far the line is pulled in from the leading edge. Default 64; use 16 for a row with no icon. */
  inset?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** The hairline between two rows of a card (the mockup's ".row+.row::before"): half a point, the theme's separator colour. */
export function Separator({ inset = SEPARATOR_INSET, style, testID = 'separator' }: SeparatorProps) {
  const { color } = useTheme();
  return (
    <View
      testID={testID}
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ height: StyleSheet.hairlineWidth, marginStart: inset, backgroundColor: color.sep }, style]}
    />
  );
}
