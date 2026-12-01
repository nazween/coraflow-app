import React, { useMemo } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

import { compareMonths, isMonthKey, monthLabel, shiftMonth } from './period';
import { StepperBar } from './StepperBar';

export interface MonthStepperProps {
  /** The calendar month, "YYYY-MM". */
  value: string;
  onChange: (value: string) => void;
  /** The last month the next arrow may reach. Default: none. */
  max?: string | null;
  /** The first month the previous arrow may reach. Default: none. */
  min?: string | null;
  /**
   * The months that have data, when not every month does (the transport module's `available_months`). The arrows then jump to the
   * nearest month in the list before or after `value`, in whatever order the list is, and skip months that are not in it.
   * `min` and `max` still apply.
   */
  months?: readonly string[];
  /** A small line under the month, such as "Locked". Default: none. */
  caption?: string | null;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Steps through calendar months with two 44 pt arrows: "November 2026". The value is a month text, "YYYY-MM". The look is the
 * period stepper's (see PeriodStepper), so a screen can swap one for the other.
 *
 *     <MonthStepper value={month} onChange={setMonth} months={data.available_months} />
 *
 * Without `months` a step goes to the next calendar month; with it, to the next month that is in the list.
 */
export function MonthStepper({ value, onChange, max, min, months, caption, style, testID = 'month-stepper' }: MonthStepperProps) {
  const valid = isMonthKey(value);

  // The month each arrow leads to, or null when it leads nowhere.
  const { previous, next } = useMemo(() => {
    if (!valid) return { previous: null, next: null };
    const within = (month: string) =>
      (!min || !isMonthKey(min) || compareMonths(month, min) >= 0) && (!max || !isMonthKey(max) || compareMonths(month, max) <= 0);

    if (months === undefined) {
      const before = shiftMonth(value, -1);
      const after = shiftMonth(value, 1);
      return { previous: within(before) ? before : null, next: within(after) ? after : null };
    }

    const known = [...new Set(months.filter(isMonthKey))].filter(within).sort(compareMonths);
    const earlier = known.filter((month) => compareMonths(month, value) < 0);
    const later = known.filter((month) => compareMonths(month, value) > 0);
    return { previous: earlier[earlier.length - 1] ?? null, next: later[0] ?? null };
  }, [valid, value, min, max, months]);

  return (
    <StepperBar
      testID={testID}
      style={style}
      label={valid ? monthLabel(value) : '–'}
      caption={caption}
      previousLabel="Previous month"
      nextLabel="Next month"
      canGoPrevious={previous !== null}
      canGoNext={next !== null}
      onPrevious={() => previous !== null && onChange(previous)}
      onNext={() => next !== null && onChange(next)}
    />
  );
}
