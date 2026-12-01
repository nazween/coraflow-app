import React, { useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';

import { advance, renderWithHosts, resetAllOverlays } from '@/ui/overlays/testing';
import { SCHEMES, flat } from '@/ui/primitives/testing';

import { DateTimeField, type DateTimeFieldProps } from '../DateTimeField';
import { WHEEL_ITEM } from '../TimeWheel';
import type { PickerFieldHandle } from '../PickerField';

const TODAY = '2026-11-22';

beforeEach(() => {
  // 14:05 on Sunday 22 November in Maldives.
  jest.useFakeTimers({ now: Date.UTC(2026, 10, 22, 9, 5) });
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(async () => {
  await act(async () => {
    resetAllOverlays();
  });
  jest.restoreAllMocks();
  jest.useRealTimers();
});

function Harness({ initial = '', onChange, ...rest }: Partial<DateTimeFieldProps> & { initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <DateTimeField
      label="Leaving"
      value={value}
      today={TODAY}
      onChange={(next) => {
        onChange?.(next);
        setValue(next);
      }}
      {...rest}
    />
  );
}

const box = () => screen.getByTestId('datetime-field-box');
const shown = () => screen.getByTestId('picker-field-value').props.children;
const preview = () => String(screen.getByTestId('datetime-field-preview').props.children);
const day = (ymd: string) => screen.getByTestId(`month-grid-day-${ymd}`);

async function open() {
  await fireEvent.press(box());
  await advance(400);
}

async function finish() {
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await advance(500);
}

async function stopAt(column: 'hours' | 'minutes', row: number) {
  await fireEvent(screen.getByTestId(`time-wheel-${column}-list`), 'momentumScrollEnd', {
    nativeEvent: { contentOffset: { x: 0, y: row * WHEEL_ITEM } },
  });
}

describe('the closed field', () => {
  it('shows the label and the moment in Maldives time, like Field', async () => {
    await renderWithHosts(<Harness initial="2026-11-22T14:05:00+05:00" />);
    expect(screen.getByText('Leaving', { includeHiddenElements: true })).toBeTruthy();
    expect(shown()).toBe('Sun 22 Nov 2026, 14:05');
    expect(box().props.accessibilityLabel).toBe('Leaving, Sun 22 Nov 2026, 14:05');
    expect(flat(box().props.style)).toMatchObject({ minHeight: 54, borderRadius: 16 });
  });

  it('shows another offset as the same moment in Maldives', async () => {
    await renderWithHosts(<Harness initial="2026-11-22T19:30:00Z" />);
    expect(shown()).toBe('Mon 23 Nov 2026, 00:30');
  });

  it('shows a muted placeholder, says "not set", and shows a bad value as it is', async () => {
    const first = await renderWithHosts(<Harness />);
    expect(shown()).toBe('Select date and time');
    expect(box().props.accessibilityLabel).toBe('Leaving, not set');
    await first.unmount();
    await renderWithHosts(<Harness initial="tomorrow" />);
    expect(shown()).toBe('tomorrow');
  });

  it.each(SCHEMES)('shows its error in %s and rings red', async (scheme, colors) => {
    await renderWithHosts(<Harness error="Choose when you leave" hint="Local time" />, { scheme });
    expect(screen.getByText('Choose when you leave')).toBeTruthy();
    expect(flat(screen.getByTestId('picker-field-ring-strong').props.style)).toMatchObject({ borderColor: colors.danger });
  });

  it('can be disabled', async () => {
    await renderWithHosts(<Harness initial="2026-11-22T14:05:00+05:00" disabled />);
    expect(box().props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(box());
    await advance(400);
    expect(screen.queryByTestId('datetime-field-sheet')).toBeNull();
  });
});

describe('the sheet', () => {
  it('shows the month grid and the time wheel together, on the value', async () => {
    await renderWithHosts(<Harness initial="2026-11-22T14:05:00+05:00" />);
    await open();
    expect(screen.getByRole('header', { name: 'November 2026' })).toBeTruthy();
    expect(screen.getByLabelText('Sunday, 22 November 2026, selected')).toBeTruthy();
    expect(screen.getByTestId('time-wheel-hours').props.accessibilityValue).toEqual({ text: '14' });
    expect(screen.getByTestId('time-wheel-minutes').props.accessibilityValue).toEqual({ text: '05' });
    expect(preview()).toBe('Sun 22 Nov 2026, 14:05');
    expect(screen.getByRole('button', { name: 'Now' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
    // Three rows to save room for the grid.
    expect(flat(screen.getByTestId('time-wheel-hours-list').props.style)).toMatchObject({ height: 132 });
  });

  it('keeps the draft until Done, then gives an ISO text with +05:00', async () => {
    const onChange = jest.fn();
    await renderWithHosts(<Harness initial="2026-11-22T14:05:00+05:00" onChange={onChange} />);
    await open();
    await fireEvent.press(day('2026-11-30'));
    await stopAt('hours', 9);
    await stopAt('minutes', 6);
    expect(preview()).toBe('Mon 30 Nov 2026, 09:30');
    expect(onChange).not.toHaveBeenCalled();
    await finish();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('2026-11-30T09:30:00+05:00');
    expect(shown()).toBe('Mon 30 Nov 2026, 09:30');
  });

  it('leaves the value as it was when closed any other way, and tells onBlur once', async () => {
    const onChange = jest.fn();
    const onBlur = jest.fn();
    await renderWithHosts(<Harness initial="2026-11-22T14:05:00+05:00" onChange={onChange} onBlur={onBlur} />);
    await open();
    await fireEvent.press(day('2026-11-30'));
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await advance(500);
    expect(onChange).not.toHaveBeenCalled();
    expect(onBlur).toHaveBeenCalledTimes(1);
    expect(shown()).toBe('Sun 22 Nov 2026, 14:05');
  });

  it('does not call onChange for Done on the same moment, even when the value came with another offset', async () => {
    const onChange = jest.fn();
    await renderWithHosts(<Harness initial="2026-11-22T09:05:00Z" onChange={onChange} />);
    await open();
    await finish();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('starts on today and the time now, on the step, when there is no value', async () => {
    jest.setSystemTime(Date.UTC(2026, 10, 22, 9, 7));
    const onChange = jest.fn();
    await renderWithHosts(<Harness onChange={onChange} />);
    await open();
    expect(preview()).toBe('Sun 22 Nov 2026, 14:05');
    await finish();
    expect(onChange).toHaveBeenCalledWith('2026-11-22T14:05:00+05:00');
  });

  it('sets both on "Now", moving the grid to this month', async () => {
    await renderWithHosts(<Harness initial="2027-03-14T08:00:00+05:00" />);
    await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Now' }));
    expect(preview()).toBe('Sun 22 Nov 2026, 14:05');
    expect(screen.getByRole('header', { name: 'November 2026' })).toBeTruthy();
  });

  it('types a time that is not on a step', async () => {
    const onChange = jest.fn();
    await renderWithHosts(<Harness initial="2026-11-22T14:05:00+05:00" onChange={onChange} />);
    await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Type it' }));
    await fireEvent.changeText(screen.getByLabelText('Hour'), '18');
    await fireEvent.changeText(screen.getByLabelText('Minute'), '47');
    await finish();
    expect(onChange).toHaveBeenCalledWith('2026-11-22T18:47:00+05:00');
  });

  it('offers "Clear" only when clearable', async () => {
    const onChange = jest.fn();
    const first = await renderWithHosts(<Harness initial="2026-11-22T14:05:00+05:00" onChange={onChange} />);
    await open();
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
    await first.unmount();
    await act(async () => {
      resetAllOverlays();
    });
    await renderWithHosts(<Harness initial="2026-11-22T14:05:00+05:00" onChange={onChange} clearable />);
    await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Clear' }));
    await advance(500);
    expect(onChange).toHaveBeenCalledWith('');
    expect(shown()).toBe('Select date and time');
  });

  it('uses the title it is given, else the label', async () => {
    const first = await renderWithHosts(<Harness title="When do you leave?" />);
    await open();
    expect(screen.getByText('When do you leave?')).toBeTruthy();
    await first.unmount();
    await act(async () => {
      resetAllOverlays();
    });
    await renderWithHosts(<DateTimeField value="" onChange={() => {}} today={TODAY} />);
    await open();
    expect(screen.getByText('Choose a date and time')).toBeTruthy();
  });
});

describe('the earliest and latest moment', () => {
  it('blocks the days before an earliest moment', async () => {
    await renderWithHosts(<Harness initial="2026-11-22T14:05:00+05:00" minDate="2026-11-22T14:00:00+05:00" />);
    await open();
    expect(day('2026-11-21').props.accessibilityState).toMatchObject({ disabled: true });
    expect(day('2026-11-22').props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('snaps an earlier time on the earliest day back to the earliest moment', async () => {
    await renderWithHosts(<Harness initial="2026-11-22T16:00:00+05:00" minDate="2026-11-22T14:05:00+05:00" />);
    await open();
    await stopAt('hours', 9);
    expect(preview()).toBe('Sun 22 Nov 2026, 14:05');
  });

  it('keeps an earlier time on a later day', async () => {
    await renderWithHosts(<Harness initial="2026-11-22T16:00:00+05:00" minDate="2026-11-22T14:05:00+05:00" />);
    await open();
    await fireEvent.press(day('2026-11-23'));
    await stopAt('hours', 9);
    expect(preview()).toBe('Mon 23 Nov 2026, 09:00');
  });

  it('opens on the earliest moment when the value is before it', async () => {
    await renderWithHosts(<Harness initial="2026-11-20T08:00:00+05:00" minDate="2026-11-22T14:05:00+05:00" />);
    await open();
    expect(preview()).toBe('Sun 22 Nov 2026, 14:05');
  });

  it('counts a date alone as the start of its day for an earliest and the end of its day for a latest', async () => {
    const first = await renderWithHosts(<Harness initial="2026-11-22T14:05:00+05:00" minDate="2026-11-22" />);
    await open();
    await stopAt('hours', 0);
    expect(preview()).toBe('Sun 22 Nov 2026, 00:05');
    await first.unmount();
    await act(async () => {
      resetAllOverlays();
    });
    await renderWithHosts(<Harness initial="2026-11-22T14:05:00+05:00" maxDate="2026-11-22" />);
    await open();
    await stopAt('hours', 23);
    await stopAt('minutes', 11);
    expect(preview()).toBe('Sun 22 Nov 2026, 23:55');
    await fireEvent.press(day('2026-11-23'));
    expect(day('2026-11-23').props.accessibilityState).toMatchObject({ disabled: true });
    expect(preview()).toBe('Sun 22 Nov 2026, 23:55');
  });

  it('snaps a later time on the latest day back to the latest moment', async () => {
    await renderWithHosts(<Harness initial="2026-11-22T10:00:00+05:00" maxDate="2026-11-22T18:30:00+05:00" />);
    await open();
    await stopAt('hours', 22);
    expect(preview()).toBe('Sun 22 Nov 2026, 18:30');
  });

  it('rounds an earliest moment with seconds up to its next minute, so Done never gives a moment before it', async () => {
    const onChange = jest.fn();
    await renderWithHosts(<Harness initial="2026-11-22T10:00:00+05:00" minDate="2026-11-22T14:22:33+05:00" onChange={onChange} />);
    await open();
    expect(preview()).toBe('Sun 22 Nov 2026, 14:23');
    await finish();
    expect(onChange).toHaveBeenCalledWith('2026-11-22T14:23:00+05:00');
  });

  it('rounds a latest moment with seconds down to its own minute', async () => {
    const onChange = jest.fn();
    await renderWithHosts(<Harness initial="2026-11-22T20:00:00+05:00" maxDate="2026-11-22T18:30:59+05:00" onChange={onChange} />);
    await open();
    expect(preview()).toBe('Sun 22 Nov 2026, 18:30');
    await finish();
    expect(onChange).toHaveBeenCalledWith('2026-11-22T18:30:00+05:00');
  });

  describe('typing one digit at a time', () => {
    async function typeKeys(box: 'Hour' | 'Minute', keys: string) {
      await fireEvent.changeText(screen.getByLabelText(box), '');
      for (let i = 1; i <= keys.length; i += 1) {
        await fireEvent.changeText(screen.getByLabelText(box), keys.slice(0, i));
      }
    }
    const doneButton = () => screen.getByRole('button', { name: 'Done' });

    it('keeps the typed digits on the earliest day, refuses a time before the earliest moment, and saves only what is shown', async () => {
      const onChange = jest.fn();
      // The draft opens on the earliest moment itself.
      await renderWithHosts(<Harness initial="2026-11-22T08:00:00+05:00" minDate="2026-11-22T14:05:00+05:00" onChange={onChange} />);
      await open();
      expect(preview()).toBe('Sun 22 Nov 2026, 14:05');
      await fireEvent.press(screen.getByRole('button', { name: 'Type it' }));
      await typeKeys('Hour', '1');
      expect(screen.getByLabelText('Hour').props.value).toBe('1');
      expect(screen.getByText('Not before 14:05.')).toBeTruthy();
      expect(doneButton().props.accessibilityState).toMatchObject({ disabled: true });
      await fireEvent.press(doneButton());
      await advance(500);
      expect(onChange).not.toHaveBeenCalled();
      await typeKeys('Hour', '16');
      await typeKeys('Minute', '2');
      expect(screen.getByLabelText('Hour').props.value).toBe('16');
      expect(screen.getByLabelText('Minute').props.value).toBe('2');
      expect(preview()).toBe('Sun 22 Nov 2026, 16:02');
      await finish();
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith('2026-11-22T16:02:00+05:00');
    });

    it('takes a refused time once another day allows it', async () => {
      const onChange = jest.fn();
      await renderWithHosts(<Harness initial="2026-11-22T15:00:00+05:00" minDate="2026-11-22T14:05:00+05:00" onChange={onChange} />);
      await open();
      await fireEvent.press(screen.getByRole('button', { name: 'Type it' }));
      await typeKeys('Hour', '09');
      expect(screen.getByText('Not before 14:05.')).toBeTruthy();
      expect(preview()).toBe('Sun 22 Nov 2026, 15:00');
      await fireEvent.press(day('2026-11-23'));
      expect(screen.queryByText('Not before 14:05.')).toBeNull();
      expect(screen.getByLabelText('Hour').props.value).toBe('09');
      expect(preview()).toBe('Mon 23 Nov 2026, 09:00');
      await finish();
      expect(onChange).toHaveBeenCalledWith('2026-11-23T09:00:00+05:00');
    });

    it('refuses a typed time after the latest moment on its day', async () => {
      await renderWithHosts(<Harness initial="2026-11-22T10:00:00+05:00" maxDate="2026-11-22T18:30:00+05:00" />);
      await open();
      await fireEvent.press(screen.getByRole('button', { name: 'Type it' }));
      await typeKeys('Hour', '19');
      expect(screen.getByLabelText('Hour').props.value).toBe('19');
      expect(screen.getByText('Not after 18:30.')).toBeTruthy();
      expect(doneButton().props.accessibilityState).toMatchObject({ disabled: true });
      // The draft is the last allowed time typed on the way, 01:00; Done is off, so it cannot be saved as 19:00.
      expect(preview()).toBe('Sun 22 Nov 2026, 01:00');
    });
  });

  it('keeps "Now" inside the range', async () => {
    await renderWithHosts(<Harness initial="2026-11-30T10:00:00+05:00" maxDate="2026-11-22T10:00:00+05:00" />);
    await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Now' }));
    expect(preview()).toBe('Sun 22 Nov 2026, 10:00');
  });
});

describe('the handle', () => {
  it('opens and closes the picker', async () => {
    const ref = React.createRef<PickerFieldHandle>();
    await renderWithHosts(<DateTimeField ref={ref} value="2026-11-22T14:05:00+05:00" onChange={() => {}} today={TODAY} label="Leaving" />);
    await act(async () => {
      ref.current!.open();
    });
    await advance(400);
    expect(screen.getByTestId('datetime-field-sheet')).toBeTruthy();
    await act(async () => {
      ref.current!.close();
    });
    await advance(500);
    expect(screen.queryByTestId('datetime-field-sheet')).toBeNull();
  });
});
