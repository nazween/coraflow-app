import React, { useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';

import { advance, renderWithHosts, resetAllOverlays } from '@/ui/overlays/testing';
import { SCHEMES, flat } from '@/ui/primitives/testing';

import { DateField, type DateFieldProps } from '../DateField';
import type { PickerFieldHandle } from '../PickerField';

const TODAY = '2026-11-22';

beforeEach(() => {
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

function Harness({ initial = '', onChange, ...rest }: Partial<DateFieldProps> & { initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <DateField
      label="Start date"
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

const box = () => screen.getByTestId('date-field-box');
const shown = () => screen.getByTestId('picker-field-value').props.children;
const day = (ymd: string) => screen.getByTestId(`month-grid-day-${ymd}`);
const done = () => screen.getByRole('button', { name: 'Done' });

async function open() {
  await fireEvent.press(box());
  await advance(400);
}

async function finish() {
  await fireEvent.press(done());
  await advance(500);
}

describe('the closed field', () => {
  it('shows the label, the date as "Sun 22 Nov 2026" and a calendar icon, like Field', async () => {
    await renderWithHosts(<Harness initial="2026-11-22" />);
    expect(screen.getByText('Start date', { includeHiddenElements: true })).toBeTruthy();
    expect(shown()).toBe('Sun 22 Nov 2026');
    expect(box().props.accessibilityLabel).toBe('Start date, Sun 22 Nov 2026');
    expect(box().props.accessibilityRole).toBe('button');
    expect(screen.getByTestId('icon-cal', { includeHiddenElements: true })).toBeTruthy();
    expect(flat(box().props.style)).toMatchObject({ minHeight: 54, borderRadius: 16 });
  });

  it('shows a muted placeholder and says "not set" when there is no date', async () => {
    await renderWithHosts(<Harness />);
    expect(shown()).toBe('Select date');
    expect(box().props.accessibilityLabel).toBe('Start date, not set');
  });

  it('takes its own placeholder', async () => {
    await renderWithHosts(<Harness placeholder="Pick a day" />);
    expect(shown()).toBe('Pick a day');
  });

  it('reads an ISO text as its Maldives day and shows a bad value as it is', async () => {
    const first = await renderWithHosts(<Harness initial="2026-11-22T19:30:00Z" />);
    expect(shown()).toBe('Mon 23 Nov 2026');
    await first.unmount();
    await renderWithHosts(<Harness initial="next week" />);
    expect(shown()).toBe('next week');
  });

  it.each(SCHEMES)('shows its hint and its error in %s; the error wins and rings red', async (scheme, colors) => {
    await renderWithHosts(<Harness hint="First day of the trip" error="Choose a date" />, { scheme });
    expect(screen.getByText('Choose a date')).toBeTruthy();
    expect(screen.queryByText('First day of the trip')).toBeNull();
    expect(flat(screen.getByTestId('picker-field-ring-strong').props.style)).toMatchObject({ borderColor: colors.danger });
    expect(box().props.accessibilityHint).toBe('Choose a date');
  });

  it('can be disabled: not pressable, and says so', async () => {
    await renderWithHosts(<Harness initial="2026-11-22" disabled />);
    expect(box().props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(box());
    await advance(400);
    expect(screen.queryByTestId('date-field-sheet')).toBeNull();
  });
});

describe('the sheet', () => {
  it('opens on the month of the value with the day chosen, a Today link and a Done button', async () => {
    await renderWithHosts(<Harness initial="2027-03-14" />);
    await open();
    expect(screen.getByText('Start date', { includeHiddenElements: false })).toBeTruthy();
    expect(screen.getByRole('header', { name: 'March 2027' })).toBeTruthy();
    expect(screen.getByLabelText('Sunday, 14 March 2027, selected')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Today' })).toBeTruthy();
    expect(done()).toBeTruthy();
  });

  it('opens on this month, with nothing chosen, when there is no value', async () => {
    await renderWithHosts(<Harness />);
    await open();
    expect(screen.getByRole('header', { name: 'November 2026' })).toBeTruthy();
    expect(screen.queryByLabelText(/, selected$/)).toBeNull();
  });

  it('keeps the day pressed until Done, then tells onChange and shows it', async () => {
    const onChange = jest.fn();
    await renderWithHosts(<Harness initial="2026-11-22" onChange={onChange} />);
    await open();
    await fireEvent.press(day('2026-11-10'));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Tuesday, 10 November 2026, selected')).toBeTruthy();
    expect(screen.queryByLabelText('Sunday, 22 November 2026, selected')).toBeNull();
    await finish();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('2026-11-10');
    expect(shown()).toBe('Tue 10 Nov 2026');
    expect(screen.queryByTestId('date-field-sheet')).toBeNull();
  });

  it('can move to another month and pick a day there', async () => {
    const onChange = jest.fn();
    await renderWithHosts(<Harness initial="2026-11-22" onChange={onChange} />);
    await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Next month' }));
    await fireEvent.press(day('2026-12-24'));
    await finish();
    expect(onChange).toHaveBeenCalledWith('2026-12-24');
  });

  it('leaves the value as it was when closed any other way, and tells onBlur once', async () => {
    const onChange = jest.fn();
    const onBlur = jest.fn();
    await renderWithHosts(<Harness initial="2026-11-22" onChange={onChange} onBlur={onBlur} />);
    await open();
    await fireEvent.press(day('2026-11-10'));
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await advance(500);
    expect(onChange).not.toHaveBeenCalled();
    expect(onBlur).toHaveBeenCalledTimes(1);
    expect(shown()).toBe('Sun 22 Nov 2026');
    // The draft is gone: opening again starts from the value.
    await open();
    expect(screen.getByLabelText('Sunday, 22 November 2026, selected')).toBeTruthy();
  });

  it('tells onBlur when Done closes it', async () => {
    const onBlur = jest.fn();
    await renderWithHosts(<Harness initial="2026-11-22" onBlur={onBlur} />);
    await open();
    await finish();
    expect(onBlur).toHaveBeenCalledTimes(1);
  });

  it('does not call onChange for Done on the same day, or with nothing chosen', async () => {
    const onChange = jest.fn();
    const first = await renderWithHosts(<Harness initial="2026-11-22" onChange={onChange} />);
    await open();
    await finish();
    await first.unmount();
    await act(async () => {
      resetAllOverlays();
    });
    await renderWithHosts(<Harness onChange={onChange} />);
    await open();
    await finish();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('chooses today with the Today link, moving to its month, and Done keeps it', async () => {
    const onChange = jest.fn();
    await renderWithHosts(<Harness initial="2027-03-14" onChange={onChange} />);
    await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Today' }));
    expect(screen.getByRole('header', { name: 'November 2026' })).toBeTruthy();
    expect(screen.getByLabelText('Sunday, 22 November 2026, selected')).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
    await finish();
    expect(onChange).toHaveBeenCalledWith('2026-11-22');
  });

  it('knows today by the Maldives clock when no day is given', async () => {
    // 19:30 UTC on the 22nd is 00:30 on the 23rd in Maldives.
    jest.setSystemTime(Date.UTC(2026, 10, 22, 19, 30));
    const onChange = jest.fn();
    await renderWithHosts(<DateField label="Start date" value="" onChange={onChange} />);
    await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Today' }));
    await finish();
    expect(onChange).toHaveBeenCalledWith('2026-11-23');
  });

  it('offers "Clear" only when the field is clearable, and clears', async () => {
    const onChange = jest.fn();
    const first = await renderWithHosts(<Harness initial="2026-11-22" onChange={onChange} />);
    await open();
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
    await first.unmount();
    await act(async () => {
      resetAllOverlays();
    });
    await renderWithHosts(<Harness initial="2026-11-22" onChange={onChange} clearable />);
    await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Clear' }));
    await advance(500);
    expect(onChange).toHaveBeenCalledWith('');
    expect(shown()).toBe('Select date');
  });

  it('uses the title it is given, else the label, else a plain one', async () => {
    const first = await renderWithHosts(<Harness title="When does it start?" />);
    await open();
    expect(screen.getByText('When does it start?')).toBeTruthy();
    await first.unmount();
    await act(async () => {
      resetAllOverlays();
    });
    await renderWithHosts(<DateField value="" onChange={() => {}} today={TODAY} />);
    await open();
    expect(screen.getByText('Choose a date')).toBeTruthy();
  });

  it('shows the marks it is given as dots in the picker', async () => {
    await renderWithHosts(<Harness marks={{ '2026-11-24': { count: 2 } }} />);
    await open();
    expect(screen.getByTestId('month-grid-dots-2026-11-24')).toBeTruthy();
  });
});

describe('the earliest and latest date', () => {
  it('blocks days outside the range, so Done can only keep a day inside it', async () => {
    const onChange = jest.fn();
    await renderWithHosts(<Harness onChange={onChange} minDate="2026-11-10" maxDate="2026-11-20" />);
    await open();
    expect(day('2026-11-09').props.accessibilityState).toMatchObject({ disabled: true });
    expect(day('2026-11-21').props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(day('2026-11-09'));
    await finish();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('opens a field whose value is outside the range on the nearest month that has an allowed day', async () => {
    await renderWithHosts(<Harness minDate="2027-01-05" />);
    await open();
    expect(screen.getByRole('header', { name: 'January 2027' })).toBeTruthy();
  });

  it('opens a value from months before minDate on the month of minDate, where a day can be chosen', async () => {
    const onChange = jest.fn();
    await renderWithHosts(<Harness initial="2026-08-15" minDate="2026-11-23" onChange={onChange} />);
    await open();
    expect(screen.getByRole('header', { name: 'November 2026' })).toBeTruthy();
    expect(screen.getByTestId('month-grid-previous').props.accessibilityState).toMatchObject({ disabled: true });
    expect(day('2026-11-24').props.accessibilityState).toMatchObject({ disabled: false });
    await fireEvent.press(day('2026-11-24'));
    await finish();
    expect(onChange).toHaveBeenCalledWith('2026-11-24');
  });

  it('opens a value from months after maxDate on the month of maxDate, where a day can be chosen', async () => {
    const onChange = jest.fn();
    await renderWithHosts(<Harness initial="2027-03-15" maxDate="2026-11-21" onChange={onChange} />);
    await open();
    expect(screen.getByRole('header', { name: 'November 2026' })).toBeTruthy();
    expect(screen.getByTestId('month-grid-next').props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(day('2026-11-20'));
    await finish();
    expect(onChange).toHaveBeenCalledWith('2026-11-20');
  });

  it('keeps an out-of-range value when Done is pressed without choosing a day', async () => {
    const onChange = jest.fn();
    await renderWithHosts(<Harness initial="2026-08-15" minDate="2026-11-23" onChange={onChange} />);
    await open();
    await finish();
    expect(onChange).not.toHaveBeenCalled();
    expect(shown()).toBe('Sat 15 Aug 2026');
  });

  it('turns the Today link off when today is outside the range', async () => {
    await renderWithHosts(<Harness minDate="2026-11-25" />);
    await open();
    const today = screen.getByRole('button', { name: 'Today' });
    expect(today.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(today);
    expect(screen.queryByLabelText(/, selected$/)).toBeNull();
  });

  it('keeps the Today link on when today is inside the range', async () => {
    await renderWithHosts(<Harness minDate="2026-11-01" maxDate="2026-11-30" />);
    await open();
    expect(screen.getByRole('button', { name: 'Today' }).props.accessibilityState).toMatchObject({ disabled: false });
  });
});

describe('the handle', () => {
  it('opens and closes the picker, and focuses the box for a screen reader', async () => {
    const ref = React.createRef<PickerFieldHandle>();
    await renderWithHosts(<DateField ref={ref} value="2026-11-22" onChange={() => {}} today={TODAY} label="Start date" />);
    expect(() => ref.current!.focus()).not.toThrow();
    await act(async () => {
      ref.current!.open();
    });
    await advance(400);
    expect(screen.getByTestId('date-field-sheet')).toBeTruthy();
    await act(async () => {
      ref.current!.close();
    });
    await advance(500);
    expect(screen.queryByTestId('date-field-sheet')).toBeNull();
  });

  it('closes the sheet when the field becomes disabled', async () => {
    const view = await renderWithHosts(<DateField value="2026-11-22" onChange={() => {}} today={TODAY} label="Start date" />);
    await open();
    expect(screen.getByTestId('date-field-sheet')).toBeTruthy();
    await view.rerender(<DateField value="2026-11-22" onChange={() => {}} today={TODAY} label="Start date" disabled />);
    await advance(500);
    expect(screen.queryByTestId('date-field-sheet')).toBeNull();
  });
});
