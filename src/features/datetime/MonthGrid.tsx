import React, {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { Icon, PressableScale, Text, haptic, useTheme } from '@/ui';
import { duration, easing } from '@/ui/theme';

import {
  addMonths,
  compareDays,
  daysInMonth,
  formatLong,
  formatMonth,
  monthMatrix,
  todayYmd,
  weekdayLetters,
  ymd as toYmd,
  type MonthCell,
} from './mvt';

/** A day button is this many points high and, on a phone, at least as wide. */
export const DAY_SIZE = 44;
const WEEKS = 6;
/** The ring around today, and the dashed ring of a day that a dragged item would land on. */
const RING = 2;
/** The dots under the numeral of a day with marks: at most three. */
const DOT = 5;
const DOT_GAP = 3;
const DOT_BOTTOM = 5;
const MAX_DOTS = 3;
/** How far the new month travels in from the side while it fades in. Nothing travels under Reduce Motion. */
const SLIDE = 28;
/** A swipe counts after this much sideways travel, or a quick flick. */
const SWIPE_DISTANCE = 48;
const SWIPE_VELOCITY = 600;
/** The finger must move this far sideways before the swipe takes over, and may not drift this far up or down. */
const SWIPE_ACTIVATE = 16;
const SWIPE_FAIL = 14;

export interface DayMark {
  /** How many things happen that day. Up to three dots show; a screen reader hears the number. */
  count?: number;
  /** One dot colour per thing, such as the colour of each activity's kind. Without it the dots are sky ink. */
  colors?: string[];
}

/** A rectangle in window coordinates (the same ones a drag gesture reports with `absoluteX` and `absoluteY`). */
export interface DayRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MonthGridProps {
  /**
   * The month shown: any "YYYY-MM-DD" day of it, or "YYYY-MM". Controlled when given (change it in `onMonthChange`); when
   * left out the grid keeps the month itself, starting at the month of `selected`, else this month.
   */
  month?: string;
  /** The chosen day, "YYYY-MM-DD", or null for none. It is shown as a filled circle. */
  selected?: string | null;
  /** A day was pressed. Days of the neighbouring months can be pressed too; the grid then moves to that month. */
  onSelect?: (ymd: string) => void;
  /** The month changed by swipe, a chevron or a press on a neighbouring day. Gets the first of the month, "YYYY-MM-01". */
  onMonthChange?: (month: string) => void;
  /** Dots under the days, by "YYYY-MM-DD". */
  marks?: Record<string, DayMark>;
  /** The earliest day that can be chosen, "YYYY-MM-DD" (or an ISO text: its day counts). Earlier days are dimmed and inert. */
  minDate?: string;
  /** The latest day that can be chosen. */
  maxDate?: string;
  /**
   * A drag of an item ended over the grid: the ref's `drop(x, y)` calls this with the day under that point. The grid does
   * not run the drag; the Activities module does, with `measureDay`, `dayAt` and `highlightDay`.
   */
  onDropOnDay?: (ymd: string) => void;
  /** A day to mark as the place a dragged item would land: a dashed ring. */
  highlightDay?: string | null;
  /** 0 for Sunday to 6 for Saturday. Default 1, Monday. */
  weekStartsOn?: number;
  /** What today is, "YYYY-MM-DD". Default: today in Maldives. */
  today?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** What the ref gives, for a drag that moves an item from one day to another. */
export interface MonthGridHandle {
  /** Where a day of the shown weeks is on screen, from the grid's last measured place; null for a day that is not shown. */
  measureDay(ymd: string): DayRect | null;
  /** The day under a point in window coordinates, or null when the point is outside the days. */
  dayAt(x: number, y: number): string | null;
  /** Ends a drag at a point: calls `onDropOnDay` when the point is over a day that can be chosen. Gives that day, or null. */
  drop(x: number, y: number): string | null;
  /** Measures the grid again. Call it when a drag starts: the screen may have scrolled since the grid was laid out. */
  refreshFrame(): Promise<void>;
}

interface Shown {
  y: number;
  m: number;
}

function parseMonth(value: string | undefined): Shown | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(value.trim());
  if (!match) return null;
  const m = Number(match[2]);
  const y = Number(match[1]);
  return m >= 1 && m <= 12 && y >= 1 ? { y, m } : null;
}

function firstOf(shown: Shown): string {
  return `${String(shown.y).padStart(4, '0')}-${String(shown.m).padStart(2, '0')}-01`;
}

/**
 * The month `by` months away, or null when that step only moves further from the days that can be chosen: back to a month
 * that ends before `lowest`, or forward to one that starts after `highest`. A step towards the range is always allowed, so a
 * grid that opens far outside the range (an old record's date) can still be brought back to it.
 */
function reach(shown: Shown, by: number, lowest: string, highest: string): Shown | null {
  const target = addMonths({ y: shown.y, m: shown.m, d: 1 }, by);
  const first = firstOf({ y: target.y, m: target.m });
  const last = `${first.slice(0, 8)}${String(daysInMonth(target.y, target.m)).padStart(2, '0')}`;
  if (by < 0 && lowest && compareDays(last, lowest) < 0) return null;
  if (by > 0 && highest && compareDays(first, highest) > 0) return null;
  return { y: target.y, m: target.m };
}

/** The width the grid assumes until the phone has laid it out: seven 44 pt days. */
const WIDTH_BEFORE_LAYOUT = 7 * DAY_SIZE;

interface DayCellProps {
  cell: MonthCell;
  size: number;
  selected: boolean;
  today: boolean;
  highlighted: boolean;
  disabled: boolean;
  mark?: DayMark;
  onPress: (cell: MonthCell) => void;
}

/** One day: a 44 pt high button with its spoken date, the numeral, the rings and the dots. */
const DayCell = memo(function DayCell({ cell, size, selected, today, highlighted, disabled, mark, onPress }: DayCellProps) {
  const theme = useTheme();
  const { color } = theme;
  const items = mark?.count ?? mark?.colors?.length ?? 0;
  const dots = mark?.colors && mark.colors.length > 0 ? mark.colors.slice(0, MAX_DOTS) : Array.from({ length: Math.min(items, MAX_DOTS) }, () => null);
  const label = `${formatLong(cell.ymd)}${items > 0 ? `, ${items} ${items === 1 ? 'item' : 'items'}` : ''}${selected ? ', selected' : ''}`;
  const tone = selected ? 'solidInk' : cell.inMonth ? 'text' : 'muted';
  // Today has a solid ring until it is chosen; a day a dragged item would land on has a dashed one.
  const ringed = highlighted || (today && !selected);

  return (
    <Pressable
      testID={`month-grid-day-${cell.ymd}`}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityValue={today ? { text: 'Today' } : undefined}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => onPress(cell)}
      style={styles.cell}
    >
      {({ pressed }) => (
        <View
          testID={`month-grid-circle-${cell.ymd}`}
          style={[
            styles.circle,
            {
              width: size,
              height: size,
              borderRadius: size / 2,
              backgroundColor: selected ? color.lagoon : highlighted ? color.skyTint : pressed && !disabled ? color.fill : 'transparent',
              borderWidth: ringed ? RING : 0,
              borderColor: color.skyInk,
              borderStyle: highlighted ? 'dashed' : 'solid',
              opacity: disabled ? 0.4 : 1,
            },
          ]}
        >
          <Text role="body" tabular tone={tone} style={[styles.numeral, dots.length > 0 ? styles.numeralWithDots : null]}>
            {cell.d}
          </Text>
          {dots.length > 0 ? (
            <View style={styles.dots} testID={`month-grid-dots-${cell.ymd}`}>
              {dots.map((dotColor, index) => (
                <View
                  key={index}
                  style={[styles.dot, { backgroundColor: selected ? theme.solidInk : dotColor ?? color.skyInk }]}
                />
              ))}
            </View>
          ) : null}
        </View>
      )}
    </Pressable>
  );
});

/**
 * A month as six rows of seven day buttons, the week starting on Monday. Today has a ring, the chosen day a filled lagoon
 * circle, the days of the neighbouring months are muted, and a day with marks shows up to three dots. Swiping sideways and
 * the chevrons in the header change the month: the new month slides in over 200 ms (it only fades under Reduce Motion).
 *
 * Each day is announced as its long date, then its number of items, then "selected" ("Sunday, 22 November 2026, 2 items,
 * selected"), and today is spoken as the value "Today". The grid keeps 44 pt cells at the largest text size; the numerals
 * scale up to the theme's limit.
 *
 * It is controlled by `selected` and `onSelect`, and by `month` and `onMonthChange` when the screen needs the month (to load
 * its marks); without `month` it keeps the month itself.
 */
export const MonthGrid = forwardRef<MonthGridHandle, MonthGridProps>(function MonthGrid(
  { month, selected = null, onSelect, onMonthChange, marks, minDate, maxDate, onDropOnDay, highlightDay = null, weekStartsOn = 1, today, style, testID },
  ref,
) {
  const theme = useTheme();
  const { color, reduceMotion } = theme;

  const todayText = today ?? todayYmd();
  const selectedText = selected ? toYmd(selected) : '';
  const lowest = minDate ? toYmd(minDate) : '';
  const highest = maxDate ? toYmd(maxDate) : '';

  const [kept, setKept] = useState<Shown>(
    () => parseMonth(month) ?? parseMonth(selectedText || undefined) ?? (parseMonth(todayText) as Shown),
  );
  const shown = parseMonth(month) ?? kept;
  const key = shown.y * 12 + shown.m;

  const goTo = useCallback(
    (next: Shown) => {
      if (parseMonth(month) === null) setKept(next);
      onMonthChange?.(firstOf(next));
    },
    [month, onMonthChange],
  );

  const step = useCallback(
    (by: number): boolean => {
      const target = reach(shown, by, lowest, highest);
      if (!target) return false;
      goTo(target);
      return true;
    },
    [shown, lowest, highest, goTo],
  );
  const canPrevious = reach(shown, -1, lowest, highest) !== null;
  const canNext = reach(shown, 1, lowest, highest) !== null;

  // The slide. The shared values are set before the first paint of the new month, so it never shows at rest first.
  const progress = useSharedValue(1);
  const offset = useSharedValue(0);
  const lastKey = useRef(key);
  useLayoutEffect(() => {
    if (lastKey.current === key) return;
    const direction = key > lastKey.current ? 1 : -1;
    lastKey.current = key;
    const timing = { duration: duration.fade, easing: easing.ease, reduceMotion: ReduceMotion.Never };
    progress.value = 0;
    progress.value = withTiming(1, timing);
    if (!reduceMotion) {
      offset.value = direction * SLIDE;
      offset.value = withTiming(0, timing);
    }
  }, [key, reduceMotion, progress, offset]);
  const slide = useAnimatedStyle(() => ({ opacity: progress.value, transform: [{ translateX: offset.value }] }));

  // A screen reader hears the new month when it changes, not when the grid first appears.
  const title = formatMonth({ y: shown.y, m: shown.m, d: 1 });
  const spoken = useRef(title);
  useEffect(() => {
    if (spoken.current === title) return;
    spoken.current = title;
    AccessibilityInfo.announceForAccessibility(title);
  }, [title]);

  const rows = useMemo(() => monthMatrix(shown.y, shown.m, weekStartsOn), [shown.y, shown.m, weekStartsOn]);
  const letters = useMemo(() => weekdayLetters(weekStartsOn), [weekStartsOn]);

  const outOfRange = useCallback(
    (day: string) => Boolean((lowest && compareDays(day, lowest) < 0) || (highest && compareDays(day, highest) > 0)),
    [lowest, highest],
  );

  const press = useCallback(
    (cell: MonthCell) => {
      void haptic('selection');
      onSelect?.(cell.ymd);
      if (!cell.inMonth) goTo({ y: cell.y, m: cell.m });
    },
    [onSelect, goTo],
  );

  // Swiping. The gesture's worklet hands the result to the JavaScript thread through one stable function.
  const swiped = useRef((_direction: number) => {});
  useEffect(() => {
    swiped.current = (direction: number) => {
      if (step(direction)) void haptic('selection');
    };
  });
  const onSwipe = useCallback((direction: number) => swiped.current(direction), []);
  const swipe = useMemo(
    () =>
      Gesture.Pan()
        .withTestId('month-grid-swipe')
        .activeOffsetX([-SWIPE_ACTIVATE, SWIPE_ACTIVATE])
        .failOffsetY([-SWIPE_FAIL, SWIPE_FAIL])
        .onEnd((event) => {
          if (Math.abs(event.translationX) >= SWIPE_DISTANCE || Math.abs(event.velocityX) >= SWIPE_VELOCITY) {
            scheduleOnRN(onSwipe, event.translationX < 0 ? 1 : -1);
          }
        }),
    [onSwipe],
  );

  // Where the days are on screen, for a drag that moves an item between days.
  const [width, setWidth] = useState(WIDTH_BEFORE_LAYOUT);
  const daysRef = useRef<View>(null);
  const frame = useRef<DayRect | null>(null);
  const measure = useCallback(
    () =>
      new Promise<void>((resolve) => {
        const node = daysRef.current;
        if (!node || typeof node.measureInWindow !== 'function') {
          resolve();
          return;
        }
        node.measureInWindow((x, y, w, h) => {
          frame.current = { x, y, width: w, height: h };
          resolve();
        });
      }),
    [],
  );
  const onLayout = (event: LayoutChangeEvent) => {
    setWidth(event.nativeEvent.layout.width);
    void measure();
  };

  const place = useCallback(
    (day: string): DayRect | null => {
      const box = frame.current;
      if (!box) return null;
      for (let r = 0; r < rows.length; r += 1) {
        const c = rows[r].findIndex((cell) => cell.ymd === day);
        if (c >= 0) {
          const w = box.width / 7;
          return { x: box.x + c * w, y: box.y + r * DAY_SIZE, width: w, height: DAY_SIZE };
        }
      }
      return null;
    },
    [rows],
  );
  const dayAt = useCallback(
    (x: number, y: number): string | null => {
      const box = frame.current;
      if (!box || x < box.x || y < box.y || x >= box.x + box.width || y >= box.y + WEEKS * DAY_SIZE) return null;
      const c = Math.min(6, Math.floor((x - box.x) / (box.width / 7)));
      const r = Math.min(WEEKS - 1, Math.floor((y - box.y) / DAY_SIZE));
      return rows[r]?.[c]?.ymd ?? null;
    },
    [rows],
  );
  useImperativeHandle(
    ref,
    () => ({
      measureDay: place,
      dayAt,
      drop(x, y) {
        const day = dayAt(x, y);
        if (day === null || outOfRange(day)) return null;
        onDropOnDay?.(day);
        return day;
      },
      refreshFrame: measure,
    }),
    [place, dayAt, measure, outOfRange, onDropOnDay],
  );

  const cellWidth = width / 7;
  const size = Math.min(DAY_SIZE, Math.max(0, cellWidth));

  return (
    <View testID={testID ?? 'month-grid'} style={style}>
      <View style={styles.header}>
        <Text role="section" tone="lagoon" accessibilityRole="header" style={styles.title} testID="month-grid-title">
          {title}
        </Text>
        <PressableScale
          accessibilityLabel="Previous month"
          disabled={!canPrevious}
          onPress={() => step(-1)}
          style={[styles.chevron, { backgroundColor: color.fill }]}
          testID="month-grid-previous"
        >
          <Icon name="chev-l" size={22} color={canPrevious ? color.lagoon : color.disabledIcon} strokeWidth="strong" />
        </PressableScale>
        <PressableScale
          accessibilityLabel="Next month"
          disabled={!canNext}
          onPress={() => step(1)}
          style={[styles.chevron, { backgroundColor: color.fill }]}
          testID="month-grid-next"
        >
          <Icon name="chev-r" size={22} color={canNext ? color.lagoon : color.disabledIcon} strokeWidth="strong" />
        </PressableScale>
      </View>

      <View style={styles.week} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {letters.map((letter, index) => (
          <View key={index} style={styles.weekday}>
            <Text role="caption" tone="muted">
              {letter}
            </Text>
          </View>
        ))}
      </View>

      <GestureDetector gesture={swipe}>
        <View ref={daysRef} collapsable={false} onLayout={onLayout}>
          <Animated.View testID="month-grid-days" style={slide}>
            {rows.map((row, r) => (
              <View key={r} style={styles.row}>
                {row.map((cell) => (
                  <DayCell
                    key={cell.ymd}
                    cell={cell}
                    size={size}
                    selected={cell.ymd === selectedText}
                    today={cell.ymd === todayText}
                    highlighted={cell.ymd === highlightDay}
                    disabled={outOfRange(cell.ymd)}
                    mark={marks?.[cell.ymd]}
                    onPress={press}
                  />
                ))}
              </View>
            ))}
          </Animated.View>
        </View>
      </GestureDetector>
    </View>
  );
});

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: DAY_SIZE, marginBottom: 4 },
  title: { flex: 1, flexShrink: 1 },
  chevron: { width: DAY_SIZE, height: DAY_SIZE, borderRadius: DAY_SIZE / 2, alignItems: 'center', justifyContent: 'center' },
  week: { flexDirection: 'row', marginBottom: 2 },
  weekday: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 24 },
  row: { flexDirection: 'row' },
  cell: { flex: 1, height: DAY_SIZE, alignItems: 'center', justifyContent: 'center' },
  circle: { alignItems: 'center', justifyContent: 'center' },
  numeral: { textAlign: 'center' },
  numeralWithDots: { marginTop: -4 },
  dots: { position: 'absolute', bottom: DOT_BOTTOM, flexDirection: 'row', gap: DOT_GAP },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2 },
});
