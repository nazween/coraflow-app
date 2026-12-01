import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

import { Text, type TextProps } from '@/ui/primitives/Text';
import { duration, easing, resolveEasing, useTheme } from '@/ui/theme';

/**
 * A whole number or a fixed number of decimals, with a comma between thousands: 1234.5 with 1 decimal is "1,234.5".
 * Written by hand, not with Intl, so it gives the same text on every phone. A negative number keeps its minus sign
 * unless it rounds to zero.
 */
export function formatCount(value: number, decimals = 0): string {
  if (!Number.isFinite(value)) return '';
  const fixed = Math.abs(value).toFixed(Math.max(0, decimals));
  const [whole, fraction] = fixed.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const text = fraction === undefined ? grouped : `${grouped}.${fraction}`;
  return value < 0 && Number(fixed) !== 0 ? `-${text}` : text;
}

export interface CountUpProps extends Omit<TextProps, 'children' | 'tone' | 'role'> {
  /** The number to end on. */
  value: number;
  /** Where the first count starts (default 0). Later changes count on from what is showing. */
  from?: number;
  /** Writes the number while it counts and when it is done. Default: formatCount(n, decimals). */
  format?: (value: number) => string;
  /** Decimals for the default format. */
  decimals?: number;
  /** The type role (default "numeralL", 40 pt). */
  role?: TextProps['role'];
  /** The ink (default "lagoon"). */
  tone?: TextProps['tone'];
  /** How long the count takes in milliseconds (default 500, the mockup's count-up). */
  duration?: number;
  /** Turn the count off and show the value at once. Reduce Motion does the same. */
  animate?: boolean;
  /**
   * Tell a screen reader the new number, once, when the value changes after the first render (for a number the person is
   * watching, such as an amount that follows a choice). Not for a screen full of cards: each of those is read on focus.
   */
  announce?: boolean;
}

/**
 * A number that counts up to its value in 500 ms, slowing down towards the end (the theme's ease-out curve), in
 * Roboto SemiBold numerals with equal-width digits so the text does not jiggle. A new value counts on from the number
 * showing. Under Reduce Motion, or with `animate={false}`, the value is simply there.
 *
 * Screen readers get the final value, once: the label is set from the start and does not change while the digits
 * run, so nothing is read out mid-count. With `announce`, a value that changes while the screen is open is also
 * announced, once, as the number it ends on.
 *
 * The digits are written from a frame loop on the JS thread: a React Native Text cannot be animated on the UI thread,
 * and a handful of numerals on a screen cost nothing.
 */
export function CountUp({
  value,
  from = 0,
  format,
  decimals = 0,
  role = 'numeralL',
  tone = 'lagoon',
  duration: ms = duration.countUp,
  animate = true,
  announce = false,
  accessibilityLabel,
  ...rest
}: CountUpProps) {
  const { reduceMotion } = useTheme();
  const counts = animate && !reduceMotion && ms > 0 && Number.isFinite(value);

  // `shown` is the number on screen right now, which the loop starts from, so a new value counts on from here.
  // `frame` is the same number while the loop runs, and null when the value itself is showing.
  const shown = useRef<number>(counts ? from : value);
  const [frame, setFrame] = useState<number | null>(counts && from !== value ? from : null);

  useEffect(() => {
    if (!counts) {
      shown.current = value;
      return undefined;
    }
    const start = shown.current;
    if (start === value) {
      setFrame(null);
      return undefined;
    }
    const ease = resolveEasing(easing.ease);
    const began = Date.now();
    let handle: ReturnType<typeof requestAnimationFrame> | undefined;

    const step = () => {
      const k = Math.min(1, (Date.now() - began) / ms);
      const next = k >= 1 ? value : start + (value - start) * ease(k);
      shown.current = next;
      setFrame(k >= 1 ? null : next);
      handle = k < 1 ? requestAnimationFrame(step) : undefined;
    };
    handle = requestAnimationFrame(step);

    return () => {
      if (handle !== undefined) cancelAnimationFrame(handle);
    };
  }, [value, counts, ms]);

  const write = (n: number) => (format ? format(n) : formatCount(n, decimals));
  const text = write(counts && frame !== null ? frame : value);
  // The label is the final text, not the frame on screen.
  const final = write(value);
  const spoken = accessibilityLabel ?? final;

  // One announcement per new value, never one per frame, and none for the first render (focus reads that).
  const announced = useRef(spoken);
  useEffect(() => {
    if (announced.current === spoken) return;
    announced.current = spoken;
    if (announce && spoken !== '') AccessibilityInfo.announceForAccessibility(spoken);
  }, [spoken, announce]);

  return (
    <Text role={role} tone={tone} tabular accessibilityLabel={spoken} {...rest}>
      {text}
    </Text>
  );
}
