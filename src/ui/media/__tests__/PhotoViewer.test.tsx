import React, { useState } from 'react';
import { AccessibilityInfo, Pressable, StatusBar } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { getAnimatedStyle } from 'react-native-reanimated';

import { configureTestToken, forgetTestToken, portalSource } from '@/lib/api/testing/portalToken';
import { themed, type ThemedOptions } from '@/ui/primitives/testing';

import { PHOTO_LOAD_ERROR_TITLE, PhotoViewer, VIEWER_EXIT_MS, type ViewerPhoto } from '../PhotoViewer';

// A test renderer has no native views, so findNodeHandle finds nothing: give any ref'd view a handle. The preset's own mock of
// this module is already loaded, so the function is replaced on it rather than the module being mocked again.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

/** The mock window is 750 x 1334. */
const W = 750;
const H = 1334;
const HIDDEN = { includeHiddenElements: true } as const;

const PHOTOS: ViewerPhoto[] = [1, 2, 3, 4, 5].map((n) => ({ uri: `https://photos.example.test/p${String(n)}.jpg` }));

const ID = 'photo-viewer';

interface HarnessProps {
  photos?: readonly ViewerPhoto[];
  start?: number | null;
  onClose?: () => void;
  onIndexChange?: (index: number) => void;
  onAnnotate?: (index: number) => void;
}

/** A parent that owns the open index, as every surface does. */
function Harness({ photos = PHOTOS, start = 0, onClose, onIndexChange, onAnnotate }: HarnessProps) {
  const [index, setIndex] = useState<number | null>(start);
  return (
    <PhotoViewer
      photos={photos}
      index={index}
      onIndexChange={(next) => {
        setIndex(next);
        onIndexChange?.(next);
      }}
      onClose={() => {
        setIndex(null);
        onClose?.();
      }}
      onAnnotate={onAnnotate}
    />
  );
}

/** Reduce Motion on makes every zoom and page change land at once, so a test reads the end state with no clock. */
const still: ThemedOptions = { reduceMotion: true };
const show = (props: HarnessProps = {}, options: ThemedOptions = still) => render(themed(<Harness {...props} />, options));

const pan = () => getByGestureTestId(`${ID}-pan`);
const pinch = () => getByGestureTestId(`${ID}-pinch`);
const doubleTap = () => getByGestureTestId(`${ID}-double-tap`);

const page = (index: number) => screen.getByTestId(`${ID}-page-${String(index)}`);
const imageOf = (index: number) => screen.getByTestId(`${ID}-image-${String(index)}`, HIDDEN);
/** The transform of an animated style as a list of one-key objects ({ scale: 2 }, { translateX: 10 } ...). */
const transformList = (style: { transform?: unknown }) => (style.transform ?? []) as unknown as Record<string, number>[];
const zoomOf = (index = 0) => {
  const transform = transformList(getAnimatedStyle(page(index)));
  const value = (key: string) => transform.find((entry) => key in entry)?.[key] ?? Number.NaN;
  return { scale: value('scale'), x: value('translateX'), y: value('translateY') };
};
const pagerX = () => (getAnimatedStyle(screen.getByTestId(`${ID}-pager`)).transform as { translateX: number }[])[0].translateX;
const stageStyle = () => getAnimatedStyle(screen.getByTestId(`${ID}-stage`));
/** The test ids of the rendered tree, in the order a screen reader meets them (the order of the tree). */
function testIdsInOrder(): string[] {
  const found: string[] = [];
  const walk = (node: unknown): void => {
    if (node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    const { props, children } = node as { props?: { testID?: string }; children?: unknown };
    if (typeof props?.testID === 'string') found.push(props.testID);
    walk(children);
  };
  walk(screen.toJSON());
  return found;
}
const countText = () => screen.getByTestId(`${ID}-count`, HIDDEN).props.children as string;

/** A drag of the one finger: begin, activate, move, end. */
const drag = (translationX: number, translationY: number, velocityX = 0, velocityY = 0) =>
  act(async () => {
    fireGestureHandler(pan(), [
      { state: State.BEGAN, translationX: 0, translationY: 0 },
      { state: State.ACTIVE, translationX: 0, translationY: 0 },
      { translationX: translationX / 2, translationY: translationY / 2 },
      { translationX, translationY },
      { state: State.END, translationX, translationY, velocityX, velocityY },
    ]);
  });

/** A pinch about a point: begin at scale 1, spread to `scale`, and end. */
const spread = (scale: number, focalX = W / 2, focalY = H / 2) =>
  act(async () => {
    fireGestureHandler(pinch(), [
      { state: State.BEGAN, focalX, focalY, scale: 1 },
      { state: State.ACTIVE, focalX, focalY, scale: 1 },
      { focalX, focalY, scale },
      { state: State.END, focalX, focalY, scale },
    ]);
  });

const tapTwice = (x: number, y: number) =>
  act(async () => {
    fireGestureHandler(doubleTap(), [
      { state: State.BEGAN, x, y },
      { state: State.ACTIVE, x, y },
      { state: State.END, x, y },
    ]);
  });

/** What the picture reports when it has loaded, with the photo's own size. */
const loaded = (index: number, width = 4000, height = 3000) => fireEvent(imageOf(index), 'load', { source: { width, height } });

beforeEach(() => {
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
});
afterEach(() => {
  jest.restoreAllMocks();
  forgetTestToken();
});

describe('opening', () => {
  it('draws nothing while it is closed, and nothing is asked of the photos', async () => {
    await show({ start: null });
    expect(screen.queryByTestId(ID)).toBeNull();
    expect(screen.queryByTestId(`${ID}-modal`)).toBeNull();
  });

  it('opens at the photo that was tapped, with the neighbours beside it and no others', async () => {
    await show({ start: 2 });
    expect(screen.getByTestId(ID)).toBeTruthy();
    expect(imageOf(2).props.source).toEqual({ uri: 'https://photos.example.test/p3.jpg' });
    expect(imageOf(1)).toBeTruthy();
    expect(imageOf(3)).toBeTruthy();
    expect(screen.queryByTestId(`${ID}-image-0`, HIDDEN)).toBeNull();
    expect(screen.queryByTestId(`${ID}-image-4`, HIDDEN)).toBeNull();
    expect(countText()).toBe('3 of 5');
    // The row of pages rests on the third page.
    expect(pagerX()).toBe(-2 * W);
  });

  it('shows the photo fitted to the screen on black', async () => {
    await show({ start: 0 });
    expect(imageOf(0).props.contentFit).toBe('contain');
    // The photo shown is decoded at its full size, so a zoom shows more detail; a neighbour stays shrunk to the screen.
    expect(imageOf(0).props.allowDownscaling).toBe(false);
    expect(imageOf(1).props.allowDownscaling).toBe(true);
    // Every page is as large as the screen, and the first sits at the left.
    expect(page(0).props.style).toBeDefined();
    expect(zoomOf(0)).toEqual({ scale: 1, x: 0, y: 0 });
  });

  it('stays closed for an index that is not a number', async () => {
    await show({ start: Number.NaN });
    expect(screen.queryByTestId(`${ID}-modal`)).toBeNull();
  });

  it('takes an index past the end for the last photo', async () => {
    await show({ start: 99 });
    expect(countText()).toBe('5 of 5');
  });

  it('is a modal that covers the status bar and the app, and hides the status bar while it is open', async () => {
    jest.useFakeTimers();
    try {
      await show({ start: 0 });
      const modal = screen.getByTestId(`${ID}-modal`);
      expect(modal.props.transparent).toBe(true);
      expect(modal.props.statusBarTranslucent).toBe(true);
      expect(screen.getByTestId(ID).props.accessibilityViewIsModal).toBe(true);
      await act(async () => {
        jest.runOnlyPendingTimers();
      });
      // The status bar component's own stack: the last entry asks for it to be hidden.
      const stack = (StatusBar as unknown as { _currentValues?: { hidden?: { value: boolean } } })._currentValues;
      expect(stack?.hidden?.value).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  it('shows a single photo with no counter', async () => {
    await show({ photos: [PHOTOS[0]] });
    expect(screen.queryByTestId(`${ID}-count`, HIDDEN)).toBeNull();
    expect(imageOf(0)).toBeTruthy();
  });
});

describe('paging', () => {
  it('moves to the next photo on a swipe to the left, and tells the parent', async () => {
    const onIndexChange = jest.fn();
    await show({ start: 0, onIndexChange });
    await drag(-400, 0);
    expect(onIndexChange).toHaveBeenLastCalledWith(1);
    expect(countText()).toBe('2 of 5');
    expect(pagerX()).toBe(-W);
    // The page window moved on: the new neighbour is there, the old far one is gone.
    expect(imageOf(2)).toBeTruthy();
  });

  it('moves to the previous photo on a swipe to the right', async () => {
    const onIndexChange = jest.fn();
    await show({ start: 3, onIndexChange });
    await drag(400, 0);
    expect(onIndexChange).toHaveBeenLastCalledWith(2);
    expect(countText()).toBe('3 of 5');
  });

  it('turns the page on a short quick flick, and stays after a short slow drag', async () => {
    const onIndexChange = jest.fn();
    await show({ start: 1, onIndexChange });
    await drag(-60, 0, 0);
    expect(onIndexChange).not.toHaveBeenCalled();
    expect(pagerX()).toBe(-W);
    await drag(-60, 0, -900);
    expect(onIndexChange).toHaveBeenLastCalledWith(2);
  });

  it('stops at the first and the last photo', async () => {
    const onIndexChange = jest.fn();
    await show({ start: 0, onIndexChange });
    await drag(500, 0, 900);
    expect(onIndexChange).not.toHaveBeenCalled();
    expect(countText()).toBe('1 of 5');
    expect(pagerX()).toBe(0);
  });

  it('pages with a screen reader: the stage is adjustable, says which photo it is, and moves on increment and decrement', async () => {
    const onIndexChange = jest.fn();
    await show({ start: 1, onIndexChange });
    const stage = screen.getByTestId(`${ID}-stage`);
    expect(stage.props.accessibilityRole).toBe('adjustable');
    expect(stage.props.accessibilityLabel).toBe('Photos');
    expect(stage.props.accessibilityValue).toEqual({ text: 'Photo 2 of 5' });

    await fireEvent(stage, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(onIndexChange).toHaveBeenLastCalledWith(2);
    expect(screen.getByTestId(`${ID}-stage`).props.accessibilityValue).toEqual({ text: 'Photo 3 of 5' });

    await fireEvent(screen.getByTestId(`${ID}-stage`), 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    await fireEvent(screen.getByTestId(`${ID}-stage`), 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    expect(onIndexChange).toHaveBeenLastCalledWith(0);
    // At the first photo a further decrement does nothing.
    onIndexChange.mockClear();
    await fireEvent(screen.getByTestId(`${ID}-stage`), 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    expect(onIndexChange).not.toHaveBeenCalled();
  });

  it('uses a photo own label for the stage of a single photo', async () => {
    await show({ photos: [{ uri: 'https://photos.example.test/a.jpg', label: 'Room photo 1 of 1' }] });
    const stage = screen.getByLabelText('Room photo 1 of 1');
    expect(stage.props.accessibilityRole).toBe('image');
  });

  it('follows the parent when it moves the index by itself (a new list put another photo at that place): the pager jumps, with no slide', async () => {
    function Parent() {
      const [index, setIndex] = useState(0);
      return (
        <>
          <PhotoViewer photos={PHOTOS} index={index} onClose={jest.fn()} />
          <Pressable testID="jump" onPress={() => setIndex(3)} />
        </>
      );
    }
    await render(themed(<Parent />, still));
    expect(countText()).toBe('1 of 5');
    await fireEvent.press(screen.getByTestId('jump'));
    expect(countText()).toBe('4 of 5');
    expect(pagerX()).toBe(-3 * W);
  });
});

describe('closing', () => {
  it('closes from its button, which is 44 pt, a button, and named', async () => {
    const onClose = jest.fn();
    await show({ onClose });
    const close = screen.getByRole('button', { name: 'Close photo' });
    expect(close.props.accessibilityRole).toBe('button');
    expect(screen.getByTestId(`${ID}-close`)).toBe(close);
    const style = (close.props.style ?? {}) as Record<string, unknown>;
    const flat = Array.isArray(style) ? Object.assign({}, ...style.flat(2).filter(Boolean)) : style;
    expect(flat.width).toBeGreaterThanOrEqual(44);
    expect(flat.height).toBeGreaterThanOrEqual(44);

    await fireEvent.press(close);
    expect(onClose).toHaveBeenCalledTimes(1);
    // It fades out, and is then taken away.
    await waitFor(() => expect(screen.queryByTestId(ID)).toBeNull(), { timeout: VIEWER_EXIT_MS + 1500 });
  });

  it('closes with the Android back button and the screen reader escape gesture', async () => {
    const onClose = jest.fn();
    await show({ onClose });
    await act(async () => {
      screen.getByTestId(`${ID}-modal`).props.onRequestClose();
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    const again = jest.fn();
    await render(themed(<PhotoViewer photos={PHOTOS} index={0} onClose={again} testID="second" />, still));
    await act(async () => {
      screen.getByTestId('second').props.onAccessibilityEscape();
    });
    expect(again).toHaveBeenCalledTimes(1);
  });

  it('has its Close button first in the order a screen reader reads, and gives it focus and says that it opened', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus');
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await show({ start: 1 });
    expect(focus).toHaveBeenCalledWith(7);
    expect(announce).toHaveBeenCalledWith('Photo viewer. Photo 2 of 5');

    // First in the tree: before the stage, so first on both platforms.
    const order = testIdsInOrder();
    expect(order).toContain(`${ID}-close`);
    expect(order.indexOf(`${ID}-close`)).toBeLessThan(order.indexOf(`${ID}-stage`));
  });

  it('announces a single photo with no number', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await show({ photos: [PHOTOS[0]] });
    expect(announce).toHaveBeenCalledWith('Photo viewer');
  });

  it('follows the finger down, and the backdrop and the buttons fade with the drag', async () => {
    jest.useFakeTimers();
    try {
      await show({}, { reduceMotion: false });
      // Let the viewer finish fading in.
      await act(async () => {
        jest.advanceTimersByTime(600);
      });
      const backdrop = () => getAnimatedStyle(screen.getByTestId(`${ID}-backdrop`)).opacity as number;
      expect(backdrop()).toBeCloseTo(1, 2);
      await act(async () => {
        fireGestureHandler(pan(), [
          { state: State.BEGAN, translationX: 0, translationY: 0 },
          { state: State.ACTIVE, translationX: 0, translationY: 0 },
          { translationX: 0, translationY: 300 },
        ]);
      });
      // Mid-drag, before it is let go: the picture follows the finger and the backdrop is thinner.
      const transform = transformList(stageStyle());
      expect(transform.find((entry) => 'translateY' in entry)?.translateY).toBe(300);
      expect(transform.find((entry) => 'scale' in entry)?.scale).toBeLessThan(1);
      expect(backdrop()).toBeLessThan(0.6);
      expect(backdrop()).toBeGreaterThan(0.4);
    } finally {
      jest.useRealTimers();
    }
  });

  it('closes when the swipe down ends past the distance', async () => {
    const onClose = jest.fn();
    await show({ onClose });
    await drag(0, 260, 0, 200);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on a quick flick down', async () => {
    const onClose = jest.fn();
    await show({ onClose });
    await drag(0, 60, 0, 1500);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not close on a short swipe down: the picture comes back', async () => {
    const onClose = jest.fn();
    await show({ onClose });
    await drag(0, 70, 0, 100);
    expect(onClose).not.toHaveBeenCalled();
    const transform = transformList(stageStyle());
    expect(transform.find((entry) => 'translateY' in entry)?.translateY).toBe(0);
  });

  it('does not close on a swipe up', async () => {
    const onClose = jest.fn();
    await show({ onClose });
    await drag(0, -400, 0, -2000);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('takes no more touches once it is closing', async () => {
    const onClose = jest.fn();
    const onIndexChange = jest.fn();
    await show({ onClose, onIndexChange });
    await fireEvent.press(screen.getByTestId(`${ID}-close`));
    await drag(-400, 0);
    expect(onIndexChange).not.toHaveBeenCalled();
  });
});

describe('zoom', () => {
  it('zooms to 2.5x at the point of a double tap, and back on the next', async () => {
    await show();
    await loaded(0);
    // A tap 100 right of and 200 above the centre of the screen.
    await tapTwice(W / 2 + 100, H / 2 - 200);
    const zoomed = zoomOf();
    expect(zoomed.scale).toBe(2.5);
    // The photo point under the tap is still under it: 2.5 * 100 + x = 100.
    expect(zoomed.x).toBeCloseTo(-150, 3);

    await tapTwice(W / 2, H / 2);
    expect(zoomOf()).toEqual({ scale: 1, x: 0, y: 0 });
  });

  it('zooms by a pinch about the pinch point, from 1x up to 5x', async () => {
    await show();
    await loaded(0, 3000, 4000);
    await spread(2, W / 2 + 120, H / 2);
    const two = zoomOf();
    expect(two.scale).toBe(2);
    expect(two.scale * 120 + two.x).toBeCloseTo(120, 3);

    await spread(10, W / 2, H / 2);
    expect(zoomOf().scale).toBe(5);
  });

  it('does not go below 1x on a pinch in, and settles exactly fitted', async () => {
    await show();
    await loaded(0);
    await spread(0.3);
    expect(zoomOf()).toEqual({ scale: 1, x: 0, y: 0 });
  });

  it('pans a zoomed photo, held inside its edges', async () => {
    await show();
    // A landscape photo: 750 x 562.5 on the 750 x 1334 screen. At 2x it is 1500 wide: 375 of room to each side.
    await loaded(0, 4000, 3000);
    await tapTwice(W / 2, H / 2);
    expect(zoomOf().scale).toBe(2.5);
    await drag(5000, 0, 0, 0);
    const edge = zoomOf();
    // 750 * 2.5 = 1875 wide: (1875 - 750) / 2 = 562.5 to each side.
    expect(edge.x).toBeCloseTo(562.5, 3);
    await drag(-9000, 0, 0, 0);
    expect(zoomOf().x).toBeCloseTo(-562.5, 3);
    // The photo is only 562.5 tall, at 2.5x it is 1406: still more than 1334, so 36 of room above and below, never more.
    await drag(0, 5000, 0, 0);
    expect(Math.abs(zoomOf().y)).toBeLessThanOrEqual(36.5);
  });

  it('does not page or close while zoomed: a drag moves the photo', async () => {
    const onIndexChange = jest.fn();
    const onClose = jest.fn();
    await show({ start: 1, onIndexChange, onClose });
    await loaded(1, 3000, 4000);
    await tapTwice(W / 2, H / 2);
    await drag(-300, 0, -2000);
    await drag(0, 500, 0, 3000);
    expect(onIndexChange).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(countText()).toBe('2 of 5');
    expect(pagerX()).toBe(-W);
  });

  it('pages again once the photo is back to fitted', async () => {
    const onIndexChange = jest.fn();
    await show({ start: 1, onIndexChange });
    await tapTwice(W / 2, H / 2);
    await tapTwice(W / 2, H / 2);
    await drag(-400, 0);
    expect(onIndexChange).toHaveBeenLastCalledWith(2);
  });

  it('opens the next photo fitted after a zoom on this one', async () => {
    await show({ start: 0 });
    await tapTwice(W / 2, H / 2);
    // A screen reader's page change while zoomed.
    await fireEvent(screen.getByTestId(`${ID}-stage`), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(zoomOf(1)).toEqual({ scale: 1, x: 0, y: 0 });
  });

  it('zooms with the screen reader actions Zoom in and Zoom out', async () => {
    await show();
    const stage = screen.getByTestId(`${ID}-stage`);
    expect(stage.props.accessibilityActions).toEqual(
      expect.arrayContaining([
        { name: 'zoomIn', label: 'Zoom in' },
        { name: 'zoomOut', label: 'Zoom out' },
      ]),
    );
    await fireEvent(stage, 'accessibilityAction', { nativeEvent: { actionName: 'zoomIn' } });
    expect(zoomOf().scale).toBe(2.5);
    await fireEvent(screen.getByTestId(`${ID}-stage`), 'accessibilityAction', { nativeEvent: { actionName: 'zoomOut' } });
    expect(zoomOf().scale).toBe(1);
  });

  it('zooms with a spring-free timing when motion is on, and ends on the same place', async () => {
    jest.useFakeTimers();
    try {
      await show({}, { reduceMotion: false });
      await loaded(0);
      await tapTwice(W / 2, H / 2);
      await act(async () => {
        jest.advanceTimersByTime(600);
      });
      expect(zoomOf().scale).toBeCloseTo(2.5, 3);
    } finally {
      jest.useRealTimers();
    }
  });

  it('leaves the photo centred when a sideways drag starts while a zoom out is still moving, on this page and the next', async () => {
    jest.useFakeTimers();
    try {
      const onIndexChange = jest.fn();
      await show({ onIndexChange }, { reduceMotion: false });
      await loaded(0);
      // Zoom in off the centre, and let it settle.
      await tapTwice(W / 2 + 100, H / 2 - 200);
      await act(async () => {
        jest.advanceTimersByTime(600);
      });
      expect(zoomOf().x).toBeCloseTo(-150, 3);
      // Zoom out, and start a sideways drag before the zoom out has ended.
      await tapTwice(W / 2, H / 2);
      await act(async () => {
        jest.advanceTimersByTime(60);
      });
      await drag(-400, 0);
      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
      expect(onIndexChange).toHaveBeenLastCalledWith(1);
      const next = zoomOf(1);
      expect(next.scale).toBeCloseTo(1, 3);
      expect(next.x).toBeCloseTo(0, 3);
      expect(next.y).toBeCloseTo(0, 3);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('loading and failing', () => {
  it('shows a spinner until the photo has loaded', async () => {
    await show();
    expect(screen.getByTestId(`${ID}-loading`)).toBeTruthy();
    await loaded(0);
    expect(screen.queryByTestId(`${ID}-loading`)).toBeNull();
  });

  it('says so when the photo cannot load, with a way to try again, and the stage says it too', async () => {
    await show();
    await fireEvent(imageOf(0), 'error', { error: 'Not found' });
    expect(screen.getByTestId(`${ID}-error`)).toBeTruthy();
    expect(screen.getByText(PHOTO_LOAD_ERROR_TITLE)).toBeTruthy();
    expect(screen.getByTestId(`${ID}-stage`).props.accessibilityValue).toEqual({ text: 'Photo 1 of 5. Could not load' });
    expect(screen.queryByTestId(`${ID}-loading`)).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Try loading this photo again' }));
    expect(screen.queryByTestId(`${ID}-error`)).toBeNull();
    expect(screen.getByTestId(`${ID}-loading`)).toBeTruthy();
    // The picture was asked for again: it is a new element, and it can load now.
    await loaded(0);
    expect(screen.queryByTestId(`${ID}-loading`)).toBeNull();
  });

  it('shows the error at once for a photo with no address', async () => {
    await show({ photos: [{ uri: null }, { uri: '   ' }] });
    expect(screen.getByTestId(`${ID}-error`)).toBeTruthy();
    expect(screen.queryByTestId(`${ID}-image-0`, HIDDEN)).toBeNull();
  });

  it('keeps each page its own: an error on the next page waits there until the person gets to it', async () => {
    await show({ start: 0 });
    await fireEvent(imageOf(1), 'error', { error: 'Not found' });
    expect(screen.queryByTestId(`${ID}-error`)).toBeNull();
    await drag(-400, 0);
    expect(screen.getByTestId(`${ID}-error`)).toBeTruthy();
  });

  it('loads a photo on the portal with the bearer, and one on another host with none', async () => {
    configureTestToken();
    await show({ photos: [{ uri: 'audit/photos/inspections/test-1.jpg' }, { uri: 'https://i.ibb.co/abc123/test-2.jpg' }] });
    await waitFor(() => expect(imageOf(0).props.source).toEqual(portalSource('audit/photos/inspections/test-1.jpg')));
    expect(imageOf(0).props.allowDownscaling).toBe(false);
    expect(imageOf(1).props.source).toEqual({ uri: 'https://i.ibb.co/abc123/test-2.jpg' });
    expect(imageOf(1).props.source).not.toHaveProperty('headers');
    // Once the next photo is the one shown, it is the one at full size.
    await drag(-400, 0);
    expect(imageOf(1).props.allowDownscaling).toBe(false);
    expect(imageOf(0).props.allowDownscaling).toBe(true);
  });

  it('loads a photo with the headers the caller gave, as they are', async () => {
    await show({ photos: [{ uri: 'file:///mock/cache/new.jpg', headers: { 'X-Test': 'yes' } }] });
    expect(imageOf(0).props.source).toEqual({ uri: 'file:///mock/cache/new.jpg', headers: { 'X-Test': 'yes' } });
    expect(imageOf(0).props.allowDownscaling).toBe(false);
  });
});

describe('the caption and Mark up', () => {
  it('writes the photo caption under it', async () => {
    await show({ photos: [{ uri: 'https://photos.example.test/a.jpg', caption: '23 Nov, 10:00 · by Test Person 0001' }] });
    expect(screen.getByText('23 Nov, 10:00 · by Test Person 0001')).toBeTruthy();
  });

  it('has no Mark up unless the caller asked for it', async () => {
    await show();
    expect(screen.queryByTestId(`${ID}-annotate`)).toBeNull();
  });

  it('offers Mark up for the photo that is shown, and calls back with its index', async () => {
    const onAnnotate = jest.fn();
    await show({ start: 2, onAnnotate });
    await fireEvent.press(screen.getByRole('button', { name: 'Mark up' }));
    expect(onAnnotate).toHaveBeenCalledWith(2);
  });

  it('hides Mark up for a photo that cannot be marked', async () => {
    const onAnnotate = jest.fn();
    const photos: ViewerPhoto[] = [{ uri: 'https://photos.example.test/a.jpg', markable: false }, { uri: 'https://photos.example.test/b.jpg' }];
    await show({ photos, onAnnotate });
    expect(screen.queryByTestId(`${ID}-annotate`)).toBeNull();
    await drag(-400, 0);
    expect(screen.getByTestId(`${ID}-annotate`)).toBeTruthy();
  });
});
