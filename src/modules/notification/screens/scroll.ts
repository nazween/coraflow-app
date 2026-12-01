import type { View } from 'react-native';

/** How far below the bar a revealed row is placed. */
export const REVEAL_MARGIN = 12;

export interface RevealGeometry {
  /** Where the row starts and how tall it is, in window coordinates. */
  rowTop: number;
  rowHeight: number;
  /** The part of the window the content is visible in: under the bar, above the tab bar. */
  viewTop: number;
  viewBottom: number;
  /** How far the content is scrolled now. */
  scrollY: number;
  margin?: number;
}

/**
 * Where to scroll so that a row is in view under the bar, or null when it already is whole. The row is placed `margin` below
 * the bar. Never negative: the top of the content is as far as it goes.
 */
export function revealTarget({ rowTop, rowHeight, viewTop, viewBottom, scrollY, margin = REVEAL_MARGIN }: RevealGeometry): number | null {
  const numbers = [rowTop, rowHeight, viewTop, viewBottom, scrollY];
  if (!numbers.every(Number.isFinite)) return null;
  if (rowTop >= viewTop && rowTop + rowHeight <= viewBottom) return null;
  return Math.max(0, scrollY + (rowTop - viewTop) - margin);
}

/** The two methods of a scroll view this file uses (the ref of an `Animated.ScrollView` has them). */
export interface ScrollLike {
  measureInWindow: (callback: (x: number, y: number, width: number, height: number) => void) => void;
  scrollTo: (options: { x?: number; y?: number; animated?: boolean }) => void;
}

export interface RevealRequest {
  element: View | null;
  scrollView: ScrollLike | null;
  /** The bar's height and the room under the content (the tab bar), which hide what lies beneath them. */
  topInset: number;
  bottomInset: number;
  /** Read when the measures are in, so it is the position of that moment. */
  currentY: () => number;
  animated: boolean;
}

/**
 * Scrolls a scroll view so that `element` (a row somewhere in its content) is in view. It measures both on the screen, so it
 * does not depend on how deep the row sits in the content. Never throws: a view that cannot be measured is left where it is.
 */
export function revealInScroll({ element, scrollView, topInset, bottomInset, currentY, animated }: RevealRequest): void {
  if (!element || !scrollView) return;
  try {
    element.measureInWindow((_x, rowTop, _width, rowHeight) => {
      scrollView.measureInWindow((_sx, top, _sw, height) => {
        const target = revealTarget({
          rowTop,
          rowHeight,
          viewTop: top + topInset,
          viewBottom: top + height - bottomInset,
          scrollY: currentY(),
        });
        if (target !== null) scrollView.scrollTo({ y: target, animated });
      });
    });
  } catch {
    // Not being able to scroll to the row is not worth a message: the row is still in the list.
  }
}
