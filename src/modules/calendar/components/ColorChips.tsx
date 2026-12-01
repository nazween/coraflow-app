import React, { useMemo } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, PressableScale, Text, useTheme } from '@/ui';
import { contrastRatio } from '@/ui/theme';

import { SWATCHES, normalizeColor, swatchFor, type Swatch } from '../colors';

export interface ColorChipsProps {
  /** The chosen colour, `#rrggbb`. */
  value: string;
  /** The person chose a swatch. Gets its `#rrggbb`. */
  onChange: (hex: string) => void;
  /** Greys the chips and ignores taps. */
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** The two inks a check mark can take: white holds 3:1 on every one of the eight; black is for a light colour the website stored. */
const LIGHT_INK = '#FFFFFF';
const DARK_INK = '#000000';

/**
 * The ink of the check mark on a swatch: white on the eight (one look for the whole row), and on a "Current colour" the website
 * stored, whichever of white and black reads better on it.
 */
export function checkInkFor(hex: string): string {
  if (swatchFor(hex)) return LIGHT_INK;
  try {
    return contrastRatio(DARK_INK, hex) > contrastRatio(LIGHT_INK, hex) ? DARK_INK : LIGHT_INK;
  } catch {
    return LIGHT_INK;
  }
}

const DOT = 26;

/** The testID of one swatch's chip: `calendar-color-blue`. */
export function swatchTestId(name: string): string {
  return `calendar-color-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
}

/**
 * The eight colours of an entry as a row of chips, a radio group: a dot in the colour, its name in words and, on the chosen one,
 * a check mark inside the dot and a heavier ring (so the choice is never the colour alone). Each chip is at least 44 pt high and
 * the row wraps. A screen reader hears the name ("Blue, radio button, selected"), not a hex code.
 *
 * An entry that the website gave a colour outside the eight keeps it: it shows as a ninth chip called "Current colour" in front
 * of the eight, so opening an entry and saving it does not quietly change its colour.
 */
export function ColorChips({ value, onChange, disabled = false, style, testID = 'calendar-colors' }: ColorChipsProps) {
  const theme = useTheme();
  const chosen = normalizeColor(value);
  const options = useMemo<Swatch[]>(() => (swatchFor(chosen) ? [...SWATCHES] : [{ name: 'Current colour', hex: chosen }, ...SWATCHES]), [chosen]);

  return (
    <View testID={testID} accessibilityRole="radiogroup" accessibilityLabel="Colour" style={[styles.row, { gap: theme.space.sm }, style]}>
      {options.map((swatch) => (
        <Chip key={swatch.hex} swatch={swatch} selected={swatch.hex === chosen} disabled={disabled} onPress={() => onChange(swatch.hex)} />
      ))}
    </View>
  );
}

interface ChipProps {
  swatch: Swatch;
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
}

function Chip({ swatch, selected, disabled, onPress }: ChipProps) {
  const theme = useTheme();
  const { color } = theme;
  return (
    <PressableScale
      testID={swatchTestId(swatch.name)}
      accessibilityRole="radio"
      accessibilityLabel={swatch.name}
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      haptic={selected ? undefined : 'selection'}
      onPress={onPress}
      style={[
        styles.chip,
        {
          minHeight: theme.space.hit,
          paddingHorizontal: theme.space.md,
          gap: theme.space.sm,
          backgroundColor: color.card,
          borderRadius: theme.radius.choice,
          borderWidth: selected ? 2 : 1,
          borderColor: selected ? color.lagoon : color.sep,
          opacity: disabled ? 0.5 : 1,
        },
      ]}
    >
      <View
        testID={`${swatchTestId(swatch.name)}-dot`}
        style={[styles.dot, { backgroundColor: swatch.hex }]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {selected ? <Icon name="check" size={18} color={checkInkFor(swatch.hex)} strokeWidth="strong" /> : null}
      </View>
      <Text role="subhead" tone="lagoon" style={styles.label}>
        {swatch.name}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2, alignItems: 'center', justifyContent: 'center' },
  label: { flexShrink: 1 },
});
