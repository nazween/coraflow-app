import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Text } from '@/ui';

import { MonthGrid, type DayMark } from './MonthGrid';
import { PickerField, PickerFooter, PickerSurface, focusView, useInSheet, type PickerFieldHandle } from './PickerField';
import { combineIso, formatDateTime, fromEpochMs, timeText, toEpochMs, toIso, toMvt, todayYmd, ymd as toYmd } from './mvt';
import { clampTime, currentTime } from './timeMath';
import { TimeWheel } from './TimeWheel';

export interface DateTimeFieldProps {
  /** The moment, an ISO 8601 text with the Maldives offset, "2026-11-22T14:05:00+05:00". Empty, null or undefined for none. */
  value?: string | null;
  /** The new moment, always with "+05:00", or "" after "Clear". It is the `onChange` of react-hook-form's `field` as it is. */
  onChange: (value: string) => void;
  /** Called when the picker closes, however it closes. It is react-hook-form's `field.onBlur`. */
  onBlur?: () => void;
  /** A caps label above the box. */
  label?: string;
  /** Shown in muted ink while there is no value. Default "Select date and time". */
  placeholder?: string;
  /** What is wrong, in a sentence. */
  error?: string;
  /** Help under the box. */
  hint?: string;
  disabled?: boolean;
  /** Keeps the line under the box when it has no hint and no error. Default true. */
  reserveHint?: boolean;
  /**
   * The earliest moment that can be chosen: an ISO text ("now", a start time) or a "YYYY-MM-DD" date (from the start of that
   * day). Earlier days cannot be chosen, and an earlier time snaps to it.
   */
  minDate?: string;
  /** The latest moment that can be chosen: an ISO text or a "YYYY-MM-DD" date (to the end of that day). */
  maxDate?: string;
  /** The minutes column goes up in steps of this many minutes. Default 5. */
  minuteStep?: number;
  /** Adds a "Clear" link to the picker, for a moment that may be left empty. */
  clearable?: boolean;
  /** The sheet's title. Default: the label, else "Choose a date and time". */
  title?: string;
  /** Dots under days in the picker, as in `MonthGrid`. */
  marks?: Record<string, DayMark>;
  /** 0 for Sunday to 6 for Saturday. Default 1, Monday. */
  weekStartsOn?: number;
  /** What today is, "YYYY-MM-DD". Default: today in Maldives. */
  today?: string;
  /** What a screen reader says instead of the label and the value. */
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  /** react-hook-form passes its field's name through a spread; it is not used. */
  name?: string;
}

interface Draft {
  /** "YYYY-MM-DD" */
  day: string;
  hh: number;
  mm: number;
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

const MINUTE = 60_000;

/**
 * A bound as epoch milliseconds, on a whole minute (the picker has no seconds): a date alone is the start of its day for an
 * earliest and its last minute for a latest. An earliest with seconds goes up to the next minute and a latest down to its own,
 * so a time clamped to the bound is never outside it ("14:22:33" as an earliest gives 14:23, not 14:22).
 */
function boundOf(text: string | undefined, edge: 'earliest' | 'latest'): number | null {
  if (!text) return null;
  const parts = toMvt(text);
  if (!parts) return null;
  if (DATE_ONLY.test(text.trim())) return toEpochMs({ y: parts.y, m: parts.m, d: parts.d, hh: edge === 'latest' ? 23 : 0, mm: edge === 'latest' ? 59 : 0 });
  const exact = toEpochMs(parts);
  return edge === 'earliest' ? Math.ceil(exact / MINUTE) * MINUTE : Math.floor(exact / MINUTE) * MINUTE;
}

function draftOf(epoch: number): Draft {
  const p = fromEpochMs(epoch) as NonNullable<ReturnType<typeof fromEpochMs>>;
  return { day: toYmd(p), hh: p.hh, mm: p.mm };
}

function epochOf(draft: Draft): number {
  const p = toMvt(draft.day) as NonNullable<ReturnType<typeof toMvt>>;
  return toEpochMs({ y: p.y, m: p.m, d: p.d, hh: draft.hh, mm: draft.mm });
}

/**
 * A date-and-time field: it looks and behaves like `Field` and opens one sheet with a `MonthGrid` and a `TimeWheel` under it,
 * a "Now" link and a "Done" button. The value is an ISO text with the Maldives offset: "2026-11-22T14:05:00+05:00". Any ISO
 * text is accepted as the value and shown in Maldives time.
 *
 * The sheet holds a draft that is only kept when "Done" is pressed. A moment before `minDate` or after `maxDate` snaps to
 * it: pressing an earlier day moves to the earliest moment, and so does scrolling to an earlier time on the earliest day. A time
 * typed in "Type it" mode is never clamped: one outside the bounds is refused with a line that says why, and "Done" waits.
 *
 * It works with react-hook-form without an adapter:
 *
 *   <Controller control={control} name="leavesAt" render={({ field, fieldState }) => (
 *     <DateTimeField {...field} label="Leaving" minDate={toIso(nowMvt())} error={fieldState.error?.message} />
 *   )} />
 */
export const DateTimeField = forwardRef<PickerFieldHandle, DateTimeFieldProps>(function DateTimeField(
  {
    value,
    onChange,
    onBlur,
    label,
    placeholder = 'Select date and time',
    error,
    hint,
    disabled = false,
    reserveHint,
    minDate,
    maxDate,
    minuteStep = 5,
    clearable = false,
    title,
    marks,
    weekStartsOn,
    today,
    accessibilityLabel,
    style,
    testID,
  },
  ref,
) {
  const boxRef = useRef<View>(null);
  // Inside a sheet the picker opens in place under the box: a second sheet would close the one the field sits in.
  const inSheet = useInSheet();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>({ day: '', hh: 9, mm: 0 });
  const [month, setMonth] = useState('');
  const [valid, setValid] = useState(true);

  const parsed = value ? toMvt(value) : null;
  const current = parsed ? toIso(parsed) : '';
  const todayText = today ?? todayYmd();
  const earliest = boundOf(minDate, 'earliest');
  const latest = boundOf(maxDate, 'latest');
  const valueText = parsed ? formatDateTime(parsed) : value ? String(value) : '';

  /** Keeps a draft inside the earliest and latest moment. */
  const clamp = (next: Draft): Draft => {
    const at = epochOf(next);
    if (earliest !== null && at < earliest) return draftOf(earliest);
    if (latest !== null && at > latest) return draftOf(latest);
    return next;
  };

  // The earliest and latest time of day on the draft's day, for the typed time. The columns are kept inside by `clamp`.
  const earliestDraft = earliest !== null ? draftOf(earliest) : null;
  const latestDraft = latest !== null ? draftOf(latest) : null;
  const dayMin = earliestDraft && earliestDraft.day === draft.day ? { hh: earliestDraft.hh, mm: earliestDraft.mm } : null;
  const dayMax = latestDraft && latestDraft.day === draft.day ? { hh: latestDraft.hh, mm: latestDraft.mm } : null;

  /** Now, on the minute step, inside the bounds. */
  const rightNow = (): Draft => {
    const time = clampTime(currentTime(minuteStep));
    return clamp({ day: todayYmd(), hh: time.hh, mm: time.mm });
  };

  const show = () => {
    if (disabled) return;
    const start = parsed ? { day: toYmd(parsed), hh: parsed.hh, mm: parsed.mm } : rightNow();
    const next = clamp(start);
    setDraft(next);
    setMonth(next.day);
    setValid(true);
    setOpen(true);
  };

  const close = () => {
    setOpen(false);
    onBlur?.();
  };

  useImperativeHandle(ref, () => ({ focus: () => focusView(boxRef.current), open: show, close: () => setOpen(false) }));

  useEffect(() => {
    if (disabled && open) setOpen(false);
  }, [disabled, open]);

  const done = () => {
    const next = valid && draft.day ? combineIso(draft.day, timeText(draft.hh, draft.mm)) : null;
    if (next && next !== current) onChange(next);
    close();
  };

  const clear = () => {
    onChange('');
    close();
  };

  const pickNow = () => {
    const next = rightNow();
    setDraft(next);
    setMonth(next.day);
  };

  return (
    <>
      <PickerField
        ref={boxRef}
        label={label}
        valueText={valueText}
        placeholder={placeholder}
        icon="cal"
        error={error}
        hint={hint}
        disabled={disabled}
        reserveHint={reserveHint}
        open={open}
        onPress={inSheet && open ? close : show}
        accessibilityLabel={accessibilityLabel}
        style={style}
        testID={testID ?? 'datetime-field'}
      />
      <PickerSurface visible={open} onClose={close} title={title ?? label ?? 'Choose a date and time'} opener={boxRef} inline={inSheet} testID="datetime-field">
        <View testID="datetime-field-sheet">
          <MonthGrid
            month={month}
            onMonthChange={setMonth}
            selected={draft.day || null}
            onSelect={(day) => setDraft((now) => clamp({ ...now, day }))}
            minDate={minDate}
            maxDate={maxDate}
            marks={marks}
            weekStartsOn={weekStartsOn}
            today={todayText}
          />
          <Text
            role="callout"
            tone="muted"
            tabular
            style={{ textAlign: 'center', marginTop: 8 }}
            accessibilityLiveRegion="polite"
            testID="datetime-field-preview"
          >
            {formatDateTime(combineIso(draft.day, timeText(draft.hh, draft.mm)))}
          </Text>
          <TimeWheel
            hh={draft.hh}
            mm={draft.mm}
            rows={3}
            minuteStep={minuteStep}
            min={dayMin}
            max={dayMax}
            onChange={(time) => setDraft((now) => clamp({ ...now, hh: time.hh, mm: time.mm }))}
            onValidityChange={setValid}
          />
          <PickerFooter
            actions={[{ label: 'Now', onPress: pickNow }, ...(clearable ? [{ label: 'Clear', onPress: clear }] : [])]}
            onDone={done}
            doneDisabled={!valid}
          />
        </View>
      </PickerSurface>
    </>
  );
});
