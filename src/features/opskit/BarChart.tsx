import React, { memo, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View, useWindowDimensions, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import Svg, { Rect } from 'react-native-svg';

import { Text, useTheme } from '@/ui';
import { duration, easing, typeSpecs } from '@/ui/theme';

import {
  chartInk,
  cleanPoints,
  describeChart,
  formatChartValue,
  fraction,
  niceCeil,
  showsAxisLabel,
  showsValues,
  axisLabelStep,
  type ChartPoint,
  type ChartTone,
} from './chartMath';

/** Before the first layout the chart is drawn for a phone-sized width. */
const FALLBACK_WIDTH = 320;
/** The most a bar is wide, in points, however few bars there are. */
const MAX_BAR_WIDTH = 36;
const MIN_BAR_WIDTH = 4;
const BAR_RADIUS = 4;
const HORIZONTAL_BAR = 12;
/** The smallest bar that is still drawn for a value above zero, so a small number does not vanish. */
const MIN_VISIBLE = 3;
/** The value text above a vertical bar: caption size, capped at 1.2 times, plus its 2 pt gap to the bar. */
const VALUE_FONT_CAP = 1.2;
const VALUE_GAP = 2;

/** The room the value line above the tallest bar takes, so the bars' area keeps one height whatever the data. */
export function valueLineHeight(fontScale: number): number {
  return Math.ceil(typeSpecs.caption.lineHeight * Math.min(Math.max(fontScale || 1, 1), VALUE_FONT_CAP)) + VALUE_GAP;
}

export interface BarChartProps {
  /** The bars, in order: `{label, value}`. A value that is not a number counts as 0, and a value below 0 draws no bar. */
  data: readonly ChartPoint[];
  /** What the chart shows, for a screen reader: "Trips by department". It is read before the list of values. */
  title?: string;
  /** Height of the bars' area for the vertical form, in points. Default 160. The text above the bars comes on top of it. */
  height?: number;
  /**
   * Bars side by side from the left, one row per point with its label first, for names that are too long to stand under a bar
   * (departments, outlets). Default false: bars stand up, for days, months and short names.
   */
  horizontal?: boolean;
  /** Writes a value as text, for the numbers above the bars and the screen reader: money, hours, percent. */
  formatValue?: (value: number) => string;
  /** The colour family of the bars. Default "sky". */
  tone?: ChartTone;
  /** The value at the top of the scale. Default: a round number above the highest value. */
  max?: number;
  /** What it says when there is no data. */
  emptyText?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** The growth of the bars from nothing, 0 to 1. A bar scales from its foot, so it grows upwards (or to the right). */
function useGrow(): SharedValue<number> {
  const { reduceMotion } = useTheme();
  const grow = useSharedValue(reduceMotion ? 1 : 0);
  useEffect(() => {
    if (reduceMotion) {
      grow.value = 1;
      return;
    }
    grow.value = withTiming(1, { duration: duration.standard, easing: easing.ease, reduceMotion: ReduceMotion.Never });
  }, [reduceMotion, grow]);
  return grow;
}

const GrowingBar = memo(function GrowingBar({
  grow,
  horizontal,
  width,
  height,
  ink,
  rounded,
}: {
  grow: SharedValue<number>;
  horizontal: boolean;
  width: number;
  height: number;
  ink: string;
  rounded: number;
}) {
  const style = useAnimatedStyle(() => (horizontal ? { transform: [{ scaleX: grow.value }] } : { transform: [{ scaleY: grow.value }] }));
  return (
    <Animated.View
      testID="bar-chart-bar"
      style={[{ width, height }, style, { transformOrigin: horizontal ? 'left' : 'bottom' }]}
    >
      <Svg width={width} height={height}>
        <Rect x={0} y={0} width={width} height={height} rx={rounded} fill={ink} />
      </Svg>
    </Animated.View>
  );
});

/**
 * Bars for a handful of values, drawn with react-native-svg in the theme's inks. It scales itself (the top of the scale is a
 * round number above the highest value), writes each value as text when there are 12 points or fewer, and is ONE element for a
 * screen reader that reads the title and every point: "Trips by department. Bar chart, 3 values. Front Office 12, ...". Always
 * give the same facts as text elsewhere on the screen too (a list under the chart): the bars are a picture.
 *
 * The bars grow in 340 ms when the chart first appears, and are simply there under Reduce Motion. The text above or beside the
 * bars scales with the system text size (up to 1.3) and the chart's height grows with it. With more than 12 points the values are
 * left out and the labels under the bars are thinned to about six.
 */
export function BarChart({
  data,
  title,
  height = 160,
  horizontal = false,
  formatValue = formatChartValue,
  tone = 'sky',
  max,
  emptyText = 'No data to show',
  style,
  testID = 'bar-chart',
}: BarChartProps) {
  const theme = useTheme();
  const { color, space } = theme;
  const points = useMemo(() => cleanPoints(data), [data]);
  const top = typeof max === 'number' && Number.isFinite(max) && max > 0 ? max : niceCeil(Math.max(0, ...points.map((point) => point.value)));
  const ink = chartInk(color, tone);
  const [width, setWidth] = useState(FALLBACK_WIDTH);
  const grow = useGrow();
  const values = showsValues(points.length);
  const { fontScale } = useWindowDimensions();

  const spoken = describeChart('Bar chart', points, formatValue, title);
  const onLayout = (event: LayoutChangeEvent) => {
    const next = Math.round(event.nativeEvent.layout.width);
    if (next > 0 && next !== width) setWidth(next);
  };

  if (points.length === 0) {
    return (
      <View testID={testID} accessible accessibilityRole="image" accessibilityLabel={spoken} style={[styles.empty, { minHeight: height }, style]}>
        <Text role="callout" tone="muted">
          {emptyText}
        </Text>
      </View>
    );
  }

  if (horizontal) {
    // The track is whatever is left between the label and the value.
    const trackWidth = Math.max(40, Math.round(width * 0.42));
    return (
      <View testID={testID} accessible accessibilityRole="image" accessibilityLabel={spoken} onLayout={onLayout} style={[{ gap: space.md }, style]}>
        {points.map((point, index) => {
          const barWidth = point.value > 0 ? Math.max(MIN_VISIBLE, fraction(point.value, 0, top) * trackWidth) : 0;
          return (
            <View key={index} testID={`${testID}-row`} style={styles.row}>
              <Text role="subhead" numberOfLines={2} style={styles.rowLabel}>
                {point.label}
              </Text>
              <View style={{ width: trackWidth, height: HORIZONTAL_BAR }}>
                {barWidth > 0 ? (
                  <GrowingBar grow={grow} horizontal width={barWidth} height={HORIZONTAL_BAR} ink={ink} rounded={HORIZONTAL_BAR / 2} />
                ) : null}
              </View>
              {values ? (
                <Text role="subhead" tabular style={styles.rowValue} maxFontSizeMultiplier={1.3}>
                  {formatValue(point.value)}
                </Text>
              ) : null}
            </View>
          );
        })}
      </View>
    );
  }

  const columnWidth = width / points.length;
  const barWidth = Math.min(MAX_BAR_WIDTH, Math.max(MIN_BAR_WIDTH, columnWidth * 0.6));
  const step = axisLabelStep(points.length);

  return (
    <View testID={testID} accessible accessibilityRole="image" accessibilityLabel={spoken} onLayout={onLayout} style={style}>
      {/* A fixed floor: the chart keeps its height when the highest value is not round, or every value is 0. */}
      <View testID={`${testID}-bars`} style={[styles.bars, { minHeight: height + (values ? valueLineHeight(fontScale) : 0) }]}>
        {points.map((point, index) => {
          const barHeight = point.value > 0 ? Math.max(MIN_VISIBLE, fraction(point.value, 0, top) * height) : 0;
          return (
            <View key={index} testID={`${testID}-column`} style={[styles.column, { width: columnWidth }]}>
              {values ? (
                <Text
                  role="caption"
                  tabular
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.85}
                  maxFontSizeMultiplier={VALUE_FONT_CAP}
                  style={[styles.value, { width: columnWidth + 8, marginBottom: VALUE_GAP }]}
                >
                  {formatValue(point.value)}
                </Text>
              ) : null}
              {barHeight > 0 ? (
                <GrowingBar grow={grow} horizontal={false} width={barWidth} height={barHeight} ink={ink} rounded={BAR_RADIUS} />
              ) : null}
            </View>
          );
        })}
      </View>
      <View style={{ height: StyleSheet.hairlineWidth * 2, backgroundColor: color.lineStrong, opacity: 0.5 }} />
      <View style={[styles.labels, { marginTop: space.xs }]}>
        {points.map((point, index) => (
          <View key={index} style={[styles.labelCell, { width: columnWidth }]}>
            {showsAxisLabel(index, points.length) ? (
              <Text
                role="caption"
                tone="muted"
                numberOfLines={1}
                ellipsizeMode="tail"
                maxFontSizeMultiplier={1.2}
                style={{ width: Math.max(columnWidth * step - 2, 12), textAlign: 'center' }}
              >
                {point.label}
              </Text>
            ) : null}
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bars: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  column: {
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  value: {
    textAlign: 'center',
  },
  labels: {
    flexDirection: 'row',
  },
  labelCell: {
    alignItems: 'center',
  },
  empty: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rowLabel: {
    flex: 1,
  },
  rowValue: {
    minWidth: 36,
    textAlign: 'right',
  },
});
