import React, { useState } from 'react';
import { AccessibilityInfo, FlatList } from 'react-native';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';

import { advance, renderWithHosts, resetAllOverlays } from '@/ui/overlays/testing';
import { SCHEMES, flat, setSystemReduceMotion } from '@/ui/primitives/testing';

import { TimeField, type TimeFieldProps } from '../TimeField';
import { clampTime, currentTime } from '../timeMath';
import { WHEEL_ITEM } from '../TimeWheel';

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(async () => {
  await act(async () => {
    resetAllOverlays();
  });
  setSystemReduceMotion(false);
  jest.restoreAllMocks();
  jest.useRealTimers();
});

function Harness({ initial = '', onChange, ...rest }: Partial<TimeFieldProps> & { initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <TimeField
      label="Pick-up time"
      value={value}
      onChange={(next) => {
        onChange?.(next);
        setValue(next);
      }}
      {...rest}
    />
  );
}

const box = () => screen.getByTestId('time-field-box');
const preview = () => String(screen.getByTestId('time-field-preview').props.children);

async function open() {
  await fireEvent.press(box());
  await advance(400);
}

/** The column stops on a row: what a finger lifting after a flick does. */
async function stopAt(column: 'hours' | 'minutes', row: number) {
  await fireEvent(screen.getByTestId(`time-wheel-${column}-list`), 'momentumScrollEnd', {
    nativeEvent: { contentOffset: { x: 0, y: row * WHEEL_ITEM } },
  });
}

describe('the closed field', () => {
  it('shows the label, the time and a clock icon, like Field', async () => {
    await renderWithHosts(<Harness initial="14:05" />);
    // The label is out of the reading order: the box carries it in its own name.
    expect(screen.getByText('Pick-up time', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByTestId('picker-field-value').props.children).toBe('14:05');
    expect(box().props.accessibilityLabel).toBe('Pick-up time, 14:05');
    expect(box().props.accessibilityRole).toBe('button');
    expect(flat(box().props.style)).toMatchObject({ minHeight: 54, borderRadius: 16 });
  });

  it('shows a muted placeholder and says "not set" when there is no time', async () => {
    await renderWithHosts(<Harness />);
    expect(screen.getByTestId('picker-field-value').props.children).toBe('Select time');
    expect(box().props.accessibilityLabel).toBe('Pick-up time, not set');
  });

  it('shows a bad value as it is, so it is never hidden, and reads "HH:MM:SS" without the seconds', async () => {
    const first = await renderWithHosts(<Harness initial="soon" />);
    expect(screen.getByTestId('picker-field-value').props.children).toBe('soon');
    await first.unmount();
    await renderWithHosts(<Harness initial="14:05:30" />);
    expect(screen.getByTestId('picker-field-value').props.children).toBe('14:05');
  });

  it.each(SCHEMES)('shows its hint and its error in %s, and the error wins and rings red', async (scheme, colors) => {
    await renderWithHosts(<Harness hint="Local time" error="Choose a time" />, { scheme });
    expect(screen.getByText('Choose a time')).toBeTruthy();
    expect(screen.queryByText('Local time')).toBeNull();
    expect(flat(screen.getByTestId('picker-field-ring-strong').props.style)).toMatchObject({ borderColor: colors.danger, borderWidth: 2 });
    expect(box().props.accessibilityHint).toBe('Choose a time');
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith('Choose a time');
  });

  it('shows the hint without an error', async () => {
    await renderWithHosts(<Harness hint="Local time" />);
    expect(screen.getByText('Local time')).toBeTruthy();
    expect(box().props.accessibilityHint).toBe('Local time');
    expect(screen.queryByTestId('picker-field-ring-strong')).toBeNull();
  });

  it('can be disabled: muted, not pressable, and says so', async () => {
    await renderWithHosts(<Harness initial="14:05" disabled />);
    expect(box().props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(box());
    await advance(400);
    expect(screen.queryByText('Choose a time')).toBeNull();
    expect(screen.queryByTestId('time-field-sheet')).toBeNull();
  });
});

describe('the sheet', () => {
  it('opens on the field with the time of the value in two adjustable columns', async () => {
    await renderWithHosts(<Harness initial="14:05" />);
    await open();
    // The label of the field, and the title of the sheet.
    expect(screen.getAllByText('Pick-up time', { includeHiddenElements: true })).toHaveLength(2);
    expect(preview()).toBe('14:05');
    // The sheet is modal, so the field behind it is out of the reading order.
    expect(screen.getByTestId('time-field-box', { includeHiddenElements: true }).props.accessibilityState).toMatchObject({ expanded: true });
    const hours = screen.getByTestId('time-wheel-hours');
    const minutes = screen.getByTestId('time-wheel-minutes');
    expect(hours.props.accessibilityRole).toBe('adjustable');
    expect(hours.props.accessibilityLabel).toBe('Hours');
    expect(hours.props.accessibilityValue).toEqual({ text: '14' });
    expect(minutes.props.accessibilityRole).toBe('adjustable');
    expect(minutes.props.accessibilityLabel).toBe('Minutes');
    expect(minutes.props.accessibilityValue).toEqual({ text: '05' });
  });

  it('lists hours 00 to 23 and minutes 00 to 55 in steps of 5, 44 pt each, snapping', async () => {
    await renderWithHosts(<Harness initial="14:05" />);
    await open();
    const hours = screen.getByTestId('time-wheel-hours-list');
    const minutes = screen.getByTestId('time-wheel-minutes-list');
    expect(hours.props.data).toHaveLength(24);
    expect(hours.props.data[0]).toBe(0);
    expect(hours.props.data[23]).toBe(23);
    expect(minutes.props.data).toEqual([0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]);
    expect(hours.props.snapToInterval).toBe(44);
    expect(minutes.props.snapToInterval).toBe(44);
    expect(hours.props.getItemLayout(null, 3)).toEqual({ length: 44, offset: 132, index: 3 });
    expect(hours.props.initialScrollIndex).toBe(14);
    expect(minutes.props.initialScrollIndex).toBe(1);
    // The list starts at the chosen row, so the rows above it are drawn as it scrolls.
    expect(within(screen.getByTestId('time-wheel-hours')).getByText('14', { includeHiddenElements: true })).toBeTruthy();
    expect(within(screen.getByTestId('time-wheel-minutes')).getByText('55', { includeHiddenElements: true })).toBeTruthy();
  });

  it('takes a minute step of 15', async () => {
    await renderWithHosts(<Harness initial="14:30" minuteStep={15} />);
    await open();
    expect(screen.getByTestId('time-wheel-minutes-list').props.data).toEqual([0, 15, 30, 45]);
    expect(screen.getByTestId('time-wheel-minutes').props.accessibilityValue).toEqual({ text: '30' });
  });

  it('draws a band across the middle row and a 5-row window', async () => {
    await renderWithHosts(<Harness initial="14:05" />);
    await open();
    expect(flat(screen.getByTestId('time-wheel-band').props.style)).toMatchObject({ top: 88, height: 44 });
    expect(flat(screen.getByTestId('time-wheel-hours-list').props.style)).toMatchObject({ height: 220 });
    expect(flat(screen.getByTestId('time-wheel-hours-list').props.contentContainerStyle)).toMatchObject({ paddingVertical: 88 });
  });

  it('keeps the value until Done, and Done keeps the new time', async () => {
    const onChange = jest.fn();
    await renderWithHosts(<Harness initial="14:05" onChange={onChange} />);
    await open();
    await stopAt('hours', 16);
    await stopAt('minutes', 6);
    expect(preview()).toBe('16:30');
    expect(onChange).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await advance(500);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('16:30');
    expect(screen.getByTestId('picker-field-value').props.children).toBe('16:30');
    expect(screen.queryByTestId('time-field-sheet')).toBeNull();
  });

  it('leaves the value as it was when the sheet is closed any other way, and tells react-hook-form it was touched', async () => {
    const onChange = jest.fn();
    const onBlur = jest.fn();
    await renderWithHosts(<Harness initial="14:05" onChange={onChange} onBlur={onBlur} />);
    await open();
    await stopAt('hours', 20);
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await advance(500);
    expect(onChange).not.toHaveBeenCalled();
    expect(onBlur).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('picker-field-value').props.children).toBe('14:05');
    // Opening again starts from the value, not from the abandoned draft.
    await open();
    expect(preview()).toBe('14:05');
  });

  it('tells onBlur once when Done closes it', async () => {
    const onBlur = jest.fn();
    await renderWithHosts(<Harness initial="14:05" onBlur={onBlur} />);
    await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await advance(500);
    expect(onBlur).toHaveBeenCalledTimes(1);
  });

  it('does not call onChange when Done is pressed with the same time', async () => {
    const onChange = jest.fn();
    await renderWithHosts(<Harness initial="14:05" onChange={onChange} />);
    await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await advance(500);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('starts at the time now when there is no value, and Done keeps it', async () => {
    jest.setSystemTime(Date.UTC(2026, 10, 22, 9, 7));
    const onChange = jest.fn();
    await renderWithHosts(<Harness onChange={onChange} />);
    await open();
    // 09:07 UTC is 14:07 in Maldives; the minute goes down to the step.
    expect(preview()).toBe('14:05');
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await advance(500);
    expect(onChange).toHaveBeenCalledWith('14:05');
  });

  it('keeps a minute that is not on a step until the minutes column is moved', async () => {
    const onChange = jest.fn();
    await renderWithHosts(<Harness initial="09:07" onChange={onChange} />);
    await open();
    expect(preview()).toBe('09:07');
    // The column shows the nearest row, 05, and stopping on it again is not a move.
    expect(screen.getByTestId('time-wheel-minutes').props.accessibilityValue).toEqual({ text: '05' });
    await stopAt('minutes', 1);
    expect(preview()).toBe('09:07');
    await stopAt('hours', 10);
    expect(preview()).toBe('10:07');
    await stopAt('minutes', 2);
    expect(preview()).toBe('10:10');
  });

  it('puts the time on "Now", on the step', async () => {
    jest.setSystemTime(Date.UTC(2026, 10, 22, 9, 58));
    await renderWithHosts(<Harness initial="01:00" />);
    await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Now' }));
    expect(preview()).toBe('14:55');
  });

  it('offers "Clear" only when the field is clearable', async () => {
    const onChange = jest.fn();
    const first = await renderWithHosts(<Harness initial="14:05" onChange={onChange} />);
    await open();
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
    await first.unmount();
    await act(async () => {
      resetAllOverlays();
    });
    await renderWithHosts(<Harness initial="14:05" onChange={onChange} clearable />);
    await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Clear' }));
    await advance(500);
    expect(onChange).toHaveBeenCalledWith('');
    expect(screen.getByTestId('picker-field-value').props.children).toBe('Select time');
  });

  it('uses the title it is given, else the label, else a plain one', async () => {
    const first = await renderWithHosts(<Harness initial="14:05" title="When do you leave?" />);
    await open();
    expect(screen.getByText('When do you leave?')).toBeTruthy();
    await first.unmount();
    await act(async () => {
      resetAllOverlays();
    });
    await renderWithHosts(<TimeField value="" onChange={() => {}} />);
    await open();
    expect(screen.getByText('Choose a time')).toBeTruthy();
  });
});

describe('the earliest and latest time', () => {
  it('snaps a time before minTime back to it and moves the column', async () => {
    const scroll = jest.spyOn(FlatList.prototype, 'scrollToOffset');
    await renderWithHosts(<Harness initial="12:00" minTime="10:00" />);
    await open();
    await stopAt('hours', 8);
    expect(preview()).toBe('10:00');
    await advance(50);
    // The hours column was sent back to row 10.
    expect(scroll).toHaveBeenCalledWith({ offset: 10 * WHEEL_ITEM, animated: true });
  });

  it('snaps a time after maxTime back to it', async () => {
    await renderWithHosts(<Harness initial="12:00" maxTime="18:30" />);
    await open();
    await stopAt('hours', 22);
    expect(preview()).toBe('18:30');
    await stopAt('hours', 18);
    await stopAt('minutes', 8);
    expect(preview()).toBe('18:30');
    await stopAt('minutes', 6);
    expect(preview()).toBe('18:30');
  });

  it('starts inside the range when the value is outside it', async () => {
    await renderWithHosts(<Harness initial="08:00" minTime="10:00" />);
    await open();
    expect(preview()).toBe('10:00');
  });

  it('keeps "Now" inside the range', async () => {
    jest.setSystemTime(Date.UTC(2026, 10, 22, 2, 0));
    await renderWithHosts(<Harness initial="12:00" minTime="10:00" />);
    await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Now' }));
    expect(preview()).toBe('10:00');
  });

  it('clamps with the helper too', () => {
    expect(clampTime({ hh: 8, mm: 0 }, { hh: 10, mm: 0 }, null)).toEqual({ hh: 10, mm: 0 });
    expect(clampTime({ hh: 20, mm: 0 }, null, { hh: 18, mm: 30 })).toEqual({ hh: 18, mm: 30 });
    expect(clampTime({ hh: 12, mm: 0 }, { hh: 10, mm: 0 }, { hh: 18, mm: 30 })).toEqual({ hh: 12, mm: 0 });
    jest.setSystemTime(Date.UTC(2026, 10, 22, 9, 58));
    expect(currentTime()).toEqual({ hh: 14, mm: 55 });
    expect(currentTime(15)).toEqual({ hh: 14, mm: 45 });
  });
});

describe('Type it', () => {
  async function typeIt() {
    await fireEvent.press(screen.getByRole('button', { name: 'Type it' }));
  }

  it('swaps the columns for two numeric boxes that hold the time', async () => {
    await renderWithHosts(<Harness initial="14:05" />);
    await open();
    await typeIt();
    expect(screen.queryByTestId('time-wheel-hours')).toBeNull();
    expect(screen.getByLabelText('Hour').props.value).toBe('14');
    expect(screen.getByLabelText('Minute').props.value).toBe('05');
    expect(screen.getByLabelText('Hour').props.keyboardType).toBe('number-pad');
    expect(screen.getByLabelText('Minute').props.maxLength).toBe(2);
    expect(screen.getByRole('button', { name: 'Use the wheel' })).toBeTruthy();
  });

  it('takes any minute, not only the steps, and Done keeps it', async () => {
    const onChange = jest.fn();
    await renderWithHosts(<Harness initial="14:05" onChange={onChange} />);
    await open();
    await typeIt();
    await fireEvent.changeText(screen.getByLabelText('Hour'), '7');
    await fireEvent.changeText(screen.getByLabelText('Minute'), '43');
    expect(preview()).toBe('07:43');
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await advance(500);
    expect(onChange).toHaveBeenCalledWith('07:43');
  });

  it('keeps only digits, two at most', async () => {
    await renderWithHosts(<Harness initial="14:05" />);
    await open();
    await typeIt();
    await fireEvent.changeText(screen.getByLabelText('Hour'), '1a2b3');
    expect(screen.getByLabelText('Hour').props.value).toBe('12');
  });

  it('says what is wrong with a time that does not exist, and will not take Done', async () => {
    const onChange = jest.fn();
    await renderWithHosts(<Harness initial="14:05" onChange={onChange} />);
    await open();
    await typeIt();
    await fireEvent.changeText(screen.getByLabelText('Hour'), '25');
    expect(screen.getByText('Use 00 to 23.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Done' }).props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.changeText(screen.getByLabelText('Hour'), '9');
    expect(screen.queryByText('Use 00 to 23.')).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Minute'), '61');
    expect(screen.getByText('Use 00 to 59.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Minute'), '');
    expect(screen.getByRole('button', { name: 'Done' }).props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await advance(500);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByTestId('time-field-sheet')).toBeTruthy();
  });

  it('goes back to the wheel with the typed time', async () => {
    await renderWithHosts(<Harness initial="14:05" />);
    await open();
    await typeIt();
    await fireEvent.changeText(screen.getByLabelText('Hour'), '21');
    await fireEvent.press(screen.getByRole('button', { name: 'Use the wheel' }));
    expect(screen.getByTestId('time-wheel-hours').props.accessibilityValue).toEqual({ text: '21' });
    expect(screen.getByRole('button', { name: 'Done' }).props.accessibilityState).toMatchObject({ disabled: false });
  });

  /** What a keyboard does: one key at a time, each change the whole text so far. */
  async function typeKeys(box: 'Hour' | 'Minute', keys: string) {
    for (let i = 1; i <= keys.length; i += 1) {
      await fireEvent.changeText(screen.getByLabelText(box), keys.slice(0, i));
    }
  }
  async function clearBox(box: 'Hour' | 'Minute') {
    await fireEvent.changeText(screen.getByLabelText(box), '');
  }
  const doneButton = () => screen.getByRole('button', { name: 'Done' });

  it('never rewrites what is typed, so a later hour can be typed one digit at a time past an earliest time', async () => {
    const onChange = jest.fn();
    await renderWithHosts(<Harness initial="12:00" minTime="10:00" onChange={onChange} />);
    await open();
    await typeIt();
    await clearBox('Hour');
    await typeKeys('Hour', '1');
    // 01:00 is before 10:00: the box keeps "1", the line says why, and Done waits.
    expect(screen.getByLabelText('Hour').props.value).toBe('1');
    expect(screen.getByLabelText('Minute').props.value).toBe('00');
    expect(screen.getByText('Not before 10:00.')).toBeTruthy();
    expect(doneButton().props.accessibilityState).toMatchObject({ disabled: true });
    await typeKeys('Hour', '15');
    expect(screen.getByLabelText('Hour').props.value).toBe('15');
    expect(screen.queryByText('Not before 10:00.')).toBeNull();
    expect(preview()).toBe('15:00');
    await fireEvent.press(doneButton());
    await advance(500);
    expect(onChange).toHaveBeenCalledWith('15:00');
  });

  it('refuses a typed time before minTime, leaves Done off, and keeps the value', async () => {
    const onChange = jest.fn();
    await renderWithHosts(<Harness initial="12:00" minTime="10:00" onChange={onChange} />);
    await open();
    await typeIt();
    await clearBox('Hour');
    await typeKeys('Hour', '08');
    expect(screen.getByLabelText('Hour').props.value).toBe('08');
    expect(screen.getByText('Not before 10:00.')).toBeTruthy();
    // The draft is still the last allowed time; Done cannot keep a time other than the one shown.
    expect(preview()).toBe('12:00');
    await fireEvent.press(doneButton());
    await advance(500);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('refuses a typed time after maxTime, and takes it once a digit is deleted and another typed', async () => {
    const onChange = jest.fn();
    await renderWithHosts(<Harness initial="12:00" maxTime="18:30" onChange={onChange} />);
    await open();
    await typeIt();
    await clearBox('Hour');
    await typeKeys('Hour', '19');
    expect(screen.getByLabelText('Hour').props.value).toBe('19');
    expect(screen.getByText('Not after 18:30.')).toBeTruthy();
    expect(doneButton().props.accessibilityState).toMatchObject({ disabled: true });
    // Backspace: "19" becomes "1", which is allowed (01:00) and is not rewritten.
    await fireEvent.changeText(screen.getByLabelText('Hour'), '1');
    expect(screen.getByLabelText('Hour').props.value).toBe('1');
    expect(preview()).toBe('01:00');
    await typeKeys('Hour', '17');
    await clearBox('Minute');
    await typeKeys('Minute', '45');
    expect(screen.getByLabelText('Minute').props.value).toBe('45');
    expect(preview()).toBe('17:45');
    await fireEvent.press(doneButton());
    await advance(500);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('17:45');
  });

  it('shows the time that "Now" sets while typing', async () => {
    jest.setSystemTime(Date.UTC(2026, 10, 22, 9, 7));
    await renderWithHosts(<Harness initial="01:00" />);
    await open();
    await typeIt();
    await fireEvent.press(screen.getByRole('button', { name: 'Now' }));
    expect(screen.getByLabelText('Hour').props.value).toBe('14');
    expect(screen.getByLabelText('Minute').props.value).toBe('05');
  });
});

describe('for a screen reader and a keyboard-less hand', () => {
  it('steps a column with the increment and decrement actions', async () => {
    await renderWithHosts(<Harness initial="14:05" />);
    await open();
    const hours = screen.getByTestId('time-wheel-hours');
    expect(hours.props.accessibilityActions).toEqual([{ name: 'increment' }, { name: 'decrement' }]);
    await fireEvent(hours, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(preview()).toBe('15:05');
    await fireEvent(hours, 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    await fireEvent(hours, 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    expect(preview()).toBe('13:05');
    expect(screen.getByTestId('time-wheel-hours').props.accessibilityValue).toEqual({ text: '13' });
    const minutes = screen.getByTestId('time-wheel-minutes');
    await fireEvent(minutes, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(preview()).toBe('13:10');
  });

  it('stops at the first and last row', async () => {
    await renderWithHosts(<Harness initial="23:55" />);
    await open();
    await fireEvent(screen.getByTestId('time-wheel-hours'), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    await fireEvent(screen.getByTestId('time-wheel-minutes'), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(preview()).toBe('23:55');
  });

  it('plays a selection haptic for each row the band passes, not on first showing', async () => {
    await renderWithHosts(<Harness initial="14:05" />);
    await open();
    expect(Haptics.selectionAsync).not.toHaveBeenCalled();
    const list = screen.getByTestId('time-wheel-hours-list');
    await fireEvent.scroll(list, { nativeEvent: { contentOffset: { x: 0, y: 15 * WHEEL_ITEM } } });
    await fireEvent.scroll(list, { nativeEvent: { contentOffset: { x: 0, y: 15 * WHEEL_ITEM + 4 } } });
    await fireEvent.scroll(list, { nativeEvent: { contentOffset: { x: 0, y: 16 * WHEEL_ITEM } } });
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(2);
  });

  it('glides back only when Reduce Motion is off', async () => {
    const scroll = jest.spyOn(FlatList.prototype, 'scrollToOffset');
    await renderWithHosts(<Harness initial="12:00" minTime="10:00" />, { reduceMotion: true });
    await open();
    await stopAt('hours', 8);
    await advance(50);
    expect(scroll).toHaveBeenCalledWith({ offset: 10 * WHEEL_ITEM, animated: false });
  });
});

describe('a Controller-less ref', () => {
  it('opens and closes through the handle', async () => {
    const ref = React.createRef<import('../PickerField').PickerFieldHandle>();
    await renderWithHosts(<TimeField ref={ref} value="14:05" onChange={() => {}} label="Pick-up time" />);
    await act(async () => {
      ref.current!.open();
    });
    await advance(400);
    expect(screen.getByTestId('time-field-sheet')).toBeTruthy();
    await act(async () => {
      ref.current!.close();
    });
    await advance(500);
    expect(screen.queryByTestId('time-field-sheet')).toBeNull();
  });

  it('closes the sheet when the field becomes disabled', async () => {
    const view = await renderWithHosts(<TimeField value="14:05" onChange={() => {}} label="Pick-up time" />);
    await open();
    expect(screen.getByTestId('time-field-sheet')).toBeTruthy();
    await view.rerender(<TimeField value="14:05" onChange={() => {}} label="Pick-up time" disabled />);
    await advance(500);
    expect(screen.queryByTestId('time-field-sheet')).toBeNull();
  });
});
