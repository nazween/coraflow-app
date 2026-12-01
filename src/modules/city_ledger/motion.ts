import { withTiming } from 'react-native-reanimated';

import { easing } from '@/ui/theme';

/**
 * The numbers of the entrance motions of the ledger screen, in one place (ADDITIONS.md 6.5).
 *
 * Each one is a fade or a slide of a few points, never more. Reduce Motion (`theme.reduceMotion`) is applied by the code that uses
 * these: a fade stays and its wait goes, travel goes.
 */

/** "Screen arrives": the banner fades in after the gauge has filled (500 ms in), 300 ms into it. */
export const BANNER_DELAY_MS = 300;
/** How long the banner's fade is. */
export const BANNER_FADE_MS = 220;
/** "Segment change (admin)": the pane fades in. */
export const PANE_FADE_MS = 220;

/** "Period ‹ ›": the pane leaves in 160 ms and the new period arrives in 260 ms. */
export const SWAP_OUT_MS = 160;
export const SWAP_IN_MS = 260;
/** How far the pane travels to the side while it leaves, and from where the new period arrives. */
export const SWAP_TRAVEL_PT = 24;

/** The timing of a fade of `ms`: on the theme's ease, the mockup's `--ease`. */
export function fadeTiming(ms: number): { duration: number; easing: typeof easing.ease } {
  return { duration: ms, easing: easing.ease };
}

/** A fade to fully visible: for a shared value that starts at 0. */
export function fadeFullyIn(ms: number) {
  return withTiming(1, fadeTiming(ms));
}
