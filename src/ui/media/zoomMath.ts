/**
 * The maths of the photo viewer's gestures, as pure functions with no React and no native code (task Y-APP-01).
 *
 * Every function is a worklet, so the gestures call it on the UI thread, and every function is plain arithmetic, so a test
 * calls it as it is. Nothing here reads a shared value: the gesture reads its values and passes them in.
 *
 * The picture is a view the size of the screen, drawn "contained" so the photo is fitted inside it, and the view is
 * transformed about its own centre. So a point of the screen, measured from the screen's centre, is
 *
 *     screen = scale * local + translation
 *
 * and every function below works in those centre-based coordinates (a touch at the screen's centre is (0, 0)).
 */

/** The box the photo is shown in, or the size the photo has inside it. */
export interface Size {
  width: number;
  height: number;
}

/** The zoom of the picture: its scale (1 = fitted to the screen) and where its centre sits from the screen's centre. */
export interface Zoom {
  scale: number;
  x: number;
  y: number;
}

/** A point measured from the centre of the screen. */
export interface Point {
  x: number;
  y: number;
}

/** The picture fitted to the screen: no zoom. */
export const REST: Zoom = { scale: 1, x: 0, y: 0 };

/** Pinch zooms from 1x to 5x. */
export const MIN_SCALE = 1;
export const MAX_SCALE = 5;
/** A double tap zooms to 2.5x, at the point that was tapped. */
export const DOUBLE_TAP_SCALE = 2.5;
/** A picture zoomed by less than this is taken for "not zoomed": a double tap zooms in, and sideways swipes page. */
export const ZOOMED_ABOVE = 1.02;

/** Swipe down: a drag of this many points, or a flick this fast (points per second), closes the viewer. */
export const DISMISS_DISTANCE = 120;
export const DISMISS_VELOCITY = 900;
/** A flick only closes after the finger has moved at least this far, so a twitch never does. */
const DISMISS_MIN_DRAG = 24;
/** The backdrop is gone once the picture has been dragged this share of the screen's height. */
const DISMISS_FADE_SHARE = 0.45;
/** The picture shrinks by this share while it is dragged all the way away. */
const DISMISS_SHRINK = 0.12;

/** Paging: a drag of this share of the width, or a flick this fast (points per second), turns the page. */
export const PAGE_DRAG_SHARE = 0.2;
export const PAGE_VELOCITY = 500;
/** Past the first or last page the pager follows the finger by this share. */
const EDGE_RESISTANCE = 1 / 3;

function clamp(value: number, low: number, high: number): number {
  'worklet';
  return Math.min(Math.max(value, low), high);
}

/** The scale kept inside 1x to 5x. */
export function clampScale(scale: number): number {
  'worklet';
  if (!Number.isFinite(scale)) return MIN_SCALE;
  return clamp(scale, MIN_SCALE, MAX_SCALE);
}

/** Whether the picture is zoomed in, so that a drag moves the picture and a double tap zooms back out. */
export function isZoomed(scale: number): boolean {
  'worklet';
  return scale > ZOOMED_ABOVE;
}

/**
 * The size the photo has on screen at 1x: as large as fits in the viewport with its proportions kept (what "contain" does;
 * a small photo grows to fit as well). With no size known yet (the photo is still loading) the whole viewport counts, which
 * only makes the limits of a pan a little wider than they will be.
 */
export function fitSize(natural: Size | null | undefined, viewport: Size): Size {
  'worklet';
  if (!natural || !(natural.width > 0) || !(natural.height > 0)) return { width: viewport.width, height: viewport.height };
  const k = Math.min(viewport.width / natural.width, viewport.height / natural.height);
  return { width: natural.width * k, height: natural.height * k };
}

/**
 * How far the picture may be moved from the centre at this scale so that none of its edges leaves the screen. An axis on which
 * the photo is still smaller than the screen has no room to move: the photo stays centred on it.
 */
export function maxTranslation(scale: number, fitted: Size, viewport: Size): Point {
  'worklet';
  return {
    x: Math.max(0, (fitted.width * scale - viewport.width) / 2),
    y: Math.max(0, (fitted.height * scale - viewport.height) / 2),
  };
}

/** A zoom with its scale kept inside 1x to 5x and its position pulled back inside the photo's edges. */
export function clampZoom(zoom: Zoom, fitted: Size, viewport: Size): Zoom {
  'worklet';
  const scale = clampScale(zoom.scale);
  const limit = maxTranslation(scale, fitted, viewport);
  return { scale, x: clamp(zoom.x, -limit.x, limit.x), y: clamp(zoom.y, -limit.y, limit.y) };
}

/**
 * The zoom after scaling to `scale` with the point of the photo that is under `focal` staying under it. (The position that
 * keeps a point fixed is `focal - (focal - x) * scale / from.scale`.) Clamped to the photo's edges.
 */
export function zoomAbout(from: Zoom, scale: number, focal: Point, fitted: Size, viewport: Size): Zoom {
  'worklet';
  const next = clampScale(scale);
  const ratio = next / from.scale;
  return clampZoom({ scale: next, x: focal.x - (focal.x - from.x) * ratio, y: focal.y - (focal.y - from.y) * ratio }, fitted, viewport);
}

/**
 * The zoom while two fingers pinch: `start` is the zoom when the pinch began, `startFocal` the point between the fingers then,
 * `pinch` how far apart they are now relative to then (the gesture's own `scale`), and `focal` the point between them now.
 * The photo point that was between the fingers stays between them, so a pinch also moves the photo with the fingers.
 */
export function pinchZoom(start: Zoom, startFocal: Point, pinch: number, focal: Point, fitted: Size, viewport: Size): Zoom {
  'worklet';
  const next = clampScale(start.scale * pinch);
  const ratio = next / start.scale;
  return clampZoom(
    { scale: next, x: focal.x - (startFocal.x - start.x) * ratio, y: focal.y - (startFocal.y - start.y) * ratio },
    fitted,
    viewport,
  );
}

/** Where a double tap at `point` takes the picture: zoomed in, back to fitted; fitted, to 2.5x about the tap. */
export function doubleTapZoom(from: Zoom, point: Point, fitted: Size, viewport: Size): Zoom {
  'worklet';
  if (isZoomed(from.scale)) return REST;
  return zoomAbout(from, DOUBLE_TAP_SCALE, point, fitted, viewport);
}

/** Whether a swipe down that ended with this drag and speed closes the viewer. */
export function shouldDismiss(dragY: number, velocityY: number): boolean {
  'worklet';
  if (dragY > DISMISS_DISTANCE) return true;
  return velocityY > DISMISS_VELOCITY && dragY > DISMISS_MIN_DRAG;
}

/** How opaque the black backdrop (and the buttons on it) is while the picture is dragged `dragY` points down: 1 at rest. */
export function dragOpacity(dragY: number, viewportHeight: number): number {
  'worklet';
  if (!(viewportHeight > 0)) return 1;
  return 1 - clamp(dragY / (viewportHeight * DISMISS_FADE_SHARE), 0, 1);
}

/** How large the picture is while it is dragged `dragY` points down: it shrinks a little as it leaves. */
export function dragScale(dragY: number, viewportHeight: number): number {
  'worklet';
  if (!(viewportHeight > 0)) return 1;
  return 1 - DISMISS_SHRINK * (1 - dragOpacity(dragY, viewportHeight));
}

/** Where the pages sit while a finger drags them (`raw` is where the finger puts them): they resist past the first and last. */
export function pagerPosition(raw: number, count: number, width: number): number {
  'worklet';
  const last = -Math.max(0, count - 1) * width;
  if (raw > 0) return raw * EDGE_RESISTANCE;
  if (raw < last) return last + (raw - last) * EDGE_RESISTANCE;
  return raw;
}

/** Where the pages sit when page `page` (from 0) is shown. */
export function pageRest(page: number, width: number): number {
  'worklet';
  return 0 - page * width;
}

/**
 * The page a drag ends on. `dragX` is how far the finger moved sideways from where the page rested (negative = to the left,
 * which goes to the next page) and `velocityX` how fast it was moving. A flick decides by its direction; a slow drag by how far
 * it went. Never beyond the first or last page.
 */
export function pageAfterDrag(page: number, count: number, dragX: number, velocityX: number, width: number): number {
  'worklet';
  let step = 0;
  if (Math.abs(velocityX) >= PAGE_VELOCITY) step = velocityX < 0 ? 1 : -1;
  else if (Math.abs(dragX) >= width * PAGE_DRAG_SHARE) step = dragX < 0 ? 1 : -1;
  return clamp(page + step, 0, Math.max(0, count - 1));
}
