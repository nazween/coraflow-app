import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Line, Path } from 'react-native-svg';

import { Text, useTheme } from '@/ui';
import { duration, easing } from '@/ui/theme';

import {
  axisLabelStep,
  chartDomain,
  chartInk,
  cleanPoints,
  describeChart,
  formatChartValue,
  fraction,
  showsAxisLabel,
  showsValues,
  type ChartPoint,
  type ChartTone,
} from './chartMath';

/** Before the first layout the chart is drawn for a phone-sized width. */
const FALLBACK_WIDTH = 320;
const LINE_WIDTH = 2.5;
const DOT_RADIUS = 4.5;
const DOT_RING = 2;
/** Room above the highest point for its value, and below the lowest for the dot. */
const PAD_TOP = 24;
const PAD_BOTTOM = 8;
/** The gap between a point and the text that names its value. */
const VALUE_GAP = 8;
const VALUE_HEIGHT = 17;

export interface LineChartProps {
  /** The points, in order from left to right: `{label, value}`. A value that is not a number counts as 0. */
  data: readonly ChartPoint[];
  /** What the chart shows, for a screen reader: "Average score by week". It is read before the list of values. */
  title?: string;
  /** Height of the drawing, in points, not counting the labels under it. Default 160. */
  height?: number;
  /** Writes a value as text, for the numbers above the points and the screen reader. */
  formatValue?: (value: number) => string;
  /** The colour family of the line. Default "sky". */
  tone?: ChartTone;
  /** The bottom of the scale. Default 0 (or the lowest value when it is below 0). Set 0 and 100 for a score. */
  min?: number;
  /** The top of the scale. Default: a round number above the highest value. */
  max?: number;
  /** What it says when there is no data. */
  emptyText?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * A line through a handful of values, drawn with react-native-svg in the theme's inks, with a dot on each point and three faint
 * guide lines. Like BarChart it scales itself, writes each value as text for 12 points or fewer, and is one element for a
 * screen reader that reads the title and every point. The scale starts at 0 unless told otherwise, so a small change does not look
 * like a big one.
 *
 * The line fades in over 260 ms when the chart first appears, and is simply there under Reduce Motion. With more than 12 points
 * the values are left out and the labels under the line are thinned to about six. Show the same facts as text elsewhere on the
 * screen: the line is a picture.
 */
export function LineChart({
  data,
  title,
  height = 160,
  formatValue = formatChartValue,
  tone = 'sky',
  min,
  max,
  emptyText = 'No data to show',
  style,
  testID = 'line-chart',
}: LineChartProps) {
  const theme = useTheme();
  const { color, space, reduceMotion } = theme;
  const points = useMemo(() => cleanPoints(data), [data]);
  const [width, setWidth] = useState(FALLBACK_WIDTH);
  const ink = chartInk(color, tone);
  const values = showsValues(points.length);
  const spoken = describeChart('Line chart', points, formatValue, title);

  const appear = useSharedValue(reduceMotion ? 1 : 0);
  useEffect(() => {
    if (reduceMotion) {
      appear.value = 1;
      return;
    }
    appear.value = withTiming(1, { duration: duration.flip, easing: easing.ease, reduceMotion: ReduceMotion.Never });
  }, [reduceMotion, appear]);
  const fade = useAnimatedStyle(() => ({ opacity: appear.value }));

  const onLayout = (event: LayoutChangeEvent) => {
    const next = Math.round(event.nativeEvent.layout.width);
    if (next > 0 && next !== width) setWidth(next);
  };

  const geometry = useMemo(() => {
    const [lo, hi] = chartDomain(
      points.map((point) => point.value),
      { min, max },
    );
    const cell = points.length > 0 ? width / points.length : width;
    const plotTop = PAD_TOP;
    const plotHeight = Math.max(1, height - PAD_TOP - PAD_BOTTOM);
    const at = points.map((point, index) => ({
      x: (index + 0.5) * cell,
      y: plotTop + (1 - fraction(point.value, lo, hi)) * plotHeight,
    }));
    const line = at.map((p, index) => `${index === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('');
    const guides = [0, 0.5, 1].map((share) => plotTop + (1 - share) * plotHeight);
    return { at, line, guides, cell };
  }, [points, width, height, min, max]);

  if (points.length === 0) {
    return (
      <View testID={testID} accessible accessibilityRole="image" accessibilityLabel={spoken} style={[styles.empty, { minHeight: height }, style]}>
        <Text role="callout" tone="muted">
          {emptyText}
        </Text>
      </View>
    );
  }

  const step = axisLabelStep(points.length);

  return (
    <View testID={testID} accessible accessibilityRole="image" accessibilityLabel={spoken} onLayout={onLayout} style={style}>
      <View style={{ height }}>
        <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
          {geometry.guides.map((y, index) => (
            <Line key={index} x1={0} x2={width} y1={y} y2={y} stroke={color.sep} strokeWidth={StyleSheet.hairlineWidth * 2} />
          ))}
        </Svg>
        <Animated.View style={[StyleSheet.absoluteFill, fade]} testID="line-chart-line">
          <Svg width={width} height={height}>
            {points.length > 1 ? (
              <Path d={geometry.line} stroke={ink} strokeWidth={LINE_WIDTH} strokeLinecap="round" strokeLinejoin="round" fill="none" />
            ) : null}
            {geometry.at.map((p, index) => (
              <Circle key={index} cx={p.x} cy={p.y} r={DOT_RADIUS} fill={color.card} stroke={ink} strokeWidth={DOT_RING} />
            ))}
          </Svg>
        </Animated.View>
        {values ? (
          <View style={[StyleSheet.absoluteFill, styles.valueRow]} pointerEvents="none">
            {points.map((point, index) => {
              // A value goes above its point, or under it when the point is too near the top for the text.
              const above = geometry.at[index].y - DOT_RADIUS - VALUE_GAP - VALUE_HEIGHT >= 0;
              const topEdge = above ? geometry.at[index].y - DOT_RADIUS - VALUE_GAP - VALUE_HEIGHT + 4 : geometry.at[index].y + DOT_RADIUS + 2;
              return (
                <View key={index} style={{ width: geometry.cell }}>
                  <Text
                    role="caption"
                    tabular
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.85}
                    maxFontSizeMultiplier={1.2}
                    style={[styles.value, { top: topEdge, width: geometry.cell + 8, left: -4 }]}
                  >
                    {formatValue(point.value)}
                  </Text>
                </View>
              );
            })}
          </View>
        ) : null}
      </View>
      <View style={[styles.labels, { marginTop: space.xs }]}>
        {points.map((point, index) => (
          <View key={index} style={[styles.labelCell, { width: geometry.cell }]}>
            {showsAxisLabel(index, points.length) ? (
              <Text
                role="caption"
                tone="muted"
                numberOfLines={1}
                ellipsizeMode="tail"
                maxFontSizeMultiplier={1.2}
                style={{ width: Math.max(geometry.cell * step - 2, 12), textAlign: 'center' }}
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
  valueRow: {
    flexDirection: 'row',
  },
  value: {
    position: 'absolute',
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
});
