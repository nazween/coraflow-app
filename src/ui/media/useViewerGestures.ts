/**
 * The motion of the photo viewer (task Y-APP-01): the shared values that draw it, and the one gesture that moves them.
 *
 * Everything the fingers do runs on the UI thread (Gesture Handler and Reanimated worklets); React is told only about
 * the two things it must act on: the page changed, and the picture was swiped away. The sums are in zoomMath.ts.
 *
 *  - pinch: zoom 1x to 5x about the point between the fingers (and the photo follows the fingers);
 *  - pan, zoomed in: move the photo, held inside its edges, and carry on a little after the finger lifts;
 *  - pan, fitted: sideways turns the page, down drags the photo away (the backdrop fades with it); which of the two is
 *    decided by the first movement and stays for the whole drag;
 *  - double tap: zoom to 2.5x at the tap, or back to fitted.
 *
 * The three gestures are raced against each other so that a double tap never waits for, or fights with, a drag.
 *
 * Reduce Motion: nothing travels. Zoom, paging and the snap back happen at once; the backdrop's own fade (in the viewer) stays.
 */
import { useCallback, useEffect, useMemo } from 'react';
import { Gesture } from 'react-native-gesture-handler';
import { ReduceMotion, cancelAnimation, useSharedValue, withDecay, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { duration, easing } from '@/ui/theme';

import {
  DOUBLE_TAP_SCALE,
  REST,
  clampZoom,
  doubleTapZoom,
  isZoomed,
  maxTranslation,
  pageAfterDrag,
  pageRest,
  pagerPosition,
  pinchZoom,
  shouldDismiss,
  zoomAbout,
  type Size,
  type Zoom,
} from './zoomMath';

/** Which way the current drag was taken: not yet known, sideways (a page), down (away), or free (a zoomed photo). */
const AXIS_PENDING = 0;
const AXIS_PAGE = 1;
const AXIS_AWAY = 2;
const AXIS_FREE = 3;
/** No drag is going on. */
const AXIS_IDLE = 4;

/** ReduceMotion.Never: the component handles Reduce Motion itself (nothing moves), so Reanimated's own switch must not jump the end. */
const move = { duration: duration.flip, easing: easing.ease, reduceMotion: ReduceMotion.Never };

/** How fast a zoomed photo slows down after a flick (Reanimated's default is 0.998; a little more friction suits a photo). */
const FLING_DECELERATION = 0.996;

export interface ViewerGesturesInput {
  testID: string;
  /** The screen's size. */
  width: number;
  height: number;
  /** How many pages, and the one the viewer opens on (from 0). */
  count: number;
  startPage: number;
  reduceMotion: boolean;
  /** The finger turned the page: the page it settled on. Called at release, not at the end of the slide. */
  onPage: (page: number) => void;
  /** The picture was swiped away. */
  onDismiss: () => void;
}

export interface ViewerMotion {
  gesture: ReturnType<typeof Gesture.Race>;
  /** The zoom of the page that is shown. */
  scale: SharedValue<number>;
  x: SharedValue<number>;
  y: SharedValue<number>;
  /** Where the row of pages sits sideways. */
  pagerX: SharedValue<number>;
  /** How far the picture has been dragged down to be closed. */
  dragY: SharedValue<number>;
  /** Tells the gestures the size the photo has at 1x, for the page that is shown. */
  setFitted: (size: Size) => void;
  /** Puts the pager on a page at once, with no zoom (the page changed from outside, or the screen turned). */
  jumpTo: (page: number) => void;
  /** Slides to a page (a screen reader's swipe). */
  slideTo: (page: number) => void;
  /** Zooms to 2.5x about the screen's centre, or back (the screen reader's actions). */
  zoomIn: () => void;
  zoomOut: () => void;
  /** Stops taking touches (the viewer is closing). */
  setLocked: (locked: boolean) => void;
}

export function useViewerGestures({ testID, width, height, count, startPage, reduceMotion, onPage, onDismiss }: ViewerGesturesInput): ViewerMotion {
  const scale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const pagerX = useSharedValue(pageRest(startPage, width));
  const dragY = useSharedValue(0);
  // The page the pager is on or is sliding to, and how many there are: the worklets read these, React state is too late.
  const pageNow = useSharedValue(startPage);
  const pageCount = useSharedValue(count);
  const fittedW = useSharedValue(width);
  const fittedH = useSharedValue(height);
  const locked = useSharedValue(false);
  const pinching = useSharedValue(false);
  // The zoom the photo is at or is moving to. A drag reads this, not `scale`, to choose its way: a drag that starts while a zoom
  // out is still moving is a page turn or a swipe down, and leaves the zoom out to bring the photo back to the centre.
  const targetScale = useSharedValue(1);

  // What a gesture remembers from where it began.
  const axis = useSharedValue(AXIS_IDLE);
  const startScale = useSharedValue(1);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const startFocalX = useSharedValue(0);
  const startFocalY = useSharedValue(0);
  const startPager = useSharedValue(0);

  useEffect(() => {
    pageCount.set(count);
  }, [count, pageCount]);

  // A plain value under Reduce Motion, a timing otherwise. Worklets only.
  const to = (value: number) => {
    'worklet';
    return reduceMotion ? value : withTiming(value, move);
  };

  const setFitted = useCallback(
    (size: Size) => {
      fittedW.set(size.width);
      fittedH.set(size.height);
    },
    [fittedW, fittedH],
  );

  const setLocked = useCallback((value: boolean) => locked.set(value), [locked]);

  const jumpTo = useCallback(
    (page: number) => {
      cancelAnimation(pagerX);
      cancelAnimation(scale);
      cancelAnimation(x);
      cancelAnimation(y);
      pageNow.set(page);
      pagerX.set(pageRest(page, width));
      targetScale.set(1);
      scale.set(1);
      x.set(0);
      y.set(0);
    },
    [pagerX, scale, x, y, pageNow, targetScale, width],
  );

  const slideTo = useCallback(
    (page: number) => {
      pageNow.set(page);
      cancelAnimation(pagerX);
      // The zoom belongs to the page that was shown: the next one opens fitted.
      cancelAnimation(scale);
      cancelAnimation(x);
      cancelAnimation(y);
      targetScale.set(1);
      scale.set(1);
      x.set(0);
      y.set(0);
      const rest = pageRest(page, width);
      pagerX.set(reduceMotion ? rest : withTiming(rest, move));
    },
    [pagerX, pageNow, scale, x, y, targetScale, width, reduceMotion],
  );

  const zoomTo = useCallback(
    (zoom: Zoom) => {
      cancelAnimation(scale);
      cancelAnimation(x);
      cancelAnimation(y);
      targetScale.set(zoom.scale);
      scale.set(reduceMotion ? zoom.scale : withTiming(zoom.scale, move));
      x.set(reduceMotion ? zoom.x : withTiming(zoom.x, move));
      y.set(reduceMotion ? zoom.y : withTiming(zoom.y, move));
    },
    [scale, x, y, targetScale, reduceMotion],
  );

  const zoomIn = useCallback(() => {
    if (isZoomed(targetScale.get())) return;
    zoomTo(zoomAbout(REST, DOUBLE_TAP_SCALE, { x: 0, y: 0 }, { width: fittedW.get(), height: fittedH.get() }, { width, height }));
  }, [zoomTo, targetScale, fittedW, fittedH, width, height]);

  const zoomOut = useCallback(() => zoomTo(REST), [zoomTo]);

  const gesture = useMemo(() => {
    const viewport: Size = { width, height };
    const centre = { x: width / 2, y: height / 2 };

    const pinch = Gesture.Pinch()
      .withTestId(`${testID}-pinch`)
      .onStart((event) => {
        pinching.set(true);
        cancelAnimation(scale);
        cancelAnimation(x);
        cancelAnimation(y);
        // A zoom that was still moving stops where it is: that is now the zoom the photo stays at.
        targetScale.set(scale.get());
        startScale.set(scale.get());
        startX.set(x.get());
        startY.set(y.get());
        startFocalX.set(event.focalX - centre.x);
        startFocalY.set(event.focalY - centre.y);
      })
      .onUpdate((event) => {
        if (locked.get()) return;
        const next = pinchZoom(
          { scale: startScale.get(), x: startX.get(), y: startY.get() },
          { x: startFocalX.get(), y: startFocalY.get() },
          event.scale,
          { x: event.focalX - centre.x, y: event.focalY - centre.y },
          { width: fittedW.get(), height: fittedH.get() },
          viewport,
        );
        targetScale.set(next.scale);
        scale.set(next.scale);
        x.set(next.x);
        y.set(next.y);
      })
      .onFinalize(() => {
        // Only a pinch that began: a tap that never was one must not cut a double tap's zoom short.
        if (!pinching.get()) return;
        pinching.set(false);
        // Fingers that came back to about 1x leave the photo exactly fitted, so paging and swiping down work again.
        if (!isZoomed(scale.get())) {
          targetScale.set(1);
          scale.set(to(1));
          x.set(to(0));
          y.set(to(0));
        }
      });

    const pan = Gesture.Pan()
      .withTestId(`${testID}-pan`)
      .maxPointers(1)
      .activeOffsetX([-10, 10])
      .activeOffsetY([-10, 10])
      .onStart(() => {
        if (locked.get()) {
          axis.set(AXIS_IDLE);
          return;
        }
        cancelAnimation(pagerX);
        cancelAnimation(dragY);
        startPager.set(pagerX.get());
        // The way is chosen from the zoom the photo is going to, not the one it has this instant (a zoom may still be moving).
        if (isZoomed(targetScale.get())) {
          // A free pan of a photo that stays zoomed: the finger takes the photo from where it is.
          cancelAnimation(x);
          cancelAnimation(y);
          startX.set(x.get());
          startY.set(y.get());
          axis.set(AXIS_FREE);
        } else {
          // Fitted, or on the way back to fitted: the zoom out keeps moving and brings the photo back to the centre.
          axis.set(AXIS_PENDING);
        }
      })
      .onUpdate((event) => {
        let current = axis.get();
        if (current === AXIS_IDLE) return;
        if (current === AXIS_PENDING) {
          if (Math.abs(event.translationX) < 1 && Math.abs(event.translationY) < 1) return;
          current = Math.abs(event.translationX) >= Math.abs(event.translationY) ? AXIS_PAGE : AXIS_AWAY;
          axis.set(current);
        }
        if (current === AXIS_FREE) {
          const next = clampZoom(
            { scale: scale.get(), x: startX.get() + event.translationX, y: startY.get() + event.translationY },
            { width: fittedW.get(), height: fittedH.get() },
            viewport,
          );
          x.set(next.x);
          y.set(next.y);
        } else if (current === AXIS_PAGE) {
          pagerX.set(pagerPosition(startPager.get() + event.translationX, pageCount.get(), width));
        } else {
          dragY.set(Math.max(0, event.translationY));
        }
      })
      .onFinalize((event) => {
        const current = axis.get();
        axis.set(AXIS_IDLE);
        if (current === AXIS_IDLE) return;
        if (current === AXIS_FREE) {
          if (reduceMotion) return;
          // The photo carries on a little, and stops at its edges.
          const limit = maxTranslation(scale.get(), { width: fittedW.get(), height: fittedH.get() }, viewport);
          x.set(withDecay({ velocity: event.velocityX, clamp: [-limit.x, limit.x], deceleration: FLING_DECELERATION }));
          y.set(withDecay({ velocity: event.velocityY, clamp: [-limit.y, limit.y], deceleration: FLING_DECELERATION }));
        } else if (current === AXIS_PAGE) {
          const page = pageNow.get();
          const target = pageAfterDrag(page, pageCount.get(), pagerX.get() - pageRest(page, width), event.velocityX, width);
          pageNow.set(target);
          pagerX.set(to(pageRest(target, width)));
          if (target !== page) scheduleOnRN(onPage, target);
        } else if (current === AXIS_AWAY) {
          if (shouldDismiss(dragY.get(), event.velocityY)) {
            // Under Reduce Motion the picture stays where it was let go, and the backdrop's fade does the rest.
            if (!reduceMotion) dragY.set(withTiming(height, move));
            scheduleOnRN(onDismiss);
          } else {
            dragY.set(to(0));
          }
        }
      });

    const doubleTap = Gesture.Tap()
      .withTestId(`${testID}-double-tap`)
      .numberOfTaps(2)
      .onEnd((event, success) => {
        if (!success || locked.get()) return;
        cancelAnimation(scale);
        cancelAnimation(x);
        cancelAnimation(y);
        const next = doubleTapZoom(
          { scale: scale.get(), x: x.get(), y: y.get() },
          { x: event.x - centre.x, y: event.y - centre.y },
          { width: fittedW.get(), height: fittedH.get() },
          viewport,
        );
        targetScale.set(next.scale);
        scale.set(to(next.scale));
        x.set(to(next.x));
        y.set(to(next.y));
      });

    return Gesture.Race(doubleTap, Gesture.Simultaneous(pinch, pan));
    // The worklets close over the values below: build the gesture again when one of them changes. The shared values never change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [testID, width, height, reduceMotion, onPage, onDismiss]);

  return { gesture, scale, x, y, pagerX, dragY, setFitted, jumpTo, slideTo, zoomIn, zoomOut, setLocked };
}
