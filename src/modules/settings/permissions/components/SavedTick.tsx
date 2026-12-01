import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Icon, Spinner, Text, useTheme } from '@/ui';
import { duration, easing } from '@/ui/theme';

export type SaveStatus = 'idle' | 'saving' | 'saved';

/** How long the "Saved" tick stays: three counts of the numerals' duration (token based, so it follows the theme). */
export const SAVED_TICK_MS = duration.countUp * 3;

/** The spinner shows for at least this long before the tick (wave D rule 4.3.4: 500 ms, the theme's count-up duration). */
export const SAVING_MIN_MS = duration.countUp;

export type SaveResult<T> = { ok: true; value: T } | { ok: false; error: unknown };

/**
 * The state of a save that happens as a control is used: `saving` while the request is out (at least SAVING_MIN_MS), `saved` for a moment after it was
 * accepted, then `idle`. `run` never throws: it answers whether the work was accepted and, when not, the error, so the caller
 * can put its control back and tell the person. Nothing is set after the screen has gone.
 */
export function useSaveStatus() {
  const [status, setStatus] = useState<SaveStatus>('idle');
  const mounted = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current !== null) clearTimeout(timer.current);
    };
  }, []);

  const run = useCallback(async <T,>(work: () => Promise<T>): Promise<SaveResult<T>> => {
    if (timer.current !== null) clearTimeout(timer.current);
    setStatus('saving');
    const started = Date.now();
    try {
      const value = await work();
      if (mounted.current) {
        // The answer is returned at once; only the spinner is held to its minimum, so a fast save does not flash.
        const showSaved = () => {
          if (!mounted.current) return;
          setStatus('saved');
          timer.current = setTimeout(() => {
            if (mounted.current) setStatus('idle');
          }, SAVED_TICK_MS);
        };
        const left = SAVING_MIN_MS - (Date.now() - started);
        if (left > 0) timer.current = setTimeout(showSaved, left);
        else showSaved();
      }
      return { ok: true, value };
    } catch (error) {
      if (timer.current !== null) clearTimeout(timer.current);
      if (mounted.current) setStatus('idle');
      return { ok: false, error };
    }
  }, []);

  return { status, run, isMounted: () => mounted.current };
}

/**
 * The quiet confirmation beside a control that saves as it is used: a spinner while the request runs, then a tick and
 * "Saved". Idle draws nothing. The tick comes in over the soft morph duration, and under Reduce Motion it is simply there.
 * It is a polite live region, so a screen reader hears "Saved".
 */
export function SavedTick({ status, testID = 'saved-tick' }: { status: SaveStatus; testID?: string }) {
  const { color, space, reduceMotion } = useTheme();
  const entered = useSharedValue(reduceMotion ? 1 : 0);

  useEffect(() => {
    if (status !== 'saved') {
      entered.value = reduceMotion ? 1 : 0;
      return;
    }
    entered.value = reduceMotion ? 1 : withTiming(1, { duration: duration.morph, easing: easing.springSoft });
  }, [status, reduceMotion, entered]);

  const style = useAnimatedStyle(() => ({ opacity: entered.value, transform: [{ scale: 0.9 + 0.1 * entered.value }] }));

  if (status === 'idle') return null;

  if (status === 'saving') {
    return (
      <View testID={testID} accessible accessibilityLabel="Saving" accessibilityState={{ busy: true }}>
        <Spinner size={16} thickness={2} color={color.muted} />
      </View>
    );
  }
  return (
    <Animated.View
      testID={testID}
      accessible
      accessibilityRole="text"
      accessibilityLabel="Saved"
      accessibilityLiveRegion="polite"
      style={[{ flexDirection: 'row', alignItems: 'center', gap: space.xs }, style]}
    >
      <Icon name="check-circle" size={16} color={color.tealInk} />
      <Text role="caption" tone="tealInk">
        Saved
      </Text>
    </Animated.View>
  );
}
