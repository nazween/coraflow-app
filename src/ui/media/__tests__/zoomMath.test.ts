import {
  DISMISS_DISTANCE,
  DISMISS_VELOCITY,
  DOUBLE_TAP_SCALE,
  MAX_SCALE,
  MIN_SCALE,
  PAGE_VELOCITY,
  REST,
  clampScale,
  clampZoom,
  doubleTapZoom,
  dragOpacity,
  dragScale,
  fitSize,
  isZoomed,
  maxTranslation,
  pageAfterDrag,
  pageRest,
  pagerPosition,
  pinchZoom,
  shouldDismiss,
  zoomAbout,
  type Size,
} from '../zoomMath';

/** A phone-sized screen. */
const VIEW: Size = { width: 400, height: 800 };
/** A landscape photo on it fills the width and sits in the middle of the height: 400 x 300. */
const LANDSCAPE = fitSize({ width: 4000, height: 3000 }, VIEW);
/** A portrait photo of the screen's own shape fills it. */
const PORTRAIT = fitSize({ width: 1000, height: 2000 }, VIEW);

describe('fitSize', () => {
  it('fits a landscape photo to the width and a tall one to the height, keeping the proportions', () => {
    expect(LANDSCAPE).toEqual({ width: 400, height: 300 });
    expect(fitSize({ width: 500, height: 4000 }, VIEW)).toEqual({ width: 100, height: 800 });
  });

  it('grows a small photo to fit, as "contain" does', () => {
    expect(fitSize({ width: 40, height: 30 }, VIEW)).toEqual({ width: 400, height: 300 });
  });

  it('counts the whole screen while the size of the photo is not known, or is nonsense', () => {
    expect(fitSize(null, VIEW)).toEqual(VIEW);
    expect(fitSize(undefined, VIEW)).toEqual(VIEW);
    expect(fitSize({ width: 0, height: 100 }, VIEW)).toEqual(VIEW);
    expect(fitSize({ width: Number.NaN, height: 100 }, VIEW)).toEqual(VIEW);
  });
});

describe('scale limits', () => {
  it('keeps the scale from 1x to 5x', () => {
    expect(clampScale(0.4)).toBe(MIN_SCALE);
    expect(clampScale(2)).toBe(2);
    expect(clampScale(9)).toBe(MAX_SCALE);
    expect(clampScale(Number.NaN)).toBe(MIN_SCALE);
    expect(MIN_SCALE).toBe(1);
    expect(MAX_SCALE).toBe(5);
  });

  it('takes a hair over 1x for not zoomed', () => {
    expect(isZoomed(1)).toBe(false);
    expect(isZoomed(1.01)).toBe(false);
    expect(isZoomed(1.5)).toBe(true);
  });
});

describe('how far the photo may be moved (clamping to its edges)', () => {
  it('has no room at 1x', () => {
    expect(maxTranslation(1, PORTRAIT, VIEW)).toEqual({ x: 0, y: 0 });
  });

  it('allows half of what the photo overhangs the screen on each side', () => {
    // 400 x 300 at 2x is 800 x 600: 200 over the width on each side; the height still fits in 800, so no room there.
    expect(maxTranslation(2, LANDSCAPE, VIEW)).toEqual({ x: 200, y: 0 });
    // At 4x the same photo is 1600 x 1200: 600 and 200.
    expect(maxTranslation(4, LANDSCAPE, VIEW)).toEqual({ x: 600, y: 200 });
  });

  it('pulls a position that is past an edge back to it, and leaves one inside alone', () => {
    expect(clampZoom({ scale: 2, x: 500, y: 90 }, LANDSCAPE, VIEW)).toEqual({ scale: 2, x: 200, y: 0 });
    expect(clampZoom({ scale: 2, x: -500, y: 0 }, LANDSCAPE, VIEW)).toEqual({ scale: 2, x: -200, y: 0 });
    expect(clampZoom({ scale: 2, x: 120, y: 0 }, LANDSCAPE, VIEW)).toEqual({ scale: 2, x: 120, y: 0 });
  });

  it('also keeps the scale in range and centres the photo at 1x', () => {
    expect(clampZoom({ scale: 8, x: 99999, y: -99999 }, PORTRAIT, VIEW)).toEqual({ scale: 5, x: 800, y: -1600 });
    expect(clampZoom({ scale: 1, x: 30, y: 30 }, PORTRAIT, VIEW)).toEqual(REST);
  });
});

describe('zooming about a point', () => {
  it('keeps the point that is under the fingers under them', () => {
    // A tap 100 right of and 200 above the centre, on a portrait photo that fills the screen.
    const focal = { x: 100, y: -200 };
    const to = zoomAbout(REST, 2, focal, PORTRAIT, VIEW);
    // The photo point under the focal was (100, -200) at 1x; at 2x it must still be at the focal: 2 * 100 + x = 100.
    expect(to).toEqual({ scale: 2, x: -100, y: 200 });
    expect(2 * focal.x + to.x).toBe(focal.x);
    expect(2 * focal.y + to.y).toBe(focal.y);
  });

  it('zooms about the centre without moving the photo', () => {
    expect(zoomAbout(REST, 3, { x: 0, y: 0 }, PORTRAIT, VIEW)).toEqual({ scale: 3, x: 0, y: 0 });
  });

  it('is held at the edges: a point near the edge cannot pull the photo past it', () => {
    // 400 x 300 photo, tapped at its far right edge: the photo would have to move 200 to keep the point, which is the limit.
    const edge = zoomAbout(REST, 2, { x: 200, y: 0 }, LANDSCAPE, VIEW);
    expect(edge.x).toBe(-200);
    // At 5x the same tap wants -800 but may move only 800: still within.
    expect(zoomAbout(REST, 5, { x: 200, y: 0 }, LANDSCAPE, VIEW).x).toBe(-800);
    expect(zoomAbout(REST, 9, { x: 200, y: 0 }, LANDSCAPE, VIEW).scale).toBe(5);
  });

  it('zooms further from a zoom that is already in place', () => {
    const from = { scale: 2, x: -100, y: 0 };
    const to = zoomAbout(from, 4, { x: 50, y: 0 }, LANDSCAPE, VIEW);
    // x = 50 - (50 - -100) * (4 / 2) = -250
    expect(to).toEqual({ scale: 4, x: -250, y: 0 });
  });
});

describe('pinch', () => {
  it('scales the zoom the pinch began with, by how far the fingers moved apart', () => {
    const start = { scale: 2, x: 0, y: 0 };
    expect(pinchZoom(start, { x: 0, y: 0 }, 1.5, { x: 0, y: 0 }, PORTRAIT, VIEW).scale).toBe(3);
    expect(pinchZoom(start, { x: 0, y: 0 }, 1, { x: 0, y: 0 }, PORTRAIT, VIEW).scale).toBe(2);
  });

  it('stops at 5x and at 1x', () => {
    expect(pinchZoom({ scale: 4, x: 0, y: 0 }, { x: 0, y: 0 }, 3, { x: 0, y: 0 }, PORTRAIT, VIEW).scale).toBe(5);
    expect(pinchZoom({ scale: 2, x: 0, y: 0 }, { x: 0, y: 0 }, 0.1, { x: 0, y: 0 }, PORTRAIT, VIEW)).toEqual(REST);
  });

  it('is centred on the pinch point: the photo point between the fingers stays between them', () => {
    const focal = { x: 80, y: 120 };
    const to = pinchZoom(REST, focal, 3, focal, PORTRAIT, VIEW);
    expect(to.scale).toBe(3);
    expect(to.scale * focal.x + to.x).toBe(focal.x);
    expect(to.scale * focal.y + to.y).toBe(focal.y);
  });

  it('moves the photo along when the fingers move together', () => {
    const start = { scale: 2, x: 0, y: 0 };
    // Same spread, but the point between the fingers moved 30 right and 10 up.
    const to = pinchZoom(start, { x: 0, y: 0 }, 1, { x: 30, y: -10 }, PORTRAIT, VIEW);
    expect(to).toEqual({ scale: 2, x: 30, y: -10 });
  });

  it('never moves the photo past its edges', () => {
    const to = pinchZoom(REST, { x: 0, y: 0 }, 2, { x: 500, y: 0 }, LANDSCAPE, VIEW);
    expect(Math.abs(to.x)).toBeLessThanOrEqual(maxTranslation(2, LANDSCAPE, VIEW).x);
  });
});

describe('double tap', () => {
  it('zooms to 2.5x at the point that was tapped', () => {
    expect(DOUBLE_TAP_SCALE).toBe(2.5);
    const point = { x: 60, y: -100 };
    const to = doubleTapZoom(REST, point, PORTRAIT, VIEW);
    expect(to.scale).toBe(2.5);
    // The tapped photo point stays where it was tapped.
    expect(to.scale * point.x + to.x).toBeCloseTo(point.x, 6);
    expect(to.scale * point.y + to.y).toBeCloseTo(point.y, 6);
  });

  it('goes back to fitted from any zoom', () => {
    expect(doubleTapZoom({ scale: 2.5, x: 40, y: -10 }, { x: 0, y: 0 }, PORTRAIT, VIEW)).toEqual(REST);
    expect(doubleTapZoom({ scale: 1.5, x: 0, y: 0 }, { x: 0, y: 0 }, PORTRAIT, VIEW)).toEqual(REST);
    expect(doubleTapZoom({ scale: 5, x: 0, y: 0 }, { x: 0, y: 0 }, PORTRAIT, VIEW)).toEqual(REST);
  });

  it('treats a hair over 1x as fitted, and zooms in', () => {
    expect(doubleTapZoom({ scale: 1.01, x: 0, y: 0 }, { x: 0, y: 0 }, PORTRAIT, VIEW).scale).toBe(2.5);
  });

  it('keeps a tap at the corner inside the photo', () => {
    const to = doubleTapZoom(REST, { x: 200, y: 400 }, PORTRAIT, VIEW);
    const limit = maxTranslation(2.5, PORTRAIT, VIEW);
    expect(Math.abs(to.x)).toBeLessThanOrEqual(limit.x);
    expect(Math.abs(to.y)).toBeLessThanOrEqual(limit.y);
  });

  it('leaves a photo that is smaller than the screen on an axis centred on that axis', () => {
    // The landscape photo is only 300 tall on an 800 screen: at 2.5x it is 750, still under 800, so a tap high on the screen
    // cannot move it up.
    expect(doubleTapZoom(REST, { x: 0, y: -300 }, LANDSCAPE, VIEW).y).toBe(0);
  });
});

describe('swipe down to close', () => {
  it('closes after a drag of more than 120 points', () => {
    expect(DISMISS_DISTANCE).toBe(120);
    expect(shouldDismiss(DISMISS_DISTANCE + 1, 0)).toBe(true);
    expect(shouldDismiss(DISMISS_DISTANCE, 0)).toBe(false);
    expect(shouldDismiss(60, 0)).toBe(false);
  });

  it('closes on a fast flick that moved a little, but not on a twitch', () => {
    expect(shouldDismiss(40, DISMISS_VELOCITY + 1)).toBe(true);
    expect(shouldDismiss(10, DISMISS_VELOCITY + 500)).toBe(false);
    expect(shouldDismiss(40, DISMISS_VELOCITY - 1)).toBe(false);
  });

  it('does not close on a drag upward', () => {
    expect(shouldDismiss(-300, -2000)).toBe(false);
  });

  it('fades the backdrop with the drag: opaque at rest, gone after 45 percent of the height', () => {
    expect(dragOpacity(0, 800)).toBe(1);
    expect(dragOpacity(180, 800)).toBeCloseTo(0.5, 6);
    expect(dragOpacity(360, 800)).toBe(0);
    expect(dragOpacity(2000, 800)).toBe(0);
    expect(dragOpacity(-50, 800)).toBe(1);
    expect(dragOpacity(100, 0)).toBe(1);
  });

  it('shrinks the picture a little as it goes', () => {
    expect(dragScale(0, 800)).toBe(1);
    expect(dragScale(360, 800)).toBeCloseTo(0.88, 6);
    expect(dragScale(180, 800)).toBeLessThan(1);
    expect(dragScale(180, 800)).toBeGreaterThan(dragScale(360, 800));
  });
});

describe('paging', () => {
  const W = 400;

  it('rests the pages at minus a page width per page', () => {
    expect(pageRest(0, W)).toBe(0);
    expect(pageRest(3, W)).toBe(-1200);
  });

  it('follows the finger between the pages, and resists past the first and last', () => {
    expect(pagerPosition(-100, 5, W)).toBe(-100);
    expect(pagerPosition(-1600, 5, W)).toBe(-1600);
    // Past the first page by 90: it moves 30.
    expect(pagerPosition(90, 5, W)).toBeCloseTo(30, 6);
    // Past the last page (-1600) by 90: 30 of it.
    expect(pagerPosition(-1690, 5, W)).toBeCloseTo(-1630, 6);
    // One photo has no other page to go to.
    expect(pagerPosition(-60, 1, W)).toBeCloseTo(-20, 6);
  });

  it('goes to the next page after a drag of a fifth of the width to the left, the previous one to the right', () => {
    expect(pageAfterDrag(2, 5, -81, 0, W)).toBe(3);
    expect(pageAfterDrag(2, 5, 81, 0, W)).toBe(1);
  });

  it('stays after a short drag', () => {
    expect(pageAfterDrag(2, 5, -79, 0, W)).toBe(2);
    expect(pageAfterDrag(2, 5, 40, 100, W)).toBe(2);
  });

  it('goes by the direction of a flick, even after a short drag, and a flick against the drag wins', () => {
    expect(PAGE_VELOCITY).toBe(500);
    expect(pageAfterDrag(2, 5, -20, -PAGE_VELOCITY, W)).toBe(3);
    expect(pageAfterDrag(2, 5, 20, PAGE_VELOCITY, W)).toBe(1);
    expect(pageAfterDrag(2, 5, -200, PAGE_VELOCITY, W)).toBe(1);
  });

  it('never goes past the first or the last page', () => {
    expect(pageAfterDrag(0, 5, 300, 800, W)).toBe(0);
    expect(pageAfterDrag(4, 5, -300, -800, W)).toBe(4);
    expect(pageAfterDrag(0, 1, -300, -800, W)).toBe(0);
  });
});
