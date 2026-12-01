import React, { useImperativeHandle, useRef, useState } from 'react';
import { View } from 'react-native';

import { TimeField } from '@/features/opskit';
import { Button, ChipGroup, Field, Sheet, Text, useTheme, type SheetProps } from '@/ui';

import { dayTypeLabel, type DayTypeChoice, type SheetDay, type TimeKey } from '../../schemas';
import { dayTitle, spokenDay } from '../format';
import { OT_HOURS_MESSAGE, asHours, isOtHoursValid } from '../ot';

const GROUPS: readonly { title: string; from: TimeKey; fromLabel: string; to: TimeKey; toLabel: string }[] = [
  { title: 'Shift 01', from: 'shift1_in', fromLabel: 'In', to: 'shift1_out', toLabel: 'Out' },
  { title: 'Break', from: 'break_in', fromLabel: 'In', to: 'break_out', toLabel: 'Out' },
  { title: 'Shift 02', from: 'shift2_in', fromLabel: 'In', to: 'shift2_out', toLabel: 'Out' },
  { title: 'Overtime', from: 'ot_start', fromLabel: 'Start', to: 'ot_end', toLabel: 'End' },
];

export interface DayEditorSheetProps {
  visible: boolean;
  /** The day being edited, as the screen holds it now: the sheet shows every change at once. Null while closed. */
  row: SheetDay | null;
  dayTypes: readonly DayTypeChoice[];
  /** What the server refused in this day, by the short field name: `day_type`, `shift1_in`, `ot_hours`... */
  errors?: Readonly<Record<string, string>>;
  onClose: () => void;
  onType: (type: string) => void;
  onTime: (key: TimeKey, value: string | null) => void;
  /** Overtime hours as typed and read ("130" is "1:30"); an empty text hands the hours back to the OT start and end. */
  onOt: (hours: string) => void;
  /** The control that opened the sheet: screen reader focus goes back to it when the sheet closes. */
  opener?: SheetProps['opener'];
  testID?: string;
}

/** What the sheet asks of its content when it is closed some other way than Done. */
interface BodyHandle {
  /** Applies OT hours that were typed and not applied yet, when they are hours; drops them when they are not. */
  flush: () => void;
}

function Body({
  row,
  dayTypes,
  errors = {},
  onClose,
  onType,
  onTime,
  onOt,
  handle,
  testID = 'attendance-day-editor',
}: Omit<DayEditorSheetProps, 'visible' | 'row' | 'opener'> & { row: SheetDay; handle?: React.Ref<BodyHandle> }) {
  const { space } = useTheme();
  const work = row.type === 'work';
  // What is being typed in the OT hours box, or null while the box shows the day's own hours (so a change from elsewhere, the OT start
  // and end working the hours out again, shows in it). It is read and applied when the person leaves the box, so half a number never
  // reaches the sheet.
  const [typed, setTyped] = useState<string | null>(null);
  const [typedError, setTypedError] = useState<string | undefined>(undefined);
  const shown = typed ?? row.ot_hours ?? '';

  const commitOt = () => {
    if (typed === null) return true;
    if (!isOtHoursValid(typed)) {
      setTypedError(OT_HOURS_MESSAGE);
      return false;
    }
    setTypedError(undefined);
    setTyped(null);
    const hours = asHours(typed);
    if (hours !== (row.ot_hours ?? '')) onOt(hours);
    return true;
  };

  // Swiping the sheet down, the scrim, the close button, the screen reader's escape and Android's back close it without Done or a blur:
  // OT hours typed by then are applied too, and only text that is not hours is let go (every other control applies at once).
  useImperativeHandle(handle, () => ({
    flush: () => {
      if (!work || typed === null || !isOtHoursValid(typed)) return;
      const hours = asHours(typed);
      if (hours !== (row.ot_hours ?? '')) onOt(hours);
    },
  }));

  const done = () => {
    if (work && !commitOt()) return;
    onClose();
  };

  return (
    <View testID={testID} style={{ gap: space.lg, paddingBottom: space.md }}>
      <View style={{ gap: space.sm }}>
        <Text role="subhead" tone="muted">
          Day type
        </Text>
        <ChipGroup
          testID="attendance-day-types"
          accessibilityLabel={`Day type, ${spokenDay(row.date)}`}
          options={dayTypes.map((choice) => ({ value: choice.key, label: dayTypeLabel(choice.key, dayTypes) }))}
          value={row.type}
          onChange={onType}
        />
        {errors.day_type ? (
          <Text role="caption" tone="danger" accessibilityRole="alert">
            {errors.day_type}
          </Text>
        ) : null}
      </View>

      {work ? (
        <>
          {GROUPS.map((group) => (
            <View key={group.from} style={{ gap: space.xs }}>
              <Text role="subhead" accessibilityRole="header">
                {group.title}
              </Text>
              <View style={{ flexDirection: 'row', gap: space.md }}>
                <View style={{ flex: 1 }}>
                  <TimeField
                    testID={`attendance-time-${group.from}`}
                    label={group.fromLabel}
                    clearable
                    value={row.times[group.from]}
                    onChange={(value) => onTime(group.from, value === '' ? null : value)}
                    error={errors[group.from]}
                    accessibilityLabel={`${group.title} ${group.fromLabel.toLowerCase()}`}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <TimeField
                    testID={`attendance-time-${group.to}`}
                    label={group.toLabel}
                    clearable
                    value={row.times[group.to]}
                    onChange={(value) => onTime(group.to, value === '' ? null : value)}
                    error={errors[group.to]}
                    accessibilityLabel={`${group.title} ${group.toLabel.toLowerCase()}`}
                  />
                </View>
              </View>
            </View>
          ))}
          <Field
            testID="attendance-ot-hours"
            label="OT hours"
            value={shown}
            onChange={(text) => {
              setTyped(text);
              setTypedError(undefined);
            }}
            onBlur={() => void commitOt()}
            onSubmitEditing={() => void commitOt()}
            keyboardType="numbers-and-punctuation"
            placeholder="h:mm"
            autoCorrect={false}
            hint={row.ot_typed ? 'Typed by you. Clear it to work it out from the OT start and end.' : 'Worked out from the OT start and end. You can type your own.'}
            error={typedError ?? errors.ot_hours}
          />
        </>
      ) : (
        <Text role="subhead" tone="muted" testID="attendance-day-no-times">
          A day marked {dayTypeLabel(row.type, dayTypes)} has no times.
        </Text>
      )}

      <Button testID="attendance-day-done" label="Done" onPress={done} block />
    </View>
  );
}

/**
 * One day of the sheet in a bottom sheet: the day type as chips, then the eight times (shift 01, break, shift 02 and overtime, an in
 * and an out each) as time fields, and the overtime hours. Every change is applied to the sheet at once (and autosaved); Done closes the
 * sheet, and closing it any other way applies typed OT hours too. A day that is not work has no times, so its fields are not shown.
 */
export function DayEditorSheet({ visible, row, opener, ...rest }: DayEditorSheetProps) {
  const body = useRef<BodyHandle>(null);
  const close = () => {
    body.current?.flush();
    rest.onClose();
  };
  return (
    <Sheet
      visible={visible && row !== null}
      onClose={close}
      title={row ? dayTitle(row.date) : ''}
      subtitle={row?.edited ? 'Changed from your usual times' : undefined}
      detents={['large']}
      opener={opener}
    >
      {row ? <Body key={row.date} row={row} handle={body} {...rest} /> : null}
    </Sheet>
  );
}
