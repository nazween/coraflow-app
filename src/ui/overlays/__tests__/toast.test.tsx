import React from 'react';
import { AccessibilityInfo, Platform, Text as NativeText, processColor } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { getAnimatedStyle } from 'react-native-reanimated';

import { contrastRatio, duration, TOAST_INK, type Colors } from '@/ui/theme';
import { SCHEMES, flat, themed } from '@/ui/primitives/testing';

import { Sheet } from '../Sheet';
import { TAB_BAR_HEIGHT, tabBarBottom } from '../metrics';
import { SheetHost } from '../SheetHost';
import { ToastHost } from '../ToastHost';
import { TOAST_DEFAULT_MS, UNDO_WINDOW_MS, toast, toastStore } from '../toast';
import { advance, renderWithHosts, resetAllOverlays, withHosts } from '../testing';

// The press handler a tap on this element would reach, as RNTL finds it. Calling it directly lets a test land two taps in
// one frame, before React redraws, which fireEvent (one awaited act per tap) cannot do.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { findEventHandler } = require('@testing-library/react-native/dist/events/propagation');
const pressHandler = (element: unknown): (() => void) => {
  const { handler } = findEventHandler(element, 'press', { bubbles: true });
  if (!handler) throw new Error('No press handler');
  return () => handler({ nativeEvent: {} });
};

beforeEach(() => jest.useFakeTimers());
afterEach(async () => {
  await act(async () => {
    resetAllOverlays();
  });
  jest.useRealTimers();
});

describe('toast()', () => {
  it('shows a message, then removes it after the default time', async () => {
    await renderWithHosts(null);
    await act(async () => {
      toast({ message: 'Saved' });
    });
    expect(screen.getByText('Saved')).toBeTruthy();
    await advance(TOAST_DEFAULT_MS - 10);
    expect(screen.getByText('Saved')).toBeTruthy();
    await advance(20);
    // The toast fades out for a moment and is then gone.
    await advance(400);
    expect(screen.queryByText('Saved')).toBeNull();
    expect(toastStore.get().current).toBeNull();
  });

  it('keeps a toast with an action for the 5 second Undo window', async () => {
    await renderWithHosts(null);
    await act(async () => {
      toast({ message: 'Approved', action: { label: 'Undo', onPress: jest.fn() } });
    });
    await advance(UNDO_WINDOW_MS - 20);
    expect(toastStore.get().current).not.toBeNull();
    await advance(40);
    expect(toastStore.get().current).toBeNull();
  });

  it('takes its own duration, and 0 or Infinity keeps it until something replaces it', async () => {
    await renderWithHosts(null);
    await act(async () => {
      toast({ message: 'Short', duration: 1000 });
    });
    await advance(1010);
    expect(toastStore.get().current).toBeNull();
    await act(async () => {
      toast({ message: 'Sticky', duration: 0 });
    });
    await advance(60_000);
    expect(toastStore.get().current?.message).toBe('Sticky');
    await act(async () => {
      toast({ message: 'Also sticky', duration: Infinity });
    });
    await advance(60_000);
    expect(toastStore.get().current?.message).toBe('Also sticky');
  });

  it('runs the action once, closes the toast and reports "action"', async () => {
    const onPress = jest.fn();
    const onDismiss = jest.fn();
    await renderWithHosts(null);
    await act(async () => {
      toast({ message: 'Approved', action: { label: 'Undo', onPress }, onDismiss });
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledWith('action');
    expect(toastStore.get().current).toBeNull();
    // The timer is gone: nothing fires later.
    await advance(UNDO_WINDOW_MS + 100);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('does not run the action once the Undo window has timed out, while the toast fades away', async () => {
    const onUndo = jest.fn();
    const onDismiss = jest.fn();
    await renderWithHosts(null);
    await act(async () => {
      toast.undo('Rejected', onUndo, { onDismiss });
    });
    await advance(UNDO_WINDOW_MS + 10);
    expect(onDismiss).toHaveBeenCalledWith('timeout');
    // Still drawn for its fade, but it takes no touches and its button is off.
    expect(toastStore.get().leaving).not.toBeNull();
    expect(screen.getByTestId('toast').props.pointerEvents).toBe('none');
    const undo = screen.getByRole('button', { name: 'Undo' });
    expect(undo.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(undo);
    expect(onUndo).not.toHaveBeenCalled();
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('runs the action once on a double tap, even when both taps land before the toast redraws', async () => {
    const onUndo = jest.fn();
    const onDismiss = jest.fn();
    await renderWithHosts(null);
    await act(async () => {
      toast.undo('Rejected', onUndo, { onDismiss });
    });
    const undo = pressHandler(screen.getByRole('button', { name: 'Undo' }));
    await act(async () => {
      undo();
      undo();
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledWith('action');
  });

  it('toast.undo shows an Undo button with the arrow, for 5 seconds', async () => {
    const onUndo = jest.fn();
    await renderWithHosts(null);
    await act(async () => {
      toast.undo('Rejected', onUndo);
    });
    const entry = toastStore.get().current!;
    expect(entry.duration).toBe(UNDO_WINDOW_MS);
    expect(entry.action).toMatchObject({ label: 'Undo', icon: 'undo' });
    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it('shows one toast at a time: a new one replaces the old, which hears "replaced"', async () => {
    const first = jest.fn();
    await renderWithHosts(null);
    await act(async () => {
      toast({ message: 'First', onDismiss: first });
    });
    await act(async () => {
      toast({ message: 'Second' });
    });
    await advance(400);
    expect(screen.queryByText('First')).toBeNull();
    expect(screen.getByText('Second')).toBeTruthy();
    expect(screen.getAllByTestId('toast')).toHaveLength(1);
    expect(first).toHaveBeenCalledWith('replaced');
  });

  it('a replaced toast does not end the new one early', async () => {
    await renderWithHosts(null);
    await act(async () => {
      toast({ message: 'First', duration: 1000 });
    });
    await advance(800);
    await act(async () => {
      toast({ message: 'Second', duration: 3000 });
    });
    await advance(1000);
    expect(toastStore.get().current?.message).toBe('Second');
  });

  it('can be dismissed from its handle, and a stale handle does nothing', async () => {
    const onDismiss = jest.fn();
    await renderWithHosts(null);
    let handle!: ReturnType<typeof toast>;
    await act(async () => {
      handle = toast({ message: 'One', onDismiss });
    });
    await act(async () => handle.dismiss());
    expect(toastStore.get().current).toBeNull();
    expect(onDismiss).toHaveBeenCalledWith('manual');
    await act(async () => {
      toast({ message: 'Two' });
    });
    await act(async () => handle.dismiss());
    expect(toastStore.get().current?.message).toBe('Two');
    await act(async () => toast.dismiss());
    expect(toastStore.get().current).toBeNull();
  });

  it('opening a sheet closes the toast', async () => {
    const onDismiss = jest.fn();
    const closed = (
      <Sheet visible={false} onClose={jest.fn()} title="Details">
        <></>
      </Sheet>
    );
    await renderWithHosts(closed);
    await act(async () => {
      toast({ message: 'Hello', onDismiss });
    });
    expect(toastStore.get().current).not.toBeNull();
    await screen.rerender(
      withHosts(
        <Sheet visible onClose={jest.fn()} title="Details">
          <></>
        </Sheet>,
      ),
    );
    expect(toastStore.get().current).toBeNull();
    expect(onDismiss).toHaveBeenCalledWith('sheet');
  });
});

describe('ToastHost', () => {
  it('announces each new toast to screen readers', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await renderWithHosts(null);
    await act(async () => {
      toast({ message: 'Saved' });
    });
    expect(announce).toHaveBeenCalledWith('Saved');
    await act(async () => {
      toast({ message: 'Failed', tone: 'danger' });
    });
    expect(announce).toHaveBeenCalledWith('Failed');
    expect(announce).toHaveBeenCalledTimes(2);
  });

  it('reads as one alert when it has no button, and keeps its button separate when it has one', async () => {
    await renderWithHosts(null);
    await act(async () => {
      toast({ message: 'Saved' });
    });
    expect(screen.getByTestId('toast').props.accessible).toBe(true);
    expect(screen.getByTestId('toast').props.accessibilityRole).toBe('alert');
    await act(async () => {
      toast({ message: 'Approved', action: { label: 'Undo', onPress: jest.fn() } });
    });
    expect(screen.getByTestId('toast').props.accessible).toBe(false);
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy();
  });

  it('works the same on Android', async () => {
    const original = Platform.OS;
    Platform.OS = 'android';
    try {
      const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
      await renderWithHosts(null);
      await act(async () => {
        toast({ message: 'Saved' });
      });
      expect(announce).toHaveBeenCalledWith('Saved');
    } finally {
      Platform.OS = original;
    }
  });

  it('sits above the tab bar by default, and takes another offset', async () => {
    await renderWithHosts(null);
    await act(async () => {
      toast({ message: 'Saved' });
    });
    const layer = flat(screen.getByTestId('toast-layer').props.style);
    // The mockup's toast bottom is 108 on a phone whose bar is 22 + 66 from the bottom.
    expect(layer.paddingBottom).toBe(tabBarBottom(0) + TAB_BAR_HEIGHT + 20);
    expect(layer.paddingBottom).toBe(108);
    await screen.unmount();
    await render(themed(<ToastHost bottomOffset={40} />));
    await act(async () => {
      toast({ message: 'Again' });
    });
    expect(flat(screen.getByTestId('toast-layer').props.style).paddingBottom).toBe(40);
  });

  it('lets touches through the layer to the screen behind', async () => {
    await renderWithHosts(null);
    await act(async () => {
      toast({ message: 'Saved' });
    });
    expect(screen.getByTestId('toast-layer').props.pointerEvents).toBe('box-none');
  });

  it('wraps a long message instead of clipping it, inside the screen margins', async () => {
    await renderWithHosts(null);
    await act(async () => {
      toast({ message: 'A long message that has to wrap onto more lines when the phone text is large' });
    });
    const pill = flat(screen.getByTestId('toast').props.style);
    expect(pill.maxWidth).toBeGreaterThan(0);
    expect(pill.height).toBeUndefined();
    expect(pill.minHeight).toBe(52);
  });
});

describe('where the toast is drawn', () => {
  it('is drawn by the SheetHost, after the sheets, so that it is above an open sheet', async () => {
    await renderWithHosts(
      <Sheet visible onClose={jest.fn()} title="Details">
        <></>
      </Sheet>,
    );
    await act(async () => {
      toast({ message: 'Could not save', tone: 'danger' });
    });
    const layers = screen.getAllByTestId(/^(sheet|toast)-layer$/, { includeHiddenElements: true });
    expect(layers.map((node) => node.props.testID)).toEqual(['sheet-layer', 'toast-layer']);
    // A screen reader inside the modal sheet does not reach the toast, but it hears it announced.
    expect(screen.getAllByTestId('toast', { includeHiddenElements: true })).toHaveLength(1);
  });

  it('is drawn once when the ToastHost is inside the SheetHost, wrapping the app, or beside it', async () => {
    await render(
      themed(
        <SheetHost>
          <ToastHost>
            <NativeText>The app</NativeText>
          </ToastHost>
        </SheetHost>,
      ),
    );
    await act(async () => {
      toast({ message: 'Once' });
    });
    expect(screen.getByText('The app')).toBeTruthy();
    expect(screen.getAllByTestId('toast')).toHaveLength(1);
    await screen.unmount();
    await act(async () => {
      resetAllOverlays();
    });
    await render(
      themed(
        <>
          <ToastHost />
          <SheetHost />
        </>,
      ),
    );
    await act(async () => {
      toast({ message: 'Twice?' });
    });
    expect(screen.getAllByTestId('toast')).toHaveLength(1);
  });

  it('draws the toast itself when there is no SheetHost, and the offset of the ToastHost reaches the SheetHost layer', async () => {
    await render(themed(<ToastHost />));
    await act(async () => {
      toast({ message: 'Alone' });
    });
    expect(screen.getAllByTestId('toast')).toHaveLength(1);
    await screen.unmount();
    await act(async () => {
      resetAllOverlays();
    });
    await render(
      themed(
        <>
          <SheetHost />
          <ToastHost bottomOffset={40} />
        </>,
      ),
    );
    await act(async () => {
      toast({ message: 'Placed' });
    });
    expect(flat(screen.getByTestId('toast-layer').props.style).paddingBottom).toBe(40);
  });
});

describe.each(SCHEMES)('Toast look in %s', (scheme, colors: Colors) => {
  it('is the toast colour with white text, radius 26', async () => {
    await renderWithHosts(null, { scheme });
    await act(async () => {
      toast({ message: 'Saved' });
    });
    const pill = flat(screen.getByTestId('toast').props.style);
    expect(pill).toMatchObject({ backgroundColor: colors.toastBg, borderRadius: 26, minHeight: 52 });
    expect(flat(screen.getByText('Saved').props.style).color).toBe(TOAST_INK);
    expect(contrastRatio(TOAST_INK, colors.toastBg)).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ['success', 'teal'],
    ['danger', 'pink'],
    ['info', 'sky'],
  ] as const)('the %s tone draws its icon in %s', async (tone, token) => {
    await renderWithHosts(null, { scheme });
    await act(async () => {
      toast({ message: 'Hello', tone });
    });
    // The icon is an svg whose stroke is the colour as a number.
    const json = JSON.stringify(screen.getByTestId('toast').children);
    expect(json).toContain(`"payload":${String(processColor(colors[token]))}`);
  });

  it('draws the Undo label in sky on the toast action wash, holding 4.5:1', async () => {
    await renderWithHosts(null, { scheme });
    await act(async () => {
      toast.undo('Done', jest.fn());
    });
    const label = flat(screen.getByText('Undo').props.style);
    expect(label.color).toBe(colors.sky);
    const action = flat(screen.getByTestId('toast-action').props.style);
    expect(action.backgroundColor).toBe(colors.toastAction);
    expect(action.minHeight).toBe(44);
    // Sky on its wash over the toast colour.
    expect(contrastRatio(colors.sky, colors.toastAction, colors.toastBg)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('Toast motion', () => {
  it('rises 22 pt as it fades in, and only fades under Reduce Motion', async () => {
    await renderWithHosts(null);
    await act(async () => {
      toast({ message: 'Saved' });
    });
    await advance(10);
    const start = getAnimatedStyle(screen.getByTestId('toast')) as { opacity: number; transform: { translateY: number }[] };
    expect(start.transform[0].translateY).toBeGreaterThan(0);
    expect(start.transform[0].translateY).toBeLessThanOrEqual(22);
    await advance(duration.standard + 50);
    const end = getAnimatedStyle(screen.getByTestId('toast')) as { opacity: number; transform: { translateY: number }[] };
    expect(end.opacity).toBe(1);
    expect(end.transform[0].translateY).toBeCloseTo(0, 5);
    await screen.unmount();

    await renderWithHosts(null, { reduceMotion: true });
    await act(async () => {
      toast({ message: 'Saved again' });
    });
    await advance(10);
    const still = getAnimatedStyle(screen.getByTestId('toast')) as { transform: { translateY: number }[] };
    expect(still.transform[0].translateY).toBe(0);
  });
});
