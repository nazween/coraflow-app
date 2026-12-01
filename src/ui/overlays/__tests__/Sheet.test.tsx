import React, { Profiler, createRef, useEffect, useState } from 'react';
import { AccessibilityInfo, BackHandler, Dimensions, Keyboard, Platform, Text as NativeText, View } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { getAnimatedStyle } from 'react-native-reanimated';

import { PressableScale, Text } from '@/ui/primitives';
import { SCHEMES, flat, themed } from '@/ui/primitives/testing';
import { duration } from '@/ui/theme';

import { Sheet, normalizeSheet, useSheet, type SheetProps } from '../Sheet';
import { FOCUS_RETURN_MS, closeSheet, sheetStore } from '../overlayStore';
import { CLOSE_DRAG, FOCUS_INTO_SHEET_MS } from '../SheetSurface';
import { advance, renderWithHosts, resetAllOverlays, withHosts } from '../testing';

// A test renderer has no native views, so findNodeHandle finds nothing: give any ref'd view a handle. The preset's own
// mock of this module is already loaded, so the function is replaced on it rather than the module being mocked again.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

const EXIT = duration.sheet + 60;
const HIDDEN = { includeHiddenElements: true } as const;

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
});
afterEach(async () => {
  await act(async () => {
    resetAllOverlays();
  });
  jest.restoreAllMocks();
  jest.useRealTimers();
});

/** A screen with a button that opens a sheet, and the callbacks that the sheet reports to. */
function Screen({
  onClose = jest.fn(),
  initial = false,
  children = <Text>Reason</Text>,
  ...props
}: { onClose?: () => void; initial?: boolean } & Partial<SheetProps>) {
  const [open, setOpen] = useState(initial);
  return (
    <>
      <PressableScale accessibilityLabel="Reject" onPress={() => setOpen(true)} />
      <Sheet
        title="Reject this exit pass?"
        subtitle="They will see your reason."
        {...props}
        visible={open}
        onClose={() => {
          onClose();
          setOpen(false);
        }}
      >
        {children}
      </Sheet>
    </>
  );
}

const panel = () => screen.getByTestId('sheet-panel');
const position = () =>
  (getAnimatedStyle(panel()).transform as { translateY: number }[])[0].translateY;

/** Gives the sheet's header and content a height, as the phone's layout does. The mock window is 750 x 1334. */
async function measure(header = 60, content = 300) {
  await fireEvent(screen.getByTestId('sheet-header'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 360, height: header } } });
  await fireEvent(screen.getByTestId('sheet-body'), 'contentSizeChange', 360, content);
  await advance(duration.sheet + 50);
}

async function open() {
  await fireEvent.press(screen.getByRole('button', { name: 'Reject' }));
}

describe('normalizeSheet', () => {
  it('defaults to fit and large, opening on fit, with a close button', () => {
    expect(normalizeSheet({})).toEqual({ detents: ['fit', 'large'], initialDetent: 'fit', dismissible: true, closeButton: true });
  });

  it('orders and deduplicates detents, and opens on one that exists', () => {
    expect(normalizeSheet({ detents: ['large', 'fit', 'large'] }).detents).toEqual(['fit', 'large']);
    expect(normalizeSheet({ detents: ['large'], initialDetent: 'fit' })).toMatchObject({ detents: ['large'], initialDetent: 'large' });
    expect(normalizeSheet({ initialDetent: 'large' }).initialDetent).toBe('large');
    expect(normalizeSheet({ detents: [] }).detents).toEqual(['fit', 'large']);
  });

  it('a sheet that cannot be dismissed has no close button, whatever closeButton says', () => {
    expect(normalizeSheet({ dismissible: false, closeButton: true })).toMatchObject({ dismissible: false, closeButton: false });
    expect(normalizeSheet({ closeButton: false }).closeButton).toBe(false);
  });
});

describe.each(SCHEMES)('Sheet in %s', (scheme, colors) => {
  it('renders nothing where it is, and draws nothing until it is visible', async () => {
    await renderWithHosts(<Screen />, { scheme });
    expect(screen.queryByTestId('sheet-panel')).toBeNull();
    expect(screen.queryByText('Reject this exit pass?')).toBeNull();
  });

  it('opens with its title, subtitle, content, close button and grabber', async () => {
    await renderWithHosts(<Screen />, { scheme });
    await open();
    expect(screen.getByText('Reject this exit pass?')).toBeTruthy();
    expect(screen.getByText('They will see your reason.')).toBeTruthy();
    expect(screen.getByText('Reason')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(screen.getByTestId('sheet-grabber')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Reject this exit pass?' })).toBeTruthy();
  });

  it('is a glass panel with the mockup radius, laid out 8 pt in from the sides', async () => {
    await renderWithHosts(<Screen initial />, { scheme });
    const style = flat(panel().props.style);
    expect(style).toMatchObject({ position: 'absolute', left: 8, right: 8 });
    // Reduce Transparency is off, so the panel is a glass surface; its corner radius is the sheet's 40.
    const glass = screen.getAllByTestId('glass')[0];
    expect(flat(glass.props.style).borderRadius).toBe(40);
    expect(flat(screen.getByTestId('sheet-scrim').props.style)).toBeDefined();
    expect(flat(screen.getByTestId('sheet-scrim-fill', HIDDEN).props.style).backgroundColor).toBe(colors.scrim);
  });

  it('closes from the close button: onClose runs once, and the panel leaves after its exit', async () => {
    const onClose = jest.fn();
    await renderWithHosts(<Screen onClose={onClose} initial />, { scheme });
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('sheet-panel')).toBeTruthy();
    await advance(EXIT);
    expect(screen.queryByTestId('sheet-panel')).toBeNull();
    expect(sheetStore.get().entry).toBeNull();
  });

  it('takes no touches while it leaves, so a second tap does nothing and the app behind is free', async () => {
    const onClose = jest.fn();
    await renderWithHosts(<Screen onClose={onClose} initial />, { scheme });
    expect(screen.getByTestId('sheet-layer').props.pointerEvents).toBe('auto');
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByTestId('sheet-layer').props.pointerEvents).toBe('none');
    await advance(100);
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await fireEvent.press(screen.getByTestId('sheet-scrim'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes from a tap on the scrim', async () => {
    const onClose = jest.fn();
    await renderWithHosts(<Screen onClose={onClose} initial />, { scheme });
    await fireEvent.press(screen.getByTestId('sheet-scrim'));
    expect(onClose).toHaveBeenCalledTimes(1);
    await advance(EXIT);
    expect(screen.queryByTestId('sheet-panel')).toBeNull();
  });

  it('closes without calling onClose when its owner sets visible to false', async () => {
    const onClose = jest.fn();
    await renderWithHosts(
      <Sheet visible onClose={onClose} title="One">
        <Text>Body</Text>
      </Sheet>,
      { scheme },
    );
    await screen.rerender(
      withHosts(
        <Sheet visible={false} onClose={onClose} title="One">
          <Text>Body</Text>
        </Sheet>,
        { scheme },
      ),
    );
    await advance(EXIT);
    expect(screen.queryByTestId('sheet-panel')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('can be opened again after it closed', async () => {
    await renderWithHosts(<Screen />, { scheme });
    await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await advance(EXIT);
    await open();
    expect(screen.getAllByTestId('sheet-panel')).toHaveLength(1);
    expect(screen.getByText('Reason')).toBeTruthy();
  });

  it('removes the sheet when the screen that owns it goes away', async () => {
    await renderWithHosts(<Screen initial />, { scheme });
    expect(sheetStore.get().entry).not.toBeNull();
    await screen.rerender(withHosts(null, { scheme }));
    await advance(EXIT);
    expect(screen.queryByTestId('sheet-panel')).toBeNull();
  });

  it('shows what changes in its content while it is open', async () => {
    function Counter() {
      const [n, setN] = useState(0);
      return (
        <Sheet visible onClose={jest.fn()} title="Count">
          <PressableScale accessibilityLabel="More" onPress={() => setN(n + 1)}>
            <Text>{`Count ${n}`}</Text>
          </PressableScale>
        </Sheet>
      );
    }
    await renderWithHosts(<Counter />, { scheme });
    expect(screen.getByText('Count 0')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'More' }));
    expect(screen.getByText('Count 1')).toBeTruthy();
  });
});

describe('one sheet at a time', () => {
  it('opening a second sheet pushes the first out and tells its owner', async () => {
    const closeFirst = jest.fn();
    await renderWithHosts(
      <>
        <Sheet visible onClose={closeFirst} title="First">
          <Text>First body</Text>
        </Sheet>
        <Sheet visible={false} onClose={jest.fn()} title="Second">
          <Text>Second body</Text>
        </Sheet>
      </>,
    );
    expect(screen.getByText('First body')).toBeTruthy();
    await screen.rerender(
      withHosts(
        <>
          <Sheet visible onClose={closeFirst} title="First">
            <Text>First body</Text>
          </Sheet>
          <Sheet visible onClose={jest.fn()} title="Second">
            <Text>Second body</Text>
          </Sheet>
        </>,
      ),
    );
    expect(closeFirst).toHaveBeenCalledTimes(1);
    expect(screen.getAllByTestId('sheet-panel')).toHaveLength(1);
    expect(screen.getByText('Second body')).toBeTruthy();
    expect(screen.queryByText('First body')).toBeNull();
  });

  it('useSheet().present opens a sheet from code and replaces an open one', async () => {
    let api!: ReturnType<typeof useSheet>;
    function Probe() {
      const current = useSheet();
      useEffect(() => {
        api = current;
      });
      return null;
    }
    const onClose = jest.fn();
    await renderWithHosts(<Probe />);
    expect(api.isOpen).toBe(false);
    await act(async () => {
      api.present({ title: 'From code', children: <Text>Code body</Text>, onClose });
    });
    expect(screen.getByText('Code body')).toBeTruthy();
    expect(api.isOpen).toBe(true);
    await act(async () => {
      api.present({ title: 'Another', children: <Text>Another body</Text> });
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Code body')).toBeNull();
    expect(screen.getByText('Another body')).toBeTruthy();
  });

  it('content inside a sheet can close it and resize it through useSheet()', async () => {
    const onClose = jest.fn();
    function Inside() {
      const { dismiss, snapTo } = useSheet();
      return (
        <>
          <PressableScale accessibilityLabel="Bigger" onPress={() => snapTo('large')} />
          <PressableScale accessibilityLabel="Done" onPress={dismiss} />
        </>
      );
    }
    await renderWithHosts(
      <Sheet visible onClose={onClose} title="Inside">
        <Inside />
      </Sheet>,
    );
    await measure();
    const fit = position();
    expect(fit).toBeGreaterThan(0);
    await fireEvent.press(screen.getByRole('button', { name: 'Bigger' }));
    await advance(duration.sheet + 50);
    expect(position()).toBe(0);
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    await advance(EXIT);
    expect(screen.queryByTestId('sheet-panel')).toBeNull();
  });
});

describe('an owner that also calls useSheet()', () => {
  it('does not render in a loop: the Sheet updates the store on each render, and the hook only follows open or closed', async () => {
    let renders = 0;
    function Owner() {
      const { isOpen } = useSheet();
      return (
        <Sheet visible onClose={jest.fn()} title="Loop check">
          <Text>{isOpen ? 'open' : 'closed'}</Text>
        </Sheet>
      );
    }
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    await renderWithHosts(
      <Profiler id="owner" onRender={() => (renders += 1)}>
        <Owner />
      </Profiler>,
    );
    await advance(duration.sheet + 50);
    expect(error).not.toHaveBeenCalled();
    // A few renders: mount, the sheet opening, the hook noticing. Not hundreds.
    expect(renders).toBeLessThan(6);
    expect(screen.getByText('open')).toBeTruthy();
  });
});

describe('detents and the panel position', () => {
  it('waits below the screen until the content is measured, then rises to fit it', async () => {
    await renderWithHosts(<Screen initial />);
    await advance(duration.sheet + 50);
    const maxHeight = 1334 - 8 - 8;
    // Unmeasured: parked at the bottom.
    expect(position()).toBe(maxHeight);
    await measure(60, 300);
    expect(position()).toBeCloseTo(maxHeight - 360, 3);
  });

  it('never rises above the full height when the content is taller than the screen', async () => {
    await renderWithHosts(<Screen initial />);
    await measure(60, 5000);
    expect(position()).toBe(0);
  });

  it('follows the content when it grows while resting on the fit detent', async () => {
    await renderWithHosts(<Screen initial />);
    await measure(60, 300);
    const before = position();
    await fireEvent(screen.getByTestId('sheet-body'), 'contentSizeChange', 360, 500);
    await advance(duration.sheet + 50);
    expect(position()).toBeCloseTo(before - 200, 3);
  });

  it('opens on large when asked to', async () => {
    await renderWithHosts(<Screen initial initialDetent="large" />);
    await measure(60, 300);
    expect(position()).toBe(0);
  });

  it('a large-only sheet opens at the top, and its grabber is not a resize control', async () => {
    await renderWithHosts(<Screen initial detents={['large']} />);
    await advance(duration.sheet + 50);
    expect(position()).toBe(0);
    expect(screen.getByTestId('sheet-grabber').props.accessible).toBe(false);
  });

  it('the grabber toggles between fit and large when pressed, and is an adjustable control for VoiceOver', async () => {
    await renderWithHosts(<Screen initial />);
    await measure(60, 300);
    const fit = position();
    const grabber = screen.getByTestId('sheet-grabber');
    expect(grabber.props.accessibilityRole).toBe('adjustable');
    expect(grabber.props.accessibilityLabel).toBe('Resize sheet');
    expect(grabber.props.accessibilityValue).toEqual({ text: 'Fit to content' });
    await fireEvent.press(grabber);
    await advance(duration.sheet + 50);
    expect(position()).toBe(0);
    expect(screen.getByTestId('sheet-grabber').props.accessibilityValue).toEqual({ text: 'Large' });
    await fireEvent.press(screen.getByTestId('sheet-grabber'));
    await advance(duration.sheet + 50);
    expect(position()).toBeCloseTo(fit, 3);
  });

  it('VoiceOver can resize it with the adjustable actions', async () => {
    await renderWithHosts(<Screen initial />);
    await measure(60, 300);
    const grabber = screen.getByTestId('sheet-grabber');
    await fireEvent(grabber, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    await advance(duration.sheet + 50);
    expect(position()).toBe(0);
    await fireEvent(screen.getByTestId('sheet-grabber'), 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    await advance(duration.sheet + 50);
    expect(position()).toBeGreaterThan(0);
  });
});

describe('dragging', () => {
  const header = () => getByGestureTestId('sheet-header-pan');
  const drag = (translationY: number, velocityY = 0) =>
    act(async () => {
      fireGestureHandler(header(), [
        { state: State.BEGAN, translationY: 0 },
        { state: State.ACTIVE, translationY: 0 },
        { translationY: translationY / 2 },
        { translationY },
        { state: State.END, translationY, velocityY },
      ]);
      jest.advanceTimersByTime(0);
    });

  it('follows the finger while it moves the grabber', async () => {
    await renderWithHosts(<Screen initial />);
    await measure(60, 300);
    const rest = position();
    await act(async () => {
      fireGestureHandler(header(), [
        { state: State.BEGAN, translationY: 0 },
        { state: State.ACTIVE, translationY: 0 },
        { translationY: 40 },
      ]);
    });
    // Read at once: the helper ends the gesture, and the sheet then springs back.
    expect(position()).toBeCloseTo(rest + 40, 3);
  });

  it('closes when dragged down more than 100 pt below the fit position', async () => {
    const onClose = jest.fn();
    await renderWithHosts(<Screen initial onClose={onClose} />);
    await measure(60, 300);
    await drag(CLOSE_DRAG + 20);
    await advance(0);
    expect(onClose).toHaveBeenCalledTimes(1);
    await advance(EXIT);
    expect(screen.queryByTestId('sheet-panel')).toBeNull();
  });

  it('closes on a fast downward flick even over a short distance', async () => {
    const onClose = jest.fn();
    await renderWithHosts(<Screen initial onClose={onClose} />);
    await measure(60, 300);
    await drag(30, 1500);
    await advance(0);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('springs back to the fit position after a short slow drag', async () => {
    const onClose = jest.fn();
    await renderWithHosts(<Screen initial onClose={onClose} />);
    await measure(60, 300);
    const rest = position();
    await drag(40, 100);
    await advance(duration.sheet + 50);
    expect(onClose).not.toHaveBeenCalled();
    expect(position()).toBeCloseTo(rest, 3);
  });

  it('goes to the large detent when dragged up past halfway, or flicked up', async () => {
    await renderWithHosts(<Screen initial />);
    await measure(60, 300);
    const rest = position();
    await drag(-(rest * 0.6), -100);
    await advance(duration.sheet + 50);
    expect(position()).toBe(0);
    await screen.unmount();
    await advance(EXIT);
    await act(async () => {
      resetAllOverlays();
    });

    await renderWithHosts(<Screen initial />);
    await measure(60, 300);
    await drag(-40, -900);
    await advance(duration.sheet + 50);
    expect(position()).toBe(0);
  });

  it('rubber-bands past the top instead of following the finger all the way', async () => {
    await renderWithHosts(<Screen initial detents={['large']} />);
    await advance(duration.sheet + 50);
    await act(async () => {
      fireGestureHandler(header(), [
        { state: State.BEGAN, translationY: 0 },
        { state: State.ACTIVE, translationY: 0 },
        { translationY: -100 },
      ]);
    });
    await advance(16);
    // Dragging 100 up past the top moves the panel less than 100: a negative position, scaled down.
    expect(position()).toBeLessThan(0);
    expect(position()).toBeGreaterThan(-100);
  });

  it('a sheet that cannot be dismissed does not close, and has no close button', async () => {
    const onClose = jest.fn();
    await renderWithHosts(<Screen initial dismissible={false} onClose={onClose} />);
    await measure(60, 300);
    const rest = position();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    await drag(400, 2000);
    await advance(duration.sheet + 50);
    expect(onClose).not.toHaveBeenCalled();
    expect(position()).toBeCloseTo(rest, 3);
    await fireEvent.press(screen.getByTestId('sheet-scrim'));
    expect(onClose).not.toHaveBeenCalled();
    expect(sheetStore.get().entry).not.toBeNull();
  });

  describe('pulling down on the content', () => {
    const body = () => getByGestureTestId('sheet-body-pan');
    const pull = (translationY: number, velocityY = 0) =>
      act(async () => {
        fireGestureHandler(body(), [
          { state: State.BEGAN, translationY: 0 },
          { state: State.ACTIVE, translationY: 10 },
          { translationY: 12 },
          { translationY: translationY / 2 + 12 },
          { translationY: translationY + 12 },
          { state: State.END, translationY: translationY + 12, velocityY },
        ]);
      });

    it('closes the sheet from the top of the scroll', async () => {
      const onClose = jest.fn();
      await renderWithHosts(<Screen initial onClose={onClose} />);
      await measure(60, 300);
      await pull(CLOSE_DRAG + 40);
      await advance(0);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('does nothing while the content is scrolled down: the scroll keeps the gesture', async () => {
      const onClose = jest.fn();
      await renderWithHosts(<Screen initial onClose={onClose} />);
      await measure(60, 300);
      await fireEvent.scroll(screen.getByTestId('sheet-body'), { nativeEvent: { contentOffset: { x: 0, y: 80 } } });
      const rest = position();
      await pull(CLOSE_DRAG + 40, 2000);
      await advance(duration.sheet + 50);
      expect(onClose).not.toHaveBeenCalled();
      expect(position()).toBeCloseTo(rest, 3);
    });
  });
});

describe('keyboard', () => {
  // Keyboard has no public emit(): take the listener the sheet registers and call it as the system would.
  const listeners: Record<string, (event: unknown) => void> = {};
  beforeEach(() => {
    for (const name of Object.keys(listeners)) delete listeners[name];
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, listener: (event: unknown) => void) => {
      listeners[name] = listener;
      return { remove: jest.fn() };
    }) as never);
  });
  const keyboard = (height: number) =>
    act(async () => {
      listeners.keyboardWillChangeFrame({
        duration: 250,
        easing: 'keyboard',
        endCoordinates: { screenX: 0, screenY: 1334 - height, width: 750, height },
        startCoordinates: { screenX: 0, screenY: 1334, width: 750, height: 0 },
      });
      jest.advanceTimersByTime(400);
    });

  it('lifts the sheet by the height of the keyboard, and lowers it again', async () => {
    await renderWithHosts(<Screen initial />);
    await measure(60, 300);
    const rest = position();
    await keyboard(300);
    expect(position()).toBeCloseTo(rest - 300, 1);
    await keyboard(0);
    expect(position()).toBeCloseTo(rest, 1);
  });

  it('shortens a sheet that is already as tall as the screen instead of lifting it off the top', async () => {
    await renderWithHosts(<Screen initial initialDetent="large" />);
    await measure(60, 300);
    await keyboard(300);
    expect(position()).toBe(0);
    expect(flat(panel().props.style)).toBeDefined();
    expect(getAnimatedStyle(panel()).paddingBottom).toBeCloseTo(300, 1);
  });

  /** Where the panel's laid-out area ends on screen, and how tall its scroll view is, with a 60 pt header. */
  const visibleArea = () => {
    const { top, height } = flat(panel().props.style) as { top: number; height: number };
    const pad = getAnimatedStyle(panel()).paddingBottom as number;
    return { bottom: top + position() + height - pad, top: top + position(), viewport: height - pad - 60 };
  };

  it('keeps the content of a lifted fit sheet above the keyboard', async () => {
    await renderWithHosts(<Screen initial />);
    await measure(60, 300);
    await keyboard(300);
    const area = visibleArea();
    // The content (header and 300 pt) ends above the keyboard, and the scroll view is tall enough to show all of it.
    expect(area.top + 60 + 300).toBeLessThanOrEqual(Dimensions.get('window').height - 300);
    expect(area.viewport).toBeGreaterThanOrEqual(300);
  });

  it('a fit sheet with less free space above it than the keyboard ends above the keyboard, and the rest scrolls', async () => {
    await renderWithHosts(<Screen initial />);
    await measure(60, 900);
    const rest = position();
    expect(rest).toBeGreaterThan(0);
    expect(rest).toBeLessThan(500);
    await keyboard(500);
    expect(position()).toBe(0);
    const area = visibleArea();
    expect(area.bottom).toBeLessThanOrEqual(Dimensions.get('window').height - 500);
    // The scroll view is shorter than the content, so what does not fit can be scrolled into view.
    expect(area.viewport).toBeLessThan(900);
    await keyboard(0);
    expect(position()).toBeCloseTo(rest, 1);
    expect(getAnimatedStyle(panel()).paddingBottom).toBe(0);
  });

  it('on Android follows keyboardDidShow and keyboardDidHide, which carry no duration', async () => {
    const original = Platform.OS;
    Platform.OS = 'android';
    try {
      await renderWithHosts(<Screen initial />);
      await measure(60, 300);
      const rest = position();
      expect(Object.keys(listeners)).toEqual(expect.arrayContaining(['keyboardDidShow', 'keyboardDidHide']));
      expect(listeners.keyboardWillChangeFrame).toBeUndefined();
      await act(async () => {
        listeners.keyboardDidShow({ duration: 0, easing: 'keyboard', endCoordinates: { screenX: 0, screenY: 1000, width: 750, height: 280 } });
        jest.advanceTimersByTime(400);
      });
      expect(position()).toBeCloseTo(rest - 280, 1);
      await act(async () => {
        listeners.keyboardDidHide({ duration: 0, easing: 'keyboard', endCoordinates: { screenX: 0, screenY: 1334, width: 750, height: 0 } });
        jest.advanceTimersByTime(400);
      });
      expect(position()).toBeCloseTo(rest, 1);
    } finally {
      Platform.OS = original;
    }
  });

  it('puts the keyboard away when the sheet closes', async () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss');
    await renderWithHosts(<Screen initial />);
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await advance(10);
    expect(dismiss).toHaveBeenCalled();
  });
});

describe('screen readers', () => {
  it('hides the app behind a sheet from screen readers, and gives it back when the sheet closes', async () => {
    await renderWithHosts(<Screen />, { wrap: true });
    const app = () => screen.getByTestId('sheet-host-app', HIDDEN);
    expect(app().props.accessibilityElementsHidden).toBe(false);
    await open();
    expect(app().props.accessibilityElementsHidden).toBe(true);
    expect(app().props.importantForAccessibility).toBe('no-hide-descendants');
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(app().props.accessibilityElementsHidden).toBe(false);
    expect(app().props.importantForAccessibility).toBe('auto');
  });

  it('makes the sheet a modal view so that iOS ignores what is behind it, and reads its content', async () => {
    await renderWithHosts(<Screen initial />);
    expect(screen.getByTestId('sheet-layer').props.accessibilityViewIsModal).toBe(true);
    // The content is reachable: nothing inside is hidden from accessibility.
    expect(screen.getByText('Reason')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
    // The scrim is not a stop of its own.
    expect(screen.getByTestId('sheet-scrim', HIDDEN).props.accessible).toBe(false);
  });

  it('closes on the VoiceOver escape gesture', async () => {
    const onClose = jest.fn();
    await renderWithHosts(<Screen initial onClose={onClose} />);
    await act(async () => {
      screen.getByTestId('sheet-layer').props.onAccessibilityEscape();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not close on the escape gesture when it cannot be dismissed', async () => {
    await renderWithHosts(<Screen initial dismissible={false} />);
    expect(screen.getByTestId('sheet-layer').props.onAccessibilityEscape).toBeUndefined();
  });

  it('moves focus to the title once it has risen', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus');
    await renderWithHosts(<Screen initial />);
    expect(focus).not.toHaveBeenCalled();
    await advance(FOCUS_INTO_SHEET_MS + 10);
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it('without a title, moves focus to the grabber or the close button', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus');
    await renderWithHosts(<Screen initial title={undefined} subtitle={undefined} accessibilityLabel="Filters" />);
    await advance(FOCUS_INTO_SHEET_MS + 10);
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it('does not move focus into a sheet that closes before it has risen', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus');
    await renderWithHosts(<Screen initial />);
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await advance(FOCUS_INTO_SHEET_MS + 10);
    expect(focus).not.toHaveBeenCalled();
  });

  it('returns focus to the opener when the sheet closes', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus');
    const opener = createRef<View>();
    function WithOpener() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <View ref={opener} testID="opener">
            <PressableScale accessibilityLabel="Open it" onPress={() => setOpen(true)} />
          </View>
          <Sheet visible={open} onClose={() => setOpen(false)} title="Hello" opener={opener}>
            <NativeText>Body</NativeText>
          </Sheet>
        </>
      );
    }
    await renderWithHosts(<WithOpener />);
    await fireEvent.press(screen.getByRole('button', { name: 'Open it' }));
    await advance(FOCUS_INTO_SHEET_MS + 10);
    focus.mockClear();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(focus).not.toHaveBeenCalled();
    await advance(FOCUS_RETURN_MS + 10);
    expect(focus).toHaveBeenCalledTimes(1);
    expect(typeof focus.mock.calls[0][0]).toBe('number');
  });

  it('ignores an opener that points at nothing', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus');
    await renderWithHosts(<Screen initial opener={createRef<View>()} />);
    await advance(FOCUS_INTO_SHEET_MS + 10);
    focus.mockClear();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await advance(FOCUS_RETURN_MS + 10);
    expect(focus).not.toHaveBeenCalled();
  });
});

describe('Android back button', () => {
  // The iOS build of BackHandler that Jest loads does nothing: take the listener the host registers and call it.
  let handler: (() => boolean) | undefined;
  beforeEach(() => {
    handler = undefined;
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation(((_name: string, listener: () => boolean) => {
      handler = listener;
      return { remove: jest.fn() };
    }) as never);
  });
  const pressBack = () =>
    act(async () => {
      expect(handler).toBeDefined();
      expect(handler!()).toBe(true);
    });

  it('closes the sheet and is swallowed while a sheet is open', async () => {
    const onClose = jest.fn();
    await renderWithHosts(<Screen initial onClose={onClose} />);
    await pressBack();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('is swallowed, but does not close, a sheet that cannot be dismissed', async () => {
    const onClose = jest.fn();
    await renderWithHosts(<Screen initial dismissible={false} onClose={onClose} />);
    await pressBack();
    expect(onClose).not.toHaveBeenCalled();
    expect(sheetStore.get().entry).not.toBeNull();
  });
});

describe('Reduce Motion', () => {
  it('does not travel: the panel is placed at once and fades in', async () => {
    await renderWithHosts(<Screen initial />, { reduceMotion: true });
    await measure(60, 300);
    expect(position()).toBeCloseTo(1334 - 16 - 360, 3);
    expect(getAnimatedStyle(panel()).opacity).toBe(1);
  });

  it('starts transparent, so it fades instead of sliding', async () => {
    await renderWithHosts(<Screen initial />, { reduceMotion: true });
    expect(getAnimatedStyle(panel()).opacity).toBeLessThan(1);
  });

  it('fades out where it is instead of sliding down', async () => {
    await renderWithHosts(<Screen initial />, { reduceMotion: true });
    await measure(60, 300);
    const rest = position();
    await act(async () => {
      closeSheet(undefined, true);
    });
    await advance(duration.fade + 20);
    expect(position()).toBeCloseTo(rest, 3);
    expect(getAnimatedStyle(panel()).opacity).toBeCloseTo(0, 3);
  });
});

describe('without a host', () => {
  it('says so once in development instead of failing silently', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const ui = (
      <Sheet visible onClose={jest.fn()} title="No host">
        <Text>Body</Text>
      </Sheet>
    );
    await render(themed(ui));
    await advance(10);
    expect(warn.mock.calls.flat().join(' ')).toMatch(/SheetHost/);
    expect(warn).toHaveBeenCalledTimes(1);
    // A second sheet does not repeat it.
    await screen.rerender(themed(<>{ui}<Sheet visible onClose={jest.fn()}><></></Sheet></>));
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('is silent when a host is mounted', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    await renderWithHosts(<Screen initial />);
    await advance(10);
    expect(warn).not.toHaveBeenCalled();
  });
});
