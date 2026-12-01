import React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

import type { MvtInput } from '@/features/datetime';

import { compareMonths, currentPeriodMonth, isMonthKey, periodCaption, periodLabel, shiftPeriod } from './period';
import { StepperBar } from './StepperBar';

export interface PeriodStepperProps {
  /** The period, "YYYY-MM": named by the month whose 20th ends it ("2026-12" is 21 Nov to 20 Dec). */
  value: string;
  onChange: (value: string) => void;
  /**
   * The last period the next arrow may reach. Default: the running period, so the arrow is dimmed on it. Pass `null` for no
   * limit, or a month text for another one.
   */
  max?: string | null;
  /** The first period the previous arrow may reach. Default: none. */
  min?: string | null;
  /**
   * The small line under the label. Default: "This period · day 2 of 30" for the running period, "Closed" for an earlier one and
   * "Not started" for a later one. Pass a text to say something else, or `null` to show none.
   */
  caption?: string | null;
  /** The moment the default max and caption are worked out from. Default: the real clock. */
  now?: MvtInput;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Steps through the 21st-to-20th periods of the attendance sheets, the city ledger and the TripAdvisor history, with the
 * look of the mockup's city-ledger screen: "21 Nov – 20 Dec" between two 44 pt arrows, and the day of the period under it. The
 * value is a month text, "YYYY-MM", the same in the API and in query keys.
 *
 *     const [period, setPeriod] = useState(currentPeriodMonth());
 *     <PeriodStepper value={period} onChange={setPeriod} />
 *
 * The screen swaps its content when `onChange` fires; the stepper itself only changes its words. The mockup places it with a
 * 12 pt margin above and below and 16 on the sides: give that through `style`.
 */
export function PeriodStepper({ value, onChange, max, min, caption, now, style, testID = 'period-stepper' }: PeriodStepperProps) {
  const valid = isMonthKey(value);
  const upper = max === null ? null : (max ?? currentPeriodMonth(now));
  const lower = min ?? null;

  const canGoNext = valid && (upper === null || (isMonthKey(upper) && compareMonths(value, upper) < 0));
  const canGoPrevious = valid && (lower === null || (isMonthKey(lower) && compareMonths(value, lower) > 0));

  return (
    <StepperBar
      testID={testID}
      style={style}
      label={valid ? periodLabel(value) : '–'}
      caption={caption === undefined ? (valid ? periodCaption(value, now) : null) : caption}
      previousLabel="Previous period"
      nextLabel="Next period"
      canGoPrevious={canGoPrevious}
      canGoNext={canGoNext}
      onPrevious={() => onChange(shiftPeriod(value, -1))}
      onNext={() => onChange(shiftPeriod(value, 1))}
    />
  );
}
