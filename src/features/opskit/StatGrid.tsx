import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { CountUp, Text, formatCount, useTheme } from '@/ui';

/** The space between the cells, as the mockup's two-column card grids. */
const GAP = 10;
const PADDING = 14;

export interface StatItem {
  /** The name of the number ("Trips"). It may take two lines. */
  label: string;
  /**
   * The number. A number counts up in 500 ms (and is simply there under Reduce Motion); text ("12 h", "B-214") is shown as it is.
   */
  value: number | string;
  /** Writes a number while it counts and when it is done: money, litres. Default: whole numbers with thousands commas. */
  format?: (value: number) => string;
  /** A small unit after the number, like "L" or "%". */
  unit?: string;
  /** What a screen reader says for the value when the digits read badly: "61 percent". Default: the number and the unit. */
  spokenValue?: string;
  /** A small muted line under the number ("this month"). */
  caption?: string;
  /** Needed only when two items have the same label. */
  key?: string;
}

export interface StatGridProps {
  /** Two to six numbers is what the grid is made for; more are laid out the same way, two to a row. */
  items: readonly StatItem[];
  /** The size of the numbers: 28 pt ("md", default) or 40 pt ("lg"), both in the display face. */
  size?: 'md' | 'lg';
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

function spokenOf(item: StatItem): string {
  const written = typeof item.value === 'number' ? (item.format ?? ((n: number) => formatCount(n)))(item.value) : item.value;
  const unit = item.unit === undefined ? '' : item.unit === '%' ? ' percent' : ` ${item.unit}`;
  const value = item.spokenValue ?? `${written}${unit}`;
  const caption = item.caption ? `, ${item.caption}` : '';
  return `${item.label}: ${value}${caption}.`;
}

/**
 * A grid of numbers, two to a row: each a card with a muted name, a big numeral in the display face with equal-width digits, and an
 * optional caption. No cell has a fixed height: the numerals scale with the system text size (up to 1.3), names and captions wrap,
 * and both cells of a row are as tall as the taller one, so a large text size makes the grid taller, never clipped. A number that
 * is too wide for its cell shrinks to fit (down to 60 %). An odd last item takes the left half of its row.
 *
 *     <StatGrid items={[{ label: 'Trips', value: 42 }, { label: 'Fuel', value: 310, unit: 'L' }, { label: 'Cost', value: 1284.35, format: (n) => money(n) }]} />
 *
 * Each cell is one element for a screen reader: "Trips: 42."
 */
export function StatGrid({ items, size = 'md', style, testID = 'stat-grid' }: StatGridProps) {
  const theme = useTheme();
  const { color, radius } = theme;
  const rows: StatItem[][] = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
  const numeralRole = size === 'lg' ? 'numeralL' : 'title';

  return (
    <View testID={testID} style={[{ gap: GAP }, style]}>
      {rows.map((row, rowIndex) => (
        <View key={rowIndex} style={styles.row}>
          {row.map((item, cellIndex) => (
            <View
              key={item.key ?? `${rowIndex}-${cellIndex}`}
              testID={`${testID}-cell`}
              accessible
              accessibilityRole="text"
              accessibilityLabel={spokenOf(item)}
              style={[styles.cell, { borderRadius: radius.card, backgroundColor: color.card, padding: PADDING, ...theme.shadow.card }]}
            >
              <Text role="subhead" tone="muted">
                {item.label}
              </Text>
              <View style={styles.numeralRow}>
                {typeof item.value === 'number' ? (
                  <CountUp
                    value={item.value}
                    format={item.format}
                    role={numeralRole}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.6}
                    style={styles.numeral}
                  />
                ) : (
                  <Text role={numeralRole} tone="lagoon" tabular numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={styles.numeral}>
                    {item.value}
                  </Text>
                )}
                {item.unit ? (
                  <Text role="body" tone="muted" style={styles.unit}>
                    {item.unit}
                  </Text>
                ) : null}
              </View>
              {item.caption ? (
                <Text role="caption" tone="muted" style={styles.caption}>
                  {item.caption}
                </Text>
              ) : null}
            </View>
          ))}
          {row.length === 1 ? <View style={styles.spacer} /> : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: GAP,
    alignItems: 'stretch',
  },
  cell: {
    flex: 1,
    justifyContent: 'space-between',
    gap: 6,
  },
  spacer: {
    flex: 1,
  },
  numeralRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  numeral: {
    flexShrink: 1,
  },
  unit: {
    marginLeft: 3,
  },
  caption: {},
});
