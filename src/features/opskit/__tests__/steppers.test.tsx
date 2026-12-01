import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';

import { iconInk } from '@/ui/display/testing';
import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';

import { MonthStepper } from '../MonthStepper';
import { PeriodStepper } from '../PeriodStepper';

/** 22 November 2026, 09:05 in Maldives: day 2 of the period "2026-12" (21 Nov to 20 Dec). */
const NOW = '2026-11-22T09:05:00';

const previous = (name: string) => screen.getByRole('button', { name });

describe.each(SCHEMES)('PeriodStepper in %s', (scheme, colors) => {
  it('shows the period at 17 pt in lagoon ink with equal-width digits, and the day of the period at 13 pt muted', async () => {
    await renderThemed(<PeriodStepper value="2026-12" onChange={jest.fn()} now={NOW} />, { scheme });

    const label = screen.getByText('21 Nov – 20 Dec');
    expect(flat(label.props.style)).toMatchObject({ fontSize: 17, color: colors.lagoon, fontVariant: ['tabular-nums'] });
    const caption = screen.getByText('This period · day 2 of 30');
    expect(flat(caption.props.style)).toMatchObject({ fontSize: 13, color: colors.muted });
  });

  it('has two arrow buttons of 44 x 44 with a 22 radius, named for a screen reader', async () => {
    await renderThemed(<PeriodStepper value="2026-11" onChange={jest.fn()} now={NOW} />, { scheme });

    for (const name of ['Previous period', 'Next period']) {
      const button = previous(name);
      expect(flat(button.props.style)).toMatchObject({ width: 44, height: 44, borderRadius: 22 });
      expect(button.props.accessibilityRole).toBe('button');
    }
  });

  it('dims the next arrow on the running period, and announces it as disabled', async () => {
    const onChange = jest.fn();
    await renderThemed(<PeriodStepper value="2026-12" onChange={onChange} now={NOW} />, { scheme });

    const next = previous('Next period');
    expect(next.props.accessibilityState).toMatchObject({ disabled: true });
    expect(iconInk('chev-r')).toBe(colors.disabledIcon.toUpperCase());
    expect(iconInk('chev-l')).toBe(colors.lagoon.toUpperCase());
    await fireEvent.press(next);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('steps back one period and tells the screen the new "YYYY-MM"', async () => {
    const onChange = jest.fn();
    await renderThemed(<PeriodStepper value="2026-12" onChange={onChange} now={NOW} />, { scheme });
    await fireEvent.press(previous('Previous period'));
    expect(onChange).toHaveBeenCalledWith('2026-11');
  });

  it('steps forward from an earlier period', async () => {
    const onChange = jest.fn();
    await renderThemed(<PeriodStepper value="2026-11" onChange={onChange} now={NOW} />, { scheme });
    expect(screen.getByText('21 Oct – 20 Nov')).toBeTruthy();
    expect(screen.getByText('Closed')).toBeTruthy();
    await fireEvent.press(previous('Next period'));
    expect(onChange).toHaveBeenCalledWith('2026-12');
  });

  it('plays the selection haptic on a step and none on a dimmed arrow', async () => {
    await renderThemed(<PeriodStepper value="2026-12" onChange={jest.fn()} now={NOW} />, { scheme });
    await fireEvent.press(previous('Next period'));
    expect(Haptics.selectionAsync).not.toHaveBeenCalled();
    await fireEvent.press(previous('Previous period'));
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
  });

  it('is read as one line: the period and the day', async () => {
    await renderThemed(<PeriodStepper value="2026-12" onChange={jest.fn()} now={NOW} />, { scheme });
    expect(screen.getByLabelText('21 Nov – 20 Dec, This period · day 2 of 30')).toBeTruthy();
  });
});

describe('PeriodStepper limits and words', () => {
  it('crosses the year end', async () => {
    const onChange = jest.fn();
    await renderThemed(<PeriodStepper value="2027-01" onChange={onChange} max={null} />);
    expect(screen.getByText('21 Dec – 20 Jan')).toBeTruthy();
    await fireEvent.press(previous('Previous period'));
    expect(onChange).toHaveBeenLastCalledWith('2026-12');
    await fireEvent.press(previous('Next period'));
    expect(onChange).toHaveBeenLastCalledWith('2027-02');
  });

  it('lets the next arrow go anywhere with max={null}, and stops at another max', async () => {
    const onChange = jest.fn();
    const first = await renderThemed(<PeriodStepper value="2026-12" onChange={onChange} now={NOW} max={null} />);
    expect(previous('Next period').props.accessibilityState).toMatchObject({ disabled: false });
    await first.unmount();

    await renderThemed(<PeriodStepper value="2027-03" onChange={onChange} now={NOW} max="2027-03" />);
    expect(previous('Next period').props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('dims the previous arrow at min', async () => {
    await renderThemed(<PeriodStepper value="2026-01" onChange={jest.fn()} now={NOW} min="2026-01" />);
    expect(previous('Previous period').props.accessibilityState).toMatchObject({ disabled: true });
    expect(previous('Next period').props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('can say another caption, or none', async () => {
    const first = await renderThemed(<PeriodStepper value="2026-12" onChange={jest.fn()} now={NOW} caption="Synced today 09:38" />);
    expect(screen.getByText('Synced today 09:38')).toBeTruthy();
    expect(screen.queryByText(/This period/)).toBeNull();
    await first.unmount();

    await renderThemed(<PeriodStepper value="2026-12" onChange={jest.fn()} now={NOW} caption={null} />);
    expect(screen.queryByTestId('period-stepper-caption')).toBeNull();
  });

  it('is calm about a value that is not a month: a dash and both arrows dimmed', async () => {
    const onChange = jest.fn();
    await renderThemed(<PeriodStepper value="soon" onChange={onChange} now={NOW} />);
    expect(screen.getByText('–')).toBeTruthy();
    expect(previous('Previous period').props.accessibilityState).toMatchObject({ disabled: true });
    expect(previous('Next period').props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('uses the clock when no moment is given', async () => {
    jest.useFakeTimers({ now: Date.UTC(2026, 10, 22, 9, 5) });
    try {
      await renderThemed(<PeriodStepper value="2026-12" onChange={jest.fn()} />);
      expect(screen.getByText('This period · day 2 of 30')).toBeTruthy();
      expect(previous('Next period').props.accessibilityState).toMatchObject({ disabled: true });
    } finally {
      jest.useRealTimers();
    }
  });
});

describe.each(SCHEMES)('MonthStepper in %s', (scheme, colors) => {
  it('shows the month at 17 pt in lagoon ink between two 44 pt arrows', async () => {
    await renderThemed(<MonthStepper value="2026-11" onChange={jest.fn()} />, { scheme });
    const label = screen.getByText('November 2026');
    expect(flat(label.props.style)).toMatchObject({ fontSize: 17, color: colors.lagoon, fontVariant: ['tabular-nums'] });
    for (const name of ['Previous month', 'Next month']) {
      expect(flat(previous(name).props.style)).toMatchObject({ width: 44, height: 44, borderRadius: 22 });
    }
    expect(iconInk('chev-l')).toBe(colors.lagoon.toUpperCase());
  });

  it('steps one calendar month, across the year end, with a selection haptic', async () => {
    const onChange = jest.fn();
    await renderThemed(<MonthStepper value="2026-12" onChange={onChange} />, { scheme });
    await fireEvent.press(previous('Next month'));
    expect(onChange).toHaveBeenLastCalledWith('2027-01');
    await fireEvent.press(previous('Previous month'));
    expect(onChange).toHaveBeenLastCalledWith('2026-11');
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(2);
  });

  it('dims the next arrow at max and the previous at min', async () => {
    const onChange = jest.fn();
    await renderThemed(<MonthStepper value="2026-11" onChange={onChange} min="2026-11" max="2026-11" />, { scheme });
    for (const name of ['Previous month', 'Next month']) {
      expect(previous(name).props.accessibilityState).toMatchObject({ disabled: true });
      await fireEvent.press(previous(name));
    }
    expect(onChange).not.toHaveBeenCalled();
    expect(iconInk('chev-r')).toBe(colors.disabledIcon.toUpperCase());
  });
});

describe('MonthStepper over a list of months', () => {
  const available = ['2026-11', '2026-07', '2026-09', '2026-10', '2026-09', 'junk'];

  it('jumps to the nearest month in the list, in either direction, whatever order the list is in', async () => {
    const onChange = jest.fn();
    await renderThemed(<MonthStepper value="2026-09" onChange={onChange} months={available} />);
    await fireEvent.press(previous('Previous month'));
    expect(onChange).toHaveBeenLastCalledWith('2026-07');
    await fireEvent.press(previous('Next month'));
    expect(onChange).toHaveBeenLastCalledWith('2026-10');
  });

  it('dims an arrow when there is no month beyond it', async () => {
    await renderThemed(<MonthStepper value="2026-07" onChange={jest.fn()} months={available} />);
    expect(previous('Previous month').props.accessibilityState).toMatchObject({ disabled: true });
    expect(previous('Next month').props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('steps from a month that is not in the list to the nearest ones around it', async () => {
    const onChange = jest.fn();
    await renderThemed(<MonthStepper value="2026-08" onChange={onChange} months={available} />);
    await fireEvent.press(previous('Previous month'));
    expect(onChange).toHaveBeenLastCalledWith('2026-07');
    await fireEvent.press(previous('Next month'));
    expect(onChange).toHaveBeenLastCalledWith('2026-09');
  });

  it('still honours max', async () => {
    await renderThemed(<MonthStepper value="2026-10" onChange={jest.fn()} months={available} max="2026-10" />);
    expect(previous('Next month').props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('shows a caption when it is given one', async () => {
    await renderThemed(<MonthStepper value="2026-10" onChange={jest.fn()} caption="Locked" />);
    expect(screen.getByText('Locked')).toBeTruthy();
    expect(screen.getByLabelText('October 2026, Locked')).toBeTruthy();
  });

  it('is calm about a value that is not a month', async () => {
    await renderThemed(<MonthStepper value="" onChange={jest.fn()} />);
    expect(screen.getByText('–')).toBeTruthy();
    expect(previous('Next month').props.accessibilityState).toMatchObject({ disabled: true });
  });
});
