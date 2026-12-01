import React, { createRef, useState } from 'react';
import { AccessibilityInfo, View, type StyleProp } from 'react-native';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { getAnimatedStyle } from 'react-native-reanimated';

import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';
import { darkColors, duration, lightColors } from '@/ui/theme';

import { DAY_SIZE, MonthGrid, type MonthGridHandle, type MonthGridProps } from '../MonthGrid';

const TODAY = '2026-11-22';

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const settle = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

function grid(props: Partial<MonthGridProps> = {}) {
  return <MonthGrid month="2026-11-01" today={TODAY} {...props} />;
}

const day = (ymd: string) => screen.getByTestId(`month-grid-day-${ymd}`);
const circle = (ymd: string) => screen.getByTestId(`month-grid-circle-${ymd}`);

describe.each(SCHEMES)('MonthGrid in %s', (scheme, colors) => {
  it('is six rows of seven days with the month in the title, Monday first', async () => {
    await renderThemed(grid(), { scheme });
    expect(screen.getAllByTestId(/^month-grid-day-/)).toHaveLength(42);
    expect(screen.getByRole('header', { name: 'November 2026' })).toBeTruthy();
    expect(['M', 'T', 'W', 'T', 'F', 'S', 'S'].every((letter) => screen.getAllByText(letter, { includeHiddenElements: true }).length > 0)).toBe(true);
    // The first cell is Monday 26 October, the last Sunday 6 December.
    const all = screen.getAllByTestId(/^month-grid-day-/);
    expect(all[0].props.testID).toBe('month-grid-day-2026-10-26');
    expect(all[41].props.testID).toBe('month-grid-day-2026-12-06');
  });

  it('keeps 44 pt cells and lets the numerals scale up to the theme limit', async () => {
    await renderThemed(grid(), { scheme });
    expect(flat(day('2026-11-10').props.style)).toMatchObject({ height: DAY_SIZE });
    const numeral = within(day('2026-11-10')).getByText('10');
    expect(numeral.props.allowFontScaling).toBe(true);
    expect(numeral.props.maxFontSizeMultiplier).toBe(1.6);
  });

  it('rings today, fills the chosen day with a lagoon circle and white (solid) ink, and mutes the other months', async () => {
    await renderThemed(grid({ selected: '2026-11-10' }), { scheme });
    expect(flat(circle(TODAY).props.style)).toMatchObject({ borderWidth: 2, borderColor: colors.skyInk, backgroundColor: 'transparent' });
    expect(flat(circle('2026-11-10').props.style)).toMatchObject({ backgroundColor: colors.lagoon, borderWidth: 0 });
    const solidInk = scheme === 'light' ? '#FFFFFF' : colors.bg;
    expect(flat(within(day('2026-11-10')).getByText('10').props.style)).toMatchObject({ color: solidInk });
    expect(flat(within(day('2026-10-26')).getByText('26').props.style)).toMatchObject({ color: colors.muted });
    expect(flat(within(day('2026-11-15')).getByText('15').props.style)).toMatchObject({ color: colors.text });
  });

  it('shows a filled day without the ring when it is also today', async () => {
    await renderThemed(grid({ selected: TODAY }), { scheme });
    expect(flat(circle(TODAY).props.style)).toMatchObject({ backgroundColor: colors.lagoon, borderWidth: 0 });
  });

  it('draws a dashed ring on the highlighted day', async () => {
    await renderThemed(grid({ highlightDay: '2026-11-12' }), { scheme });
    expect(flat(circle('2026-11-12').props.style)).toMatchObject({ borderWidth: 2, borderStyle: 'dashed', backgroundColor: colors.skyTint });
  });

  it('shows up to three dots for a day with marks, in the given colours', async () => {
    await renderThemed(
      grid({
        selected: '2026-11-04',
        marks: {
          '2026-11-02': { count: 5 },
          '2026-11-03': { count: 1 },
          '2026-11-04': { count: 2 },
          '2026-11-05': { colors: ['#111111', '#222222', '#333333', '#444444'] },
          '2026-11-06': { count: 0 },
        },
      }),
      { scheme },
    );
    const dots = (ymd: string) => screen.getByTestId(`month-grid-dots-${ymd}`).children.length;
    expect(dots('2026-11-02')).toBe(3);
    expect(dots('2026-11-03')).toBe(1);
    expect(dots('2026-11-04')).toBe(2);
    expect(dots('2026-11-05')).toBe(3);
    expect(screen.queryByTestId('month-grid-dots-2026-11-06')).toBeNull();
    expect(screen.queryByTestId('month-grid-dots-2026-11-07')).toBeNull();
    const colorsOf = (ymd: string) =>
      (screen.getByTestId(`month-grid-dots-${ymd}`).children as unknown as { props: { style: StyleProp<object> } }[]).map(
        (dot) => flat(dot.props.style).backgroundColor,
      );
    expect(colorsOf('2026-11-05')).toEqual(['#111111', '#222222', '#333333']);
    expect(colorsOf('2026-11-03')).toEqual([colors.skyInk]);
    // On the chosen day's fill the dots take the ink of the fill.
    expect(colorsOf('2026-11-04')).toEqual(scheme === 'light' ? ['#FFFFFF', '#FFFFFF'] : [colors.bg, colors.bg]);
  });
});

describe('what a screen reader hears', () => {
  it('says the long date, the number of items and whether the day is chosen', async () => {
    await renderThemed(grid({ selected: '2026-11-22', marks: { '2026-11-22': { count: 2 }, '2026-11-23': { count: 1 }, '2026-11-24': { colors: ['#000000'] } } }));
    expect(screen.getByLabelText('Sunday, 22 November 2026, 2 items, selected')).toBeTruthy();
    expect(screen.getByLabelText('Monday, 23 November 2026, 1 item')).toBeTruthy();
    expect(screen.getByLabelText('Tuesday, 24 November 2026, 1 item')).toBeTruthy();
    expect(screen.getByLabelText('Wednesday, 25 November 2026')).toBeTruthy();
  });

  it('says "selected" for a chosen day without marks', async () => {
    await renderThemed(grid({ selected: '2026-11-10' }));
    expect(screen.getByLabelText('Tuesday, 10 November 2026, selected')).toBeTruthy();
  });

  it('gives today the value "Today" and every day the role of a button', async () => {
    await renderThemed(grid());
    expect(day(TODAY).props.accessibilityValue).toEqual({ text: 'Today' });
    expect(day('2026-11-23').props.accessibilityValue).not.toMatchObject({ text: expect.anything() });
    expect(screen.getAllByRole('button').filter((node) => /^month-grid-day-/.test(String(node.props.testID)))).toHaveLength(42);
  });

  it('keeps the letters over the columns out of the reading order', async () => {
    await renderThemed(grid());
    expect(screen.queryAllByText('M')).toHaveLength(0);
    expect(screen.queryAllByText('M', { includeHiddenElements: true }).length).toBeGreaterThan(0);
  });

  it('announces the new month when it changes, not when it first appears', async () => {
    const announce = AccessibilityInfo.announceForAccessibility as jest.Mock;
    await renderThemed(<MonthGrid today={TODAY} />);
    expect(announce).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Next month' }));
    expect(announce).toHaveBeenCalledWith('December 2026');
  });
});

describe('choosing a day', () => {
  it('tells which day was pressed and plays a selection haptic', async () => {
    const onSelect = jest.fn();
    await renderThemed(grid({ onSelect }));
    await fireEvent.press(day('2026-11-18'));
    expect(onSelect).toHaveBeenCalledWith('2026-11-18');
    expect(Haptics.selectionAsync).toHaveBeenCalled();
  });

  it('moves to the other month when a day of it is pressed', async () => {
    const onSelect = jest.fn();
    const onMonthChange = jest.fn();
    await renderThemed(grid({ onSelect, onMonthChange }));
    await fireEvent.press(day('2026-12-02'));
    expect(onSelect).toHaveBeenCalledWith('2026-12-02');
    expect(onMonthChange).toHaveBeenCalledWith('2026-12-01');
    await fireEvent.press(day('2026-10-28'));
    expect(onMonthChange).toHaveBeenLastCalledWith('2026-10-01');
  });

  it('works controlled by the screen', async () => {
    function Screen() {
      const [selected, setSelected] = useState<string | null>(null);
      return <MonthGrid month="2026-11-01" today={TODAY} selected={selected} onSelect={setSelected} />;
    }
    await renderThemed(<Screen />);
    await fireEvent.press(day('2026-11-09'));
    expect(screen.getByLabelText('Monday, 9 November 2026, selected')).toBeTruthy();
    expect(flat(circle('2026-11-09').props.style)).toMatchObject({ backgroundColor: lightColors.lagoon });
    await fireEvent.press(day('2026-11-11'));
    expect(screen.queryByLabelText('Monday, 9 November 2026, selected')).toBeNull();
  });
});

describe('changing the month', () => {
  it('moves with the header chevrons, keeping the month itself when it is not controlled', async () => {
    const onMonthChange = jest.fn();
    await renderThemed(<MonthGrid today={TODAY} selected="2026-11-10" onMonthChange={onMonthChange} />);
    expect(screen.getByRole('header', { name: 'November 2026' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Next month' }));
    expect(onMonthChange).toHaveBeenLastCalledWith('2026-12-01');
    expect(screen.getByRole('header', { name: 'December 2026' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByRole('header', { name: 'January 2027' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Previous month' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Previous month' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Previous month' }));
    expect(screen.getByRole('header', { name: 'October 2026' })).toBeTruthy();
    expect(onMonthChange).toHaveBeenLastCalledWith('2026-10-01');
  });

  it('starts at the month of the chosen day, else this month', async () => {
    const first = await renderThemed(<MonthGrid today={TODAY} selected="2027-03-14" />);
    expect(screen.getByRole('header', { name: 'March 2027' })).toBeTruthy();
    await first.unmount();
    await renderThemed(<MonthGrid today={TODAY} />);
    expect(screen.getByRole('header', { name: 'November 2026' })).toBeTruthy();
  });

  it('shows what the screen says when it is controlled, and does not move by itself', async () => {
    const onMonthChange = jest.fn();
    await renderThemed(grid({ onMonthChange }));
    await fireEvent.press(screen.getByRole('button', { name: 'Next month' }));
    expect(onMonthChange).toHaveBeenCalledWith('2026-12-01');
    expect(screen.getByRole('header', { name: 'November 2026' })).toBeTruthy();
  });

  it('accepts a month as "YYYY-MM"', async () => {
    await renderThemed(<MonthGrid month="2027-02" today={TODAY} />);
    expect(screen.getByRole('header', { name: 'February 2027' })).toBeTruthy();
    expect(day('2027-02-01')).toBeTruthy();
  });

  const swipeTo = (translationX: number, velocityX = 0) =>
    act(async () => {
      fireGestureHandler(getByGestureTestId('month-grid-swipe'), [
        { state: State.BEGAN, translationX: 0, velocityX: 0 },
        { state: State.ACTIVE, translationX: 0, velocityX: 0 },
        { translationX, velocityX },
        { state: State.END, translationX, velocityX },
      ]);
      jest.advanceTimersByTime(0);
    });

  it('goes to the next month on a swipe to the left and the previous on a swipe to the right', async () => {
    const onMonthChange = jest.fn();
    await renderThemed(grid({ onMonthChange }));
    await swipeTo(-90);
    expect(onMonthChange).toHaveBeenLastCalledWith('2026-12-01');
    await swipeTo(90);
    expect(onMonthChange).toHaveBeenLastCalledWith('2026-10-01');
    expect(onMonthChange).toHaveBeenCalledTimes(2);
  });

  it('counts a quick flick, and ignores a short slow drag', async () => {
    const onMonthChange = jest.fn();
    await renderThemed(grid({ onMonthChange }));
    await swipeTo(-20, -900);
    expect(onMonthChange).toHaveBeenCalledTimes(1);
    await swipeTo(-20, -100);
    expect(onMonthChange).toHaveBeenCalledTimes(1);
  });

  it('slides the new month in over 200 ms, from the side it came from', async () => {
    await renderThemed(<MonthGrid today={TODAY} />);
    expect(getAnimatedStyle(screen.getByTestId('month-grid-days'))).toMatchObject({ opacity: 1 });
    await fireEvent.press(screen.getByRole('button', { name: 'Next month' }));
    await settle(50);
    const started = getAnimatedStyle(screen.getByTestId('month-grid-days')) as { opacity: number; transform: { translateX: number }[] };
    expect(started.opacity).toBeLessThan(1);
    expect(started.transform[0].translateX).toBeGreaterThan(0);
    await settle(duration.fade + 50);
    const done = getAnimatedStyle(screen.getByTestId('month-grid-days')) as { opacity: number; transform: { translateX: number }[] };
    expect(done.opacity).toBe(1);
    expect(done.transform[0].translateX).toBe(0);
    await fireEvent.press(screen.getByRole('button', { name: 'Previous month' }));
    await settle(50);
    const back = getAnimatedStyle(screen.getByTestId('month-grid-days')) as { transform: { translateX: number }[] };
    expect(back.transform[0].translateX).toBeLessThan(0);
    await settle(duration.fade + 50);
  });

  it('only fades under Reduce Motion', async () => {
    await renderThemed(<MonthGrid today={TODAY} />, { reduceMotion: true });
    await fireEvent.press(screen.getByRole('button', { name: 'Next month' }));
    await settle(50);
    const started = getAnimatedStyle(screen.getByTestId('month-grid-days')) as { opacity: number; transform: { translateX: number }[] };
    expect(started.opacity).toBeLessThan(1);
    expect(started.transform[0].translateX).toBe(0);
    await settle(duration.fade + 50);
    expect(getAnimatedStyle(screen.getByTestId('month-grid-days'))).toMatchObject({ opacity: 1 });
  });
});

describe('the earliest and latest day', () => {
  it('dims and blocks the days outside the range', async () => {
    const onSelect = jest.fn();
    await renderThemed(grid({ onSelect, minDate: '2026-11-10', maxDate: '2026-11-20' }));
    expect(day('2026-11-09').props.accessibilityState).toMatchObject({ disabled: true });
    expect(day('2026-11-21').props.accessibilityState).toMatchObject({ disabled: true });
    expect(day('2026-11-10').props.accessibilityState).toMatchObject({ disabled: false });
    expect(day('2026-11-20').props.accessibilityState).toMatchObject({ disabled: false });
    expect(flat(circle('2026-11-09').props.style)).toMatchObject({ opacity: 0.4 });
    expect(flat(circle('2026-11-15').props.style)).toMatchObject({ opacity: 1 });
    await fireEvent.press(day('2026-11-09'));
    await fireEvent.press(day('2026-11-21'));
    expect(onSelect).not.toHaveBeenCalled();
    await fireEvent.press(day('2026-11-10'));
    expect(onSelect).toHaveBeenCalledWith('2026-11-10');
  });

  it('takes the day of an ISO text', async () => {
    await renderThemed(grid({ minDate: '2026-11-10T14:00:00+05:00' }));
    expect(day('2026-11-09').props.accessibilityState).toMatchObject({ disabled: true });
    expect(day('2026-11-10').props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('stops the chevrons and the swipe at the first and last month that has a day to choose', async () => {
    const onMonthChange = jest.fn();
    await renderThemed(grid({ onMonthChange, minDate: '2026-11-10', maxDate: '2026-11-20' }));
    expect(screen.getByRole('button', { name: 'Previous month' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByRole('button', { name: 'Next month' }).props.accessibilityState).toMatchObject({ disabled: true });
    await swipeBoth();
    expect(onMonthChange).not.toHaveBeenCalled();
  });

  async function swipeBoth() {
    for (const translationX of [-90, 90]) {
      await act(async () => {
        fireGestureHandler(getByGestureTestId('month-grid-swipe'), [
          { state: State.BEGAN, translationX: 0, velocityX: 0 },
          { state: State.ACTIVE, translationX: 0, velocityX: 0 },
          { translationX },
          { state: State.END, translationX },
        ]);
        jest.advanceTimersByTime(0);
      });
    }
  }

  it('lets a chevron through when the next month has days to choose', async () => {
    await renderThemed(grid({ maxDate: '2026-12-01' }));
    expect(screen.getByRole('button', { name: 'Next month' }).props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('shown months before minDate: only the chevron towards the range works, and it reaches a day that can be chosen', async () => {
    const onSelect = jest.fn();
    await renderThemed(<MonthGrid selected="2026-08-15" today={TODAY} minDate="2026-11-23" onSelect={onSelect} />);
    expect(screen.getByRole('header', { name: 'August 2026' })).toBeTruthy();
    const previous = screen.getByRole('button', { name: 'Previous month' });
    expect(previous.props.accessibilityState).toMatchObject({ disabled: true });
    const next = () => screen.getByRole('button', { name: 'Next month' });
    expect(next().props.accessibilityState).toMatchObject({ disabled: false });
    for (const title of ['September 2026', 'October 2026', 'November 2026']) {
      await fireEvent.press(next());
      expect(screen.getByRole('header', { name: title })).toBeTruthy();
    }
    expect(screen.getByRole('button', { name: 'Previous month' }).props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(day('2026-11-24'));
    expect(onSelect).toHaveBeenCalledWith('2026-11-24');
  });

  it('shown months after maxDate: only the chevron towards the range works, and it reaches a day that can be chosen', async () => {
    const onSelect = jest.fn();
    const onMonthChange = jest.fn();
    await renderThemed(
      <MonthGrid selected="2027-03-15" today={TODAY} maxDate="2026-11-21" onSelect={onSelect} onMonthChange={onMonthChange} />,
    );
    expect(screen.getByRole('header', { name: 'March 2027' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next month' }).props.accessibilityState).toMatchObject({ disabled: true });
    for (let i = 0; i < 4; i += 1) await fireEvent.press(screen.getByRole('button', { name: 'Previous month' }));
    expect(screen.getByRole('header', { name: 'November 2026' })).toBeTruthy();
    expect(onMonthChange).toHaveBeenLastCalledWith('2026-11-01');
    expect(screen.getByRole('button', { name: 'Next month' }).props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(day('2026-11-20'));
    expect(onSelect).toHaveBeenCalledWith('2026-11-20');
  });
});

describe('the ref, for dragging an item to another day', () => {
  /** The mock view of Jest has no screen: give the days a place, 350 pt wide, 100 pt from the left and 200 from the top. */
  function placeDays() {
    jest.spyOn(View.prototype as unknown as { measureInWindow: () => void }, 'measureInWindow').mockImplementation(((
      callback: (x: number, y: number, width: number, height: number) => void,
    ) => callback(100, 200, 350, 264)) as never);
  }

  it('measures a day, finds the day under a point and drops on it', async () => {
    placeDays();
    const ref = createRef<MonthGridHandle>();
    const onDropOnDay = jest.fn();
    await renderThemed(<MonthGrid ref={ref} month="2026-11-01" today={TODAY} onDropOnDay={onDropOnDay} />);
    await act(async () => {
      await ref.current!.refreshFrame();
    });
    // Monday 26 October is the first cell; Sunday 22 November is in the fourth row, last column.
    expect(ref.current!.measureDay('2026-10-26')).toEqual({ x: 100, y: 200, width: 50, height: 44 });
    expect(ref.current!.measureDay('2026-11-22')).toEqual({ x: 400, y: 332, width: 50, height: 44 });
    expect(ref.current!.measureDay('2027-02-01')).toBeNull();
    expect(ref.current!.dayAt(405, 340)).toBe('2026-11-22');
    expect(ref.current!.dayAt(101, 201)).toBe('2026-10-26');
    expect(ref.current!.dayAt(99, 300)).toBeNull();
    expect(ref.current!.dayAt(300, 199)).toBeNull();
    expect(ref.current!.dayAt(300, 465)).toBeNull();
    expect(ref.current!.drop(405, 340)).toBe('2026-11-22');
    expect(onDropOnDay).toHaveBeenCalledWith('2026-11-22');
    expect(ref.current!.drop(10, 10)).toBeNull();
    expect(onDropOnDay).toHaveBeenCalledTimes(1);
  });

  it('does not drop on a day that cannot be chosen', async () => {
    placeDays();
    const ref = createRef<MonthGridHandle>();
    const onDropOnDay = jest.fn();
    await renderThemed(<MonthGrid ref={ref} month="2026-11-01" today={TODAY} minDate="2026-11-10" onDropOnDay={onDropOnDay} />);
    await act(async () => {
      await ref.current!.refreshFrame();
    });
    expect(ref.current!.drop(101, 201)).toBeNull();
    expect(onDropOnDay).not.toHaveBeenCalled();
  });

  it('knows no place before the grid has been measured', async () => {
    const ref = createRef<MonthGridHandle>();
    await renderThemed(<MonthGrid ref={ref} month="2026-11-01" today={TODAY} />);
    expect(ref.current!.measureDay('2026-11-22')).toBeNull();
    expect(ref.current!.dayAt(1, 1)).toBeNull();
  });
});

describe('a Sunday-first week', () => {
  it('starts the rows on Sunday and the letters with S', async () => {
    await renderThemed(grid({ weekStartsOn: 0 }));
    const all = screen.getAllByTestId(/^month-grid-day-/);
    expect(all[0].props.testID).toBe('month-grid-day-2026-11-01');
    expect(screen.getAllByText('S', { includeHiddenElements: true }).length).toBeGreaterThanOrEqual(2);
  });
});

describe('with the real clock', () => {
  it('rings today in Maldives when no day is given', async () => {
    jest.setSystemTime(Date.UTC(2026, 10, 22, 19, 30));
    await renderThemed(<MonthGrid month="2026-11-01" />);
    // 19:30 UTC on the 22nd is 00:30 on the 23rd in Maldives.
    expect(flat(circle('2026-11-23').props.style)).toMatchObject({ borderWidth: 2 });
    expect(flat(circle('2026-11-22').props.style)).toMatchObject({ borderWidth: 0 });
  });
});

describe('colours', () => {
  it('uses the theme colours of both schemes for the chevrons', async () => {
    await renderThemed(grid(), { scheme: 'dark' });
    expect(flat(screen.getByTestId('month-grid-next').props.style)).toMatchObject({ backgroundColor: darkColors.fill, width: 44, height: 44 });
  });
});
