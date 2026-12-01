/**
 * Motion and haptics shared by the two code-entry controls (PinDots and OtpBoxes): the shake of a wrong code, the
 * 45 ms stagger of a right one, and the haptic that goes with each. Internal to this folder.
 *
 * Every animation passes ReduceMotion.Never. The controls handle Reduce Motion themselves (the shake becomes a colour
 * flash, the pop is dropped, fades stay); Reanimated's own system handling would snap the fades instead.
 */
import { useEffect, useRef } from 'react';
import {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { duration, easing, haptic, useTheme } from '@/ui/theme';

/** Where a code is: still being typed, wrong (shake, red) or right (stagger, teal). */
export type CodeStatus = 'idle' | 'error' | 'ok';

/** The delay between one dot or box and the next when a right code is confirmed (the mockup's calc(var(--i)*45ms)). */
export const STAGGER_MS = 45;

/** The mockup's "shake" keyframes: the offset reached at 15, 30, 45, 60, 75 and 100 % of 360 ms. */
export const SHAKE_OFFSETS = [-10, 9, -7, 5, -3, 0] as const;
const SHAKE_STEPS_MS = [54, 54, 54, 54, 54, 90] as const;

/** How far a dot grows when the code is right (".pin-dots.ok .pin-dot::after{transform:scale(1.18)}"). */
export const OK_GROW = 0.18;

/** A timing config that ignores Reanimated's system Reduce Motion handling (see the file comment). */
export const timing = (ms: number, curve: keyof typeof easing = 'ease') => ({
  duration: ms,
  easing: easing[curve],
  reduceMotion: ReduceMotion.Never,
});

/** Runs the mockup's shake on a shared value: 360 ms in six steps that ease out and settle back at 0. */
function playShake(x: SharedValue<number>): void {
  x.value = withSequence(...SHAKE_OFFSETS.map((offset, i) => withTiming(offset, timing(SHAKE_STEPS_MS[i], 'shake'))));
}

/**
 * The haptics and the shake of a code. A digit added plays a "light" haptic; a wrong code plays "error" and shakes the
 * returned animated style (under Reduce Motion nothing travels: each item flashes its colour instead, see
 * useItemStatus); a right code plays "success". Each fires on the change, never on mount, and never again while the
 * state stays the same.
 */
export function useCodeFeedback(count: number, status: CodeStatus) {
  const { reduceMotion } = useTheme();
  const x = useSharedValue(0);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const lastCount = useRef(count);
  const lastStatus = useRef(status);

  useEffect(() => {
    if (count > lastCount.current) void haptic('light');
    lastCount.current = count;
  }, [count]);

  useEffect(() => {
    if (status === lastStatus.current) return;
    lastStatus.current = status;
    if (status === 'error') {
      void haptic('error');
      if (!reduceMotion) {
        playShake(x);
      }
    } else if (status === 'ok') {
      void haptic('success');
    }
  }, [status, reduceMotion, x]);

  return style;
}

/**
 * The animation state of one dot or box: `err` and `ok` are 0 to 1 and drive an overlay in the error or success
 * colour. A wrong code fades the error colour in; under Reduce Motion it blinks it instead (the colour flash that
 * replaces the shake). A right code fades the success colour in after index x 45 ms, so it runs along the row.
 */
export function useItemStatus(status: CodeStatus, index: number): { err: SharedValue<number>; ok: SharedValue<number> } {
  const { reduceMotion } = useTheme();
  const err = useSharedValue(0);
  const ok = useSharedValue(0);

  useEffect(() => {
    if (status === 'error') {
      err.value = reduceMotion
        ? withSequence(withTiming(1, timing(70)), withTiming(0.3, timing(90)), withTiming(1, timing(90)))
        : withTiming(1, timing(duration.fade));
    } else {
      err.value = withTiming(0, timing(duration.fade));
    }
    ok.value =
      status === 'ok' ? withDelay(index * STAGGER_MS, withTiming(1, timing(duration.fade))) : withTiming(0, timing(duration.fade));
  }, [status, index, reduceMotion, err, ok]);

  return { err, ok };
}
