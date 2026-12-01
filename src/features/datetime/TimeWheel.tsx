import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  type AccessibilityActionEvent,
  type ListRenderItemInfo,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
// The gesture handler's list, not React Native's: inside a sheet the drag that scrolls a column must win over the drag that
// moves the sheet, and only a list the gesture handler knows can take part in that.
import { FlatList } from 'react-native-gesture-handler';

import { Field, LinkButton, Text, haptic, useTheme } from '@/ui';

/** Every row of a column is this high, so the list can snap to it and find any row without measuring. */
export const WHEEL_ITEM = 44;

export interface WheelTime {
  hh: number;
  mm: number;
}

export interface TimeWheelProps {
  /** The hour, 0 to 23. */
  hh: number;
  /** The minute, 0 to 59. The minutes column shows the nearest step; the real minute is kept until the column is moved. */
  mm: number;
  /** A new time: after a column stopped on another row, or after a valid time was typed. */
  onChange: (time: WheelTime) => void;
  /** The minutes column goes up in steps of this many minutes. Default 5. */
  minuteStep?: number;
  /** How many rows each column shows, 3 or 5 (the one in the middle is chosen). Default 5. */
  rows?: 3 | 5;
  /**
   * The earliest and latest time that may be chosen. In "Type it" mode a typed time outside them is not sent to `onChange`: the
   * boxes keep what was typed, an error line says why, and the validity is false until the time is inside again. The parent
   * should still keep its own time inside them (the columns are not limited).
   */
  min?: WheelTime | null;
  max?: WheelTime | null;
  /** Tells whether what is typed in "Type it" mode is a real time inside `min` and `max`. Always true in the wheel mode. */
  onValidityChange?: (valid: boolean) => void;
  testID?: string;
}

const HOURS = Array.from({ length: 24 }, (_, i) => i);

/** A number of one or two digits as two: 7 is "07". */
function two(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function minutesFor(step: number): number[] {
  const safe = Number.isInteger(step) && step >= 1 && step <= 30 ? step : 5;
  return Array.from({ length: Math.ceil(60 / safe) }, (_, i) => i * safe);
}

interface WheelColumnProps {
  label: string;
  values: readonly number[];
  index: number;
  onIndex: (index: number) => void;
  rows: number;
  testID: string;
}

/**
 * One scrolling column: rows of 44 pt that snap, a haptic tick for every row the selection band passes, and the adjustable
 * role for a screen reader (swipe up and down to step). The list is controlled by `index`: whatever the parent decides, for
 * instance after clamping to an earliest time, the column scrolls to.
 */
function WheelColumn({ label, values, index, onIndex, rows, testID }: WheelColumnProps) {
  const { reduceMotion } = useTheme();
  const listRef = useRef<FlatList<number>>(null);
  const live = useRef(index);
  // Where the list is, as far as it has said: unknown until its first scroll event, so the first effect always positions it.
  const offset = useRef(-1);
  const ready = useRef(false);
  const [settled, setSettled] = useState(0);
  const pad = ((rows - 1) / 2) * WHEEL_ITEM;
  const last = values.length - 1;

  const nearest = useCallback((y: number) => Math.min(last, Math.max(0, Math.round(y / WHEEL_ITEM))), [last]);

  // Put the column where the parent says, now at the start and with a glide afterwards. A column that has just stopped is
  // checked again, because the parent may have kept its old value (clamped) and the finger left the column somewhere else.
  useEffect(() => {
    const target = index * WHEEL_ITEM;
    live.current = index;
    if (Math.abs(offset.current - target) < 1) return;
    listRef.current?.scrollToOffset({ offset: target, animated: ready.current && !reduceMotion });
  }, [index, settled, reduceMotion]);
  useEffect(() => {
    ready.current = true;
  }, []);

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = event.nativeEvent.contentOffset.y;
    offset.current = y;
    const row = nearest(y);
    if (row !== live.current) {
      live.current = row;
      if (ready.current) void haptic('selection');
    }
  };

  const finish = (y: number) => {
    offset.current = y;
    const row = nearest(y);
    live.current = row;
    if (row !== index) onIndex(row);
    setSettled((n) => n + 1);
  };

  const step = (by: number) => {
    const next = Math.min(last, Math.max(0, index + by));
    if (next === index) return;
    void haptic('selection');
    onIndex(next);
  };

  const onAction = (event: AccessibilityActionEvent) => {
    if (event.nativeEvent.actionName === 'increment') step(1);
    else if (event.nativeEvent.actionName === 'decrement') step(-1);
  };

  const render = useCallback(
    ({ item }: ListRenderItemInfo<number>) => (
      <View style={styles.item}>
        <Text role="title2" tone="lagoon" tabular style={styles.itemText}>
          {two(item)}
        </Text>
      </View>
    ),
    [],
  );

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: two(values[Math.min(last, Math.max(0, index))]) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={onAction}
      style={styles.column}
    >
      <FlatList
        ref={listRef}
        testID={`${testID}-list`}
        data={values as number[]}
        keyExtractor={(value) => String(value)}
        renderItem={render}
        getItemLayout={(_, i) => ({ length: WHEEL_ITEM, offset: WHEEL_ITEM * i, index: i })}
        initialScrollIndex={index}
        initialNumToRender={values.length}
        windowSize={5}
        snapToInterval={WHEEL_ITEM}
        decelerationRate="fast"
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled
        scrollEventThrottle={16}
        onScroll={onScroll}
        onMomentumScrollEnd={(event) => finish(event.nativeEvent.contentOffset.y)}
        onScrollEndDrag={(event) => {
          // A finger lifted with no speed stops at once and sends no momentum events.
          if (Math.abs(event.nativeEvent.velocity?.y ?? 0) < 0.05) finish(event.nativeEvent.contentOffset.y);
        }}
        contentContainerStyle={{ paddingVertical: pad }}
        style={{ height: rows * WHEEL_ITEM }}
      />
    </View>
  );
}

const minutesOf = (t: WheelTime) => t.hh * 60 + t.mm;

/** Why a typed time cannot be chosen, or null when it can. */
function outsideRange(time: WheelTime, min?: WheelTime | null, max?: WheelTime | null): string | null {
  if (min && minutesOf(time) < minutesOf(min)) return `Not before ${two(min.hh)}:${two(min.mm)}.`;
  if (max && minutesOf(time) > minutesOf(max)) return `Not after ${two(max.hh)}:${two(max.mm)}.`;
  return null;
}

function digits(text: string): string {
  return text.replace(/\D/g, '').slice(0, 2);
}

/**
 * Hours (00 to 23) and minutes (in steps of 5) as two scrolling columns with a band across the middle, 24-hour. A small
 * "Type it" link swaps the columns for two numeric boxes, for people who prefer typing and for Switch Control.
 *
 * It is controlled: give it `hh` and `mm`, and it tells `onChange` when a column stops on another row or a valid time is
 * typed. A minute that is not on a step (07 with steps of 5) is kept until the minutes column is moved.
 */
export function TimeWheel({ hh, mm, onChange, minuteStep = 5, rows = 5, min, max, onValidityChange, testID = 'time-wheel' }: TimeWheelProps) {
  const theme = useTheme();
  const { color } = theme;
  const minutes = useMemo(() => minutesFor(minuteStep), [minuteStep]);
  const minuteIndex = Math.min(minutes.length - 1, Math.round(mm / (minutes[1] ?? 5)));
  const [typing, setTyping] = useState(false);
  const [hourText, setHourText] = useState('');
  const [minuteTextValue, setMinuteTextValue] = useState('');

  const hourOk = hourText !== '' && Number(hourText) <= 23;
  const minuteOk = minuteTextValue !== '' && Number(minuteTextValue) <= 59;
  // What the boxes say, as a time, and whether it may be chosen. Nothing typed is ever clamped: a person typing 15 one digit at
  // a time passes through 01, and rewriting that to the earliest time would make 15 impossible to type.
  const typedHour = hourOk ? Number(hourText) : -1;
  const typedMinute = minuteOk ? Number(minuteTextValue) : -1;
  const typedTime = typedHour >= 0 && typedMinute >= 0 ? { hh: typedHour, mm: typedMinute } : null;
  const rangeError = typing && typedTime ? outsideRange(typedTime, min, max) : null;
  const valid = !typing || (typedTime !== null && rangeError === null);
  const reported = useRef(true);
  useEffect(() => {
    if (reported.current === valid) return;
    reported.current = valid;
    onValidityChange?.(valid);
  }, [valid, onValidityChange]);

  // The parent may change the time while the boxes show: "Now", or another day whose earliest time is later. A box that holds a
  // real number that is not the parent's takes the parent's; a box that holds something half typed is left alone. The person's
  // own typing never causes this, because a typed time only reaches the parent when it is allowed, and the parent keeps an
  // allowed time as it is. Done while rendering, on the change of the parent's time, as React advises for state that follows a
  // prop.
  const [seen, setSeen] = useState({ hh, mm });
  if (seen.hh !== hh || seen.mm !== mm) {
    setSeen({ hh, mm });
    if (typing) {
      if (hourOk && Number(hourText) !== hh) setHourText(two(hh));
      if (minuteOk && Number(minuteTextValue) !== mm) setMinuteTextValue(two(mm));
    }
  }

  const startTyping = () => {
    setHourText(two(hh));
    setMinuteTextValue(two(mm));
    setTyping(true);
  };

  // A typed time that is real and allowed becomes the parent's time, so "Done" always keeps the time the boxes show. Also run
  // when the bounds change under a typed time (another day in the date-and-time picker) and it becomes allowed.
  const typedHh = typedTime?.hh ?? -1;
  const typedMm = typedTime?.mm ?? -1;
  useEffect(() => {
    if (!typing || typedHh < 0 || typedMm < 0 || rangeError !== null) return;
    if (typedHh !== hh || typedMm !== mm) onChange({ hh: typedHh, mm: typedMm });
  }, [typing, typedHh, typedMm, rangeError, hh, mm, onChange]);

  if (typing) {
    return (
      <View testID={testID}>
        <View style={styles.typing}>
          <Field
            testID={`${testID}-hour`}
            label="Hour"
            value={hourText}
            onChange={(text) => {
              const next = digits(text);
              setHourText(next);
            }}
            keyboardType="number-pad"
            maxLength={2}
            selectTextOnFocus
            error={hourText !== '' && !hourOk ? 'Use 00 to 23.' : undefined}
            style={styles.typingField}
          />
          <Text role="title2" tone="lagoon" style={styles.colon}>
            :
          </Text>
          <Field
            testID={`${testID}-minute`}
            label="Minute"
            value={minuteTextValue}
            onChange={(text) => {
              const next = digits(text);
              setMinuteTextValue(next);
            }}
            keyboardType="number-pad"
            maxLength={2}
            selectTextOnFocus
            error={minuteTextValue !== '' && !minuteOk ? 'Use 00 to 59.' : undefined}
            style={styles.typingField}
          />
        </View>
        {rangeError ? (
          <Text role="caption" tone="danger" accessibilityLiveRegion="polite" style={styles.rangeError} testID={`${testID}-range-error`}>
            {rangeError}
          </Text>
        ) : null}
        <LinkButton label="Use the wheel" size="sm" onPress={() => setTyping(false)} style={styles.toggle} testID={`${testID}-toggle`} />
      </View>
    );
  }

  return (
    <View testID={testID}>
      <View style={[styles.wheel, { height: rows * WHEEL_ITEM }]}>
        <View
          testID={`${testID}-band`}
          pointerEvents="none"
          style={[styles.band, { top: ((rows - 1) / 2) * WHEEL_ITEM, backgroundColor: color.fill, borderRadius: theme.radius.seg }]}
        />
        <WheelColumn
          testID={`${testID}-hours`}
          label="Hours"
          values={HOURS}
          index={hh}
          rows={rows}
          onIndex={(row) => onChange({ hh: row, mm })}
        />
        <View style={styles.separator} pointerEvents="none">
          <Text role="title2" tone="lagoon">
            :
          </Text>
        </View>
        <WheelColumn
          testID={`${testID}-minutes`}
          label="Minutes"
          values={minutes}
          index={minuteIndex}
          rows={rows}
          // The minute only changes when the column is moved to another row: the nearest row of an odd minute is not a move.
          onIndex={(row) => onChange({ hh, mm: minutes[row] })}
        />
      </View>
      <LinkButton label="Type it" size="sm" onPress={startTyping} style={styles.toggle} testID={`${testID}-toggle`} />
    </View>
  );
}

const styles = StyleSheet.create({
  wheel: { flexDirection: 'row', alignItems: 'stretch' },
  band: { position: 'absolute', left: 0, right: 0, height: WHEEL_ITEM },
  column: { flex: 1 },
  item: { height: WHEEL_ITEM, alignItems: 'center', justifyContent: 'center' },
  itemText: { textAlign: 'center' },
  separator: { width: 16, alignItems: 'center', justifyContent: 'center' },
  toggle: { alignSelf: 'center', marginTop: 4 },
  typing: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  typingField: { flex: 1 },
  colon: { marginTop: 36 },
  rangeError: { textAlign: 'center' },
});
