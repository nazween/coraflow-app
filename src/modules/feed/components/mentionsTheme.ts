/**
 * The colours of the guest-mentions card (X-APP-06): the website's emerald as a pair of tokens, one for light and one for
 * dark, and the three medals.
 *
 * They live here and not in `src/ui/theme/color.ts` because the Feed task does not own the theme folder; the shape is the
 * same as a theme token (a record per scheme with identical keys), so they can move there without changing a card. Each
 * pair was checked by `mentionsTheme.test.ts` against the surfaces it is drawn on: text at 4.5:1, the bar (a graphic) at 3:1.
 *
 * The header is the website's emerald gradient, a little deeper in light so that white text holds 4.5:1 on both stops
 * (the website's own emerald-500 would give 2.5:1). The bar fades down the ranks by opacity, so its base colour is the one
 * that has to hold 3:1.
 */
import { useTheme, type ColorSchemeName } from '@/ui';

export interface MentionsColors {
  /** The leader's bar; the places below it are paler. A graphic: 3:1 on the card. */
  bar: string;
  /** The empty part of a bar, and the count chip's wash. */
  track: string;
  /** Text and icons drawn on the card or on `tint`: counts and the "Show all" button. 4.5:1. */
  ink: string;
  /** The wash under the count chip and under the "Show all" button when it is pressed. */
  tint: string;
  /** The two stops of the header gradient, top left to bottom right. */
  headerFrom: string;
  headerTo: string;
  /** Text on the header (4.5:1 on both stops) and its quieter sibling for the period and the labels. */
  headerInk: string;
  headerInkSoft: string;
  /** The "Guest mentions" chip on the header. */
  chipFill: string;
  chipInk: string;
}

export const mentionsColors: Readonly<Record<ColorSchemeName, MentionsColors>> = {
  light: {
    bar: '#059669',
    track: 'rgba(5,150,105,0.14)',
    ink: '#047857',
    tint: '#ECFDF5',
    headerFrom: '#07805C',
    headerTo: '#04664A',
    headerInk: '#FFFFFF',
    headerInkSoft: '#ECFDF5',
    chipFill: '#ECFDF5',
    chipInk: '#065F46',
  },
  dark: {
    bar: '#34D399',
    track: 'rgba(52,211,153,0.16)',
    ink: '#6EE7B7',
    tint: 'rgba(16,185,129,0.16)',
    headerFrom: '#047857',
    headerTo: '#065F46',
    headerInk: '#FFFFFF',
    headerInkSoft: '#D1FAE5',
    chipFill: '#ECFDF5',
    chipInk: '#065F46',
  },
};

/** A medal: two stops of a metal and the dark ink of its number. The same in both schemes, because the disc is opaque. */
export interface MedalColors {
  from: string;
  to: string;
  ink: string;
}

export const medalColors: Readonly<Record<'gold' | 'silver' | 'bronze', MedalColors>> = {
  gold: { from: '#F7D56B', to: '#E5AE20', ink: '#3A2800' },
  silver: { from: '#DDE3EA', to: '#B4BFCB', ink: '#26303B' },
  bronze: { from: '#EDB48A', to: '#C98450', ink: '#3F1E0B' },
};

/** The emerald of the card for the scheme the app is in. */
export function useMentionsColors(): MentionsColors {
  return mentionsColors[useTheme().scheme];
}
