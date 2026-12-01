import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { MonthGrid, type DayMark } from './MonthGrid';
import { PickerField, PickerFooter, PickerSurface, focusView, useInSheet, type PickerFieldHandle } from './PickerField';
import { clampYmd, compareDays, formatDate, todayYmd, ymd as toYmd } from './mvt';

export interface DateFieldProps {
  /** The date, "YYYY-MM-DD". Empty, null or undefined for no date. An ISO text is read as its Maldives day. */
  value?: string | null;
  /** The new date, "YYYY-MM-DD", or "" after "Clear". It is the `onChange` of react-hook-form's `field` as it is. */
  onChange: (value: string) => void;
  /** Called when the picker closes, however it closes. It is react-hook-form's `field.onBlur`. */
  onBlur?: () => void;
  /** A caps label above the box. */
  label?: string;
  /** Shown in muted ink while there is no date. Default "Select date". */
  placeholder?: string;
  /** What is wrong, in a sentence. */
  error?: string;
  /** Help under the box. */
  hint?: string;
  disabled?: boolean;
  /** Keeps the line under the box when it has no hint and no error. Default true. */
  reserveHint?: boolean;
  /** The earliest date that can be chosen, "YYYY-MM-DD". */
  minDate?: string;
  /** The latest date that can be chosen. */
  maxDate?: string;
  /** Adds a "Clear" link to the picker, for a date that may be left empty. */
  clearable?: boolean;
  /** The sheet's title. Default: the label, else "Choose a date". */
  title?: string;
  /** Dots under days in the picker, as in `MonthGrid`. */
  marks?: Record<string, DayMark>;
  /** 0 for Sunday to 6 for Saturday. Default 1, Monday. */
  weekStartsOn?: number;
  /** What today is, "YYYY-MM-DD". Default: today in Maldives. */
  today?: string;
  /** What a screen reader says instead of the label and the date. */
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  /** react-hook-form passes its field's name through a spread; it is not used. */
  name?: string;
}

/**
 * A date field: it looks and behaves like `Field` (label, value, hint, error, disabled) and opens a sheet with a `MonthGrid`,
 * a "Today" link and a "Done" button. The value is "YYYY-MM-DD".
 *
 * The sheet holds a draft: a day pressed in the grid is only kept when "Done" is pressed, and closing the sheet any other way
 * leaves the value as it was. Days before `minDate` and after `maxDate` cannot be chosen.
 *
 * It works with react-hook-form without an adapter:
 *
 *   <Controller control={control} name="startDate" render={({ field, fieldState }) => (
 *     <DateField {...field} label="Start date" error={fieldState.error?.message} />
 *   )} />
 */
export const DateField = forwardRef<PickerFieldHandle, DateFieldProps>(function DateField(
  {
    value,
    onChange,
    onBlur,
    label,
    placeholder = 'Select date',
    error,
    hint,
    disabled = false,
    reserveHint,
    minDate,
    maxDate,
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
  const [draft, setDraft] = useState<string | null>(null);
  const [month, setMonth] = useState<string>('');

  const current = value ? toYmd(value) : '';
  const todayText = today ?? todayYmd();
  const lowest = minDate ? toYmd(minDate) : '';
  const highest = maxDate ? toYmd(maxDate) : '';
  const todayAllowed = !((lowest && compareDays(todayText, lowest) < 0) || (highest && compareDays(todayText, highest) > 0));
  // What the box shows: the date, or the text as given when it is not a date (so a bad value is never hidden).
  const valueText = current ? formatDate(current) : value ? String(value) : '';

  const show = useCallback(() => {
    if (disabled) return;
    setDraft(current || null);
    // Open on the month of the date, or of today; brought into the range so a day can always be chosen at once.
    setMonth(clampYmd(current || todayText, lowest, highest));
    setOpen(true);
  }, [disabled, current, todayText, lowest, highest]);

  const close = useCallback(() => {
    setOpen(false);
    onBlur?.();
  }, [onBlur]);

  useImperativeHandle(ref, () => ({ focus: () => focusView(boxRef.current), open: show, close: () => setOpen(false) }), [show]);

  // A field that becomes disabled while its sheet is open takes the sheet away.
  useEffect(() => {
    if (disabled && open) setOpen(false);
  }, [disabled, open]);

  const done = () => {
    if (draft && draft !== current) onChange(draft);
    close();
  };

  const clear = () => {
    onChange('');
    close();
  };

  const pickToday = () => {
    setDraft(todayText);
    setMonth(todayText);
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
        testID={testID ?? 'date-field'}
      />
      <PickerSurface visible={open} onClose={close} title={title ?? label ?? 'Choose a date'} opener={boxRef} inline={inSheet} testID="date-field">
        <View testID="date-field-sheet">
          <MonthGrid
            month={month}
            onMonthChange={setMonth}
            selected={draft}
            onSelect={setDraft}
            minDate={minDate}
            maxDate={maxDate}
            marks={marks}
            weekStartsOn={weekStartsOn}
            today={todayText}
          />
          <PickerFooter
            actions={[
              { label: 'Today', onPress: pickToday, disabled: !todayAllowed },
              ...(clearable ? [{ label: 'Clear', onPress: clear }] : []),
            ]}
            onDone={done}
          />
        </View>
      </PickerSurface>
    </>
  );
});
