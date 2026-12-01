import { useEffect, useRef, useState } from 'react';
import { useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';

import { compareMonths, currentPeriodMonth, isMonthKey, shiftPeriod } from '@/features/opskit';
import { easing, useTheme } from '@/ui/theme';

import { SWAP_IN_MS, SWAP_OUT_MS, SWAP_TRAVEL_PT } from './motion';

/** Both phases of the swap run on the theme's ease (ADDITIONS.md 6.5). */
const LEAVE = { duration: SWAP_OUT_MS, easing: easing.ease };
const ARRIVE = { duration: SWAP_IN_MS, easing: easing.ease };

/** What the swap moves on the pane: how visible it is, and how far it is to the side (points). */
interface PaneMotion {
  opacity: number;
  transform: { translateX: number }[];
}

/**
 * The pane's animated style. A function of its own so that the handle it returns carries exactly this style: `Animated.View` takes
 * that, and not the wider type `ReturnType<typeof useAnimatedStyle>` gives (there the generic falls back to every style there is).
 */
function usePaneMotion(offset: SharedValue<number>) {
  return useAnimatedStyle((): PaneMotion => {
    // Out of place is out of sight: the pane is transparent by the time it has left.
    const gone = Math.min(1, Math.abs(offset.value) / SWAP_TRAVEL_PT);
    return { opacity: 1 - gone, transform: [{ translateX: offset.value }] };
  });
}

export interface PeriodSwap {
  /** The period on screen, "YYYY-MM": the one the stepper, the export and what is drawn read. */
  month: string;
  /**
   * The period that was asked for: another one only while a swap runs. Read it too, so the new period is on its way from the
   * server before it is on screen.
   */
  coming: string;
  /** For the stepper's `onChange`. */
  to: (next: string) => void;
  /** True while the old period is on its way out: until the new one is in, the pane takes no presses. */
  leaving: boolean;
  /** For the pane's `style`, in an array: `style={[swap.paneStyle]}`. How far the pane is to the side, and how visible. */
  paneStyle: ReturnType<typeof usePaneMotion>;
}

export interface PeriodSwapOptions {
  /**
   * The last period the arrows may reach. Default: the running period. Give the stepper the same value: a press that lands
   * while a swap runs is worked out from the period still on screen, and must not go past this one.
   */
  max?: string | null;
  /**
   * How long the old period takes to leave before the period on screen changes. Default: 160 ms. A test passes a longer one to
   * look at a screen in the middle of a swap without a clock of its own.
   */
  outMs?: number;
}

/**
 * The period swap of the ledger screen (ADDITIONS.md 6.5, "Period ‹ ›"): the pane fades and slides 24 pt to the side in 160 ms, the
 * period on screen changes, and the new one slides back in from the other side in 260 ms. The hero card, the search field and the
 * lists stay mounted the whole time, as in the mockup: nothing is doubled, so the search keeps its keyboard and the gauge moves from
 * one ratio to the next instead of filling again. Under Reduce Motion the swap is instant.
 *
 * The kit's stepper is controlled: it works the next period out from the period on screen. So this hook owns that period (`month`):
 * it changes when the pane swaps, a moment after the arrow was pressed, and everything on screen reads it. Two quick presses of the
 * same arrow are two periods.
 */
export function usePeriodSwap(initial: string, { max, outMs = SWAP_OUT_MS }: PeriodSwapOptions = {}): PeriodSwap {
  const { reduceMotion } = useTheme();
  const [month, setMonth] = useState(initial);
  const [coming, setComing] = useState(initial);
  const [leaving, setLeaving] = useState(false);
  const last = max === null ? null : (max ?? currentPeriodMonth());

  // Where the swap is going: the same as `coming`, in a ref for the timer that finishes it. And where it is now.
  const wanted = useRef(initial);
  const stage = useRef<'idle' | 'out' | 'in'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** How far the pane is to the side, in points: 0 in place, 24 fully out (and transparent). */
  const offset = useSharedValue(0);

  // A screen that goes away mid-swap sets no state after it.
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  const aim = (period: string) => {
    wanted.current = period;
    setComing(period);
  };
  const within = (value: string) => last === null || compareMonths(value, last) <= 0;

  const to = (next: string) => {
    if (!isMonthKey(next)) return;

    if (stage.current === 'out') {
      // The stepper worked `next` out from the period still on screen, so the same arrow again asks for one more period beyond the
      // one on its way, and the other arrow for a period on the far side of the one on screen.
      const onItsWay = wanted.current;
      const asked = next === onItsWay ? shiftPeriod(onItsWay, compareMonths(onItsWay, month) < 0 ? -1 : 1) : next;
      if (within(asked)) aim(asked);
      return;
    }

    if (next === month || !within(next)) {
      aim(month);
      if (timer.current !== null) {
        clearTimeout(timer.current);
        timer.current = null;
      }
      stage.current = 'idle';
      return;
    }

    aim(next);
    if (reduceMotion) {
      offset.value = 0;
      setLeaving(false);
      setMonth(next);
      return;
    }

    // Back to an earlier period the pane leaves to the right and the new one arrives from the left; forward, the other way.
    const shown = month;
    offset.value = withTiming((compareMonths(next, shown) < 0 ? 1 : -1) * SWAP_TRAVEL_PT, LEAVE);
    setLeaving(true);
    stage.current = 'out';
    // A swap that starts while the last one is still arriving ends that one's timer first: left running, it would mark this
    // swap idle during its leave phase, and the next press would be swallowed.
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    timer.current = setTimeout(
      () => {
        offset.value = (compareMonths(wanted.current, shown) < 0 ? -1 : 1) * SWAP_TRAVEL_PT;
        offset.value = withTiming(0, ARRIVE);
        setLeaving(false);
        setMonth(wanted.current);
        stage.current = 'in';
        timer.current = setTimeout(
          () => {
            timer.current = null;
            stage.current = 'idle';
          },
          SWAP_IN_MS,
        );
      },
      outMs,
    );
  };

  const paneStyle = usePaneMotion(offset);

  return { month, coming, to, leaving, paneStyle };
}
