import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Text } from '@/ui';

import { PickerField, PickerFooter, PickerSurface, focusView, useInSheet, type PickerFieldHandle } from './PickerField';
import { parseTime, timeText } from './mvt';
import { clampTime, currentTime } from './timeMath';
import { TimeWheel, type WheelTime } from './TimeWheel';

export interface TimeFieldProps {
  /** The time, "HH:MM" (24-hour). Empty, null or undefined for no time. "HH:MM:SS" is read without its seconds. */
  value?: string | null;
  /** The new time, "HH:MM", or "" after "Clear". It is the `onChange` of react-hook-form's `field` as it is. */
  onChange: (value: string) => void;
  /** Called when the picker closes, however it closes. It is react-hook-form's `field.onBlur`. */
  onBlur?: () => void;
  /** A caps label above the box. */
  label?: string;
  /** Shown in muted ink while there is no time. Default "Select time". */
  placeholder?: string;
  /** What is wrong, in a sentence. */
  error?: string;
  /** Help under the box. */
  hint?: string;
  disabled?: boolean;
  /** Keeps the line under the box when it has no hint and no error. Default true. */
  reserveHint?: boolean;
  /** The earliest time that can be chosen, "HH:MM". A column moved before it snaps to it; a typed time before it is refused. */
  minTime?: string;
  /** The latest time that can be chosen, "HH:MM". A column moved after it snaps to it; a typed time after it is refused. */
  maxTime?: string;
  /** The minutes column goes up in steps of this many minutes. Default 5. */
  minuteStep?: number;
  /** Adds a "Clear" link to the picker, for a time that may be left empty. */
  clearable?: boolean;
  /** The sheet's title. Default: the label, else "Choose a time". */
  title?: string;
  /** What a screen reader says instead of the label and the time. */
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  /** react-hook-form passes its field's name through a spread; it is not used. */
  name?: string;
}

/**
 * A time field: it looks and behaves like `Field` (label, value, hint, error, disabled) and opens a sheet with a `TimeWheel`
 * (hours 00 to 23 and minutes in steps of 5 as two scrolling columns, or "Type it" for two numeric boxes), a "Now" link and a
 * "Done" button. The value is "HH:MM", 24-hour.
 *
 * The sheet holds a draft that is only kept when "Done" is pressed; closing the sheet any other way leaves the value as it
 * was. A column moved before `minTime` or after `maxTime` snaps back to it; in "Type it" mode such a time is not clamped but
 * refused, with a line that says why, and "Done" waits until the typed time is allowed.
 *
 * It works with react-hook-form without an adapter:
 *
 *   <Controller control={control} name="pickup" render={({ field, fieldState }) => (
 *     <TimeField {...field} label="Pick-up time" error={fieldState.error?.message} />
 *   )} />
 */
export const TimeField = forwardRef<PickerFieldHandle, TimeFieldProps>(function TimeField(
  {
    value,
    onChange,
    onBlur,
    label,
    placeholder = 'Select time',
    error,
    hint,
    disabled = false,
    reserveHint,
    minTime,
    maxTime,
    minuteStep = 5,
    clearable = false,
    title,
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
  const [draft, setDraft] = useState<WheelTime>({ hh: 9, mm: 0 });
  const [valid, setValid] = useState(true);

  const parsed = value ? parseTime(value) : null;
  const current = parsed ? timeText(parsed.hh, parsed.mm) : '';
  const earliest = minTime ? parseTime(minTime) : null;
  const latest = maxTime ? parseTime(maxTime) : null;
  const valueText = current || (value ? String(value) : '');
  const nowAllowed = clampTime(currentTime(minuteStep), earliest, latest);

  const show = () => {
    if (disabled) return;
    setDraft(clampTime(parsed ?? currentTime(minuteStep), earliest, latest));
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
    const next = timeText(draft.hh, draft.mm);
    if (valid && next !== current) onChange(next);
    close();
  };

  const clear = () => {
    onChange('');
    close();
  };

  return (
    <>
      <PickerField
        ref={boxRef}
        label={label}
        valueText={valueText}
        placeholder={placeholder}
        icon="clock"
        error={error}
        hint={hint}
        disabled={disabled}
        reserveHint={reserveHint}
        open={open}
        onPress={inSheet && open ? close : show}
        accessibilityLabel={accessibilityLabel}
        style={style}
        testID={testID ?? 'time-field'}
      />
      <PickerSurface visible={open} onClose={close} title={title ?? label ?? 'Choose a time'} opener={boxRef} inline={inSheet} testID="time-field">
        <View testID="time-field-sheet">
          <Text role="numeralL" tone="lagoon" tabular style={{ textAlign: 'center' }} accessibilityLiveRegion="polite" testID="time-field-preview">
            {timeText(draft.hh, draft.mm)}
          </Text>
          <TimeWheel
            hh={draft.hh}
            mm={draft.mm}
            minuteStep={minuteStep}
            min={earliest}
            max={latest}
            onChange={(time) => setDraft(clampTime(time, earliest, latest))}
            onValidityChange={setValid}
          />
          <PickerFooter
            actions={[{ label: 'Now', onPress: () => setDraft(nowAllowed) }, ...(clearable ? [{ label: 'Clear', onPress: clear }] : [])]}
            onDone={done}
            doneDisabled={!valid}
          />
        </View>
      </PickerSurface>
    </>
  );
});
