import type { ViewStyle } from 'react-native';

import type { Theme } from '@/ui';

/**
 * The padding of a list row. The rows of this module (a link with a live sub-line, a switch, a person, the stepper) are drawn
 * here because they hold things the kit's `Row` cannot (a skeleton in place of the sub-line, a stepper, a remove button); they
 * keep the kit's own numbers (the mockup's ".row": 10 above and below, 16 before, 14 after) so that they line up with a `Row` in
 * the same card.
 */
const PAD_V = 10;
const PAD_END = 14;

export function rowStyle(space: Theme['space'], disabled = false): ViewStyle {
  return {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: space.rowMinHeight,
    paddingTop: PAD_V,
    paddingBottom: PAD_V,
    paddingStart: space.lg,
    paddingEnd: PAD_END,
    opacity: disabled ? 0.5 : 1,
  };
}
