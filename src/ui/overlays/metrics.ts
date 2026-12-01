/**
 * Measures of the floating layer that the mockup gives in pixels and the theme has no token for. They live in one
 * place because the tab bar, the toast and the action bar all stack above each other and have to agree.
 */

/** The mockup's ".tabbar": 66 pt high, 14 pt in from each side, 5 pt of padding around the five tabs. */
export const TAB_BAR_HEIGHT = 66;
export const TAB_BAR_SIDE = 14;
export const TAB_BAR_PADDING = 5;

/** The mockup's tab bar floats 22 pt above the bottom edge of a phone whose home indicator takes 34 pt. */
const TAB_BAR_MIN_BOTTOM = 22;
const HOME_INDICATOR_OVERLAP = 12;

/** How far above the bottom edge the tab bar floats: 22 pt, or the bottom inset less 12 pt where that is more. */
export function tabBarBottom(insetBottom: number): number {
  return Math.max(TAB_BAR_MIN_BOTTOM, insetBottom - HOME_INDICATOR_OVERLAP);
}

/** The gap between the top of the tab bar and the bottom of a toast: the mockup's toast sits at 108, the bar's top at 88. */
export const TOAST_GAP_ABOVE_TAB_BAR = 20;

/**
 * Space to leave at the bottom of a scrolling screen so that its last row clears the floating tab bar. The mockup's
 * ".edge-fade" is 130 pt tall; this is the bar plus its offset plus a 16 pt breath.
 */
export function tabBarClearance(insetBottom: number): number {
  return tabBarBottom(insetBottom) + TAB_BAR_HEIGHT + 16;
}

/** The mockup's ".au-bar" and ".ap-actions": 12 pt in from each side, 28 pt above the bottom edge. */
export const ACTION_BAR_SIDE = 12;
export const ACTION_BAR_BOTTOM = 28;
/** How far the glass of a sheet sits in from the screen edges (".sheet" left, right and bottom 8 pt, top below the status bar). */
export const SHEET_GAP = 8;
