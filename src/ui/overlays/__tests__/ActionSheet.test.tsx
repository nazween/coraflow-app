import React, { createRef, useState } from 'react';
import { AccessibilityInfo, BackHandler, View } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { getAnimatedStyle } from 'react-native-reanimated';

import { PressableScale, Text } from '@/ui/primitives';
import { SCHEMES, flat } from '@/ui/primitives/testing';
import { contrastRatio, duration } from '@/ui/theme';

import { ActionSheet } from '../ActionSheet';
import { Sheet } from '../Sheet';
import { confirm } from '../confirm';
import { FOCUS_INTO_SHEET_MS, FOCUS_RETURN_MS, OVERLAY_EXIT_MS, actionStore, sheetStore } from '../overlayStore';
import { toast, toastStore } from '../toast';
import { advance, renderWithHosts, resetAllOverlays, withHosts } from '../testing';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

// The press handler a tap on this element would reach, as RNTL finds it. Calling it directly lets a test land two taps in
// one frame, before React redraws, which fireEvent (one awaited act per tap) cannot do.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { findEventHandler } = require('@testing-library/react-native/dist/events/propagation');
const pressHandler = (element: unknown): (() => void) => {
  const { handler } = findEventHandler(element, 'press', { bubbles: true });
  if (!handler) throw new Error('No press handler');
  return () => handler({ nativeEvent: {} });
};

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

/** A confirm() that is awaited by the test: resolves with the answer once the sheet is answered. */
function ask(options: Parameters<typeof confirm>[0] = {}) {
  let answer: boolean | undefined;
  const promise = confirm(options).then((value) => {
    answer = value;
    return value;
  });
  return { promise, answer: () => answer };
}

describe('confirm()', () => {
  it('shows the title, the message, the confirm action and Cancel', async () => {
    await renderWithHosts(null);
    await act(async () => {
      void ask({ title: 'Sign out?', message: 'PIN unlock stops working here.', confirmLabel: 'Sign out', destructive: true });
    });
    expect(screen.getByText('Sign out?')).toBeTruthy();
    expect(screen.getByText('PIN unlock stops working here.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
  });

  it('resolves true when the person confirms', async () => {
    await renderWithHosts(null);
    let q!: ReturnType<typeof ask>;
    await act(async () => {
      q = ask({ confirmLabel: 'Delete', destructive: true });
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    await expect(q.promise).resolves.toBe(true);
    await advance(OVERLAY_EXIT_MS + 20);
    expect(screen.queryByTestId('action-sheet')).toBeNull();
    expect(actionStore.get().entry).toBeNull();
  });

  it('resolves false on Cancel', async () => {
    await renderWithHosts(null);
    let q!: ReturnType<typeof ask>;
    await act(async () => {
      q = ask({ confirmLabel: 'Delete' });
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await expect(q.promise).resolves.toBe(false);
  });

  it('resolves false on a tap outside, on the VoiceOver escape and on the Android back button', async () => {
    let handler: (() => boolean) | undefined;
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation(((_name: string, listener: () => boolean) => {
      handler = listener;
      return { remove: jest.fn() };
    }) as never);
    await renderWithHosts(null);

    let q!: ReturnType<typeof ask>;
    await act(async () => {
      q = ask();
    });
    await fireEvent.press(screen.getByTestId('action-sheet-scrim'));
    await expect(q.promise).resolves.toBe(false);
    await advance(OVERLAY_EXIT_MS + 20);

    await act(async () => {
      q = ask();
    });
    await act(async () => {
      screen.getByTestId('action-sheet-layer').props.onAccessibilityEscape();
    });
    await expect(q.promise).resolves.toBe(false);
    await advance(OVERLAY_EXIT_MS + 20);

    await act(async () => {
      q = ask();
    });
    await act(async () => {
      expect(handler!()).toBe(true);
    });
    await expect(q.promise).resolves.toBe(false);
  });

  it('a second confirm() resolves the first with false and takes its place', async () => {
    await renderWithHosts(null);
    let first!: ReturnType<typeof ask>;
    let second!: ReturnType<typeof ask>;
    await act(async () => {
      first = ask({ title: 'First?', confirmLabel: 'One' });
    });
    await act(async () => {
      second = ask({ title: 'Second?', confirmLabel: 'Two' });
    });
    await expect(first.promise).resolves.toBe(false);
    expect(screen.getAllByTestId('action-sheet')).toHaveLength(1);
    expect(screen.queryByText('First?')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Two' }));
    await expect(second.promise).resolves.toBe(true);
  });

  it('settles only once: confirming, then the close, does not turn the answer into false', async () => {
    await renderWithHosts(null);
    let q!: ReturnType<typeof ask>;
    await act(async () => {
      q = ask({ confirmLabel: 'Yes' });
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Yes' }));
    await advance(OVERLAY_EXIT_MS + 20);
    await expect(q.promise).resolves.toBe(true);
  });

  it('defaults the words to Confirm and Cancel, and takes a different Cancel', async () => {
    await renderWithHosts(null);
    await act(async () => {
      void ask();
    });
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeTruthy();
    await act(async () => {
      void ask({ cancelLabel: 'Stay', confirmLabel: 'Leave' });
    });
    expect(screen.getByRole('button', { name: 'Stay' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Leave' })).toBeTruthy();
  });

  it('opens above an open sheet without closing it, and closes the toast', async () => {
    await renderWithHosts(
      <Sheet visible onClose={jest.fn()} title="Details">
        <Text>Sheet body</Text>
      </Sheet>,
    );
    await act(async () => {
      toast({ message: 'Hi' });
    });
    await act(async () => {
      void ask({ confirmLabel: 'Go' });
    });
    // The sheet stays, but it is behind a modal layer now, so a screen reader no longer sees it.
    expect(screen.queryByText('Sheet body')).toBeNull();
    expect(screen.getByText('Sheet body', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByTestId('sheet-layer', { includeHiddenElements: true }).props.accessibilityViewIsModal).toBe(false);
    expect(screen.getByTestId('action-sheet-layer').props.accessibilityViewIsModal).toBe(true);
    expect(screen.getByRole('button', { name: 'Go' })).toBeTruthy();
    expect(sheetStore.get().entry).not.toBeNull();
    expect(toastStore.get().current).toBeNull();
    // The action sheet layer is drawn after the sheet, so it is on top.
    const layers = screen.getAllByTestId(/^(action-)?sheet-layer$/, { includeHiddenElements: true });
    expect(layers.map((node) => node.props.testID)).toEqual(['sheet-layer', 'action-sheet-layer']);
  });

  it('hides the app from screen readers while it is open', async () => {
    await renderWithHosts(<Text>App</Text>, { wrap: true });
    expect(screen.getByTestId('sheet-host-app', { includeHiddenElements: true }).props.accessibilityElementsHidden).toBe(false);
    await act(async () => {
      void ask();
    });
    expect(screen.getByTestId('sheet-host-app', { includeHiddenElements: true }).props.accessibilityElementsHidden).toBe(true);
    expect(screen.getByTestId('action-sheet-layer').props.accessibilityViewIsModal).toBe(true);
  });

  it('returns screen reader focus to the opener', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus');
    const opener = createRef<View>();
    await renderWithHosts(<View ref={opener} />);
    let q!: ReturnType<typeof ask>;
    await act(async () => {
      q = ask({ opener });
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await q.promise;
    expect(focus).not.toHaveBeenCalled();
    await advance(FOCUS_RETURN_MS + 10);
    expect(focus).toHaveBeenCalledTimes(1);
  });
});

describe.each(SCHEMES)('ActionSheet look in %s', (scheme, colors) => {
  it('has a message card with sky-ink actions, and a separate Cancel card, 26 pt radius', async () => {
    await renderWithHosts(null, { scheme });
    await act(async () => {
      void ask({ message: 'Sign out of CoraFlow on this iPhone?', confirmLabel: 'Sign out', destructive: true });
    });
    const cards = screen.getAllByTestId('glass');
    expect(cards).toHaveLength(2);
    for (const card of cards) expect(flat(card.props.style).borderRadius).toBe(26);
    // The destructive label is the danger colour and 19 pt; Cancel is sky ink.
    expect(flat(screen.getByText('Sign out').props.style)).toMatchObject({ color: colors.danger, fontSize: 19 });
    expect(flat(screen.getByText('Cancel').props.style)).toMatchObject({ color: colors.skyInk, fontSize: 19 });
    expect(flat(screen.getByText('Sign out of CoraFlow on this iPhone?').props.style).color).toBe(colors.muted);
  });

  it('keeps every label readable on the pressed row and on the sheet surface (4.5:1)', () => {
    for (const ink of [colors.danger, colors.skyInk]) {
      expect(contrastRatio(ink, colors.pressedCard)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(ink, colors.sheetBg, colors.card)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('rows are at least 58 pt high and press to the pale fill, never the grey red fails on', async () => {
    await renderWithHosts(null, { scheme });
    await act(async () => {
      void ask({ confirmLabel: 'Delete', destructive: true });
    });
    const row = screen.getByTestId('action-sheet-action-0');
    const idle = flat(typeof row.props.style === 'function' ? row.props.style({ pressed: false }) : row.props.style);
    expect(idle.minHeight).toBe(58);
    await fireEvent(row, 'pressIn');
    expect(flat(screen.getByTestId('action-sheet-action-0').props.style).backgroundColor).toBe(colors.pressedCard);
  });

  it('rises on the sheet curve and fades the scrim in', async () => {
    await renderWithHosts(null, { scheme });
    await act(async () => {
      void ask();
    });
    await advance(duration.morph + 50);
    expect(getAnimatedStyle(screen.getByTestId('action-sheet')).opacity).toBe(1);
    const translate = (getAnimatedStyle(screen.getByTestId('action-sheet')).transform as { translateY: number }[])[0].translateY;
    expect(translate).toBeCloseTo(0, 3);
    expect(flat(screen.getByTestId('action-sheet-scrim-fill', { includeHiddenElements: true }).props.style).backgroundColor).toBe(colors.scrim);
  });
});

describe('ActionSheet (declarative)', () => {
  function Screen({ onChoose = jest.fn(), onClose = jest.fn() }: { onChoose?: () => void; onClose?: () => void }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        <PressableScale accessibilityLabel="More" onPress={() => setOpen(true)} />
        <ActionSheet
          visible={open}
          onClose={() => {
            onClose();
            setOpen(false);
          }}
          title="Export"
          message="Choose a format."
          actions={[
            { label: 'Excel', onPress: onChoose },
            { label: 'Remove', destructive: true, onPress: jest.fn() },
            { label: 'Unavailable', disabled: true },
          ]}
        />
      </>
    );
  }

  it('lists its actions, runs the chosen one, then closes and tells its owner', async () => {
    const onChoose = jest.fn();
    const onClose = jest.fn();
    await renderWithHosts(<Screen onChoose={onChoose} onClose={onClose} />);
    await fireEvent.press(screen.getByRole('button', { name: 'More' }));
    expect(screen.getByText('Export')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Excel' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Excel' }));
    expect(onChoose).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    await advance(OVERLAY_EXIT_MS + 20);
    expect(screen.queryByText('Export')).toBeNull();
  });

  it('takes no presses while it leaves: a second tap does not run the action again', async () => {
    const onChoose = jest.fn();
    const onClose = jest.fn();
    await renderWithHosts(<Screen onChoose={onChoose} onClose={onClose} />);
    await fireEvent.press(screen.getByRole('button', { name: 'More' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Excel' }));
    expect(screen.getByTestId('action-sheet-layer').props.pointerEvents).toBe('none');
    await advance(100);
    await fireEvent.press(screen.getByRole('button', { name: 'Excel' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await fireEvent.press(screen.getByTestId('action-sheet-scrim'));
    expect(onChoose).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('runs the action once when two taps land before it redraws', async () => {
    const onChoose = jest.fn();
    const onClose = jest.fn();
    await renderWithHosts(<Screen onChoose={onChoose} onClose={onClose} />);
    await fireEvent.press(screen.getByRole('button', { name: 'More' }));
    const choose = pressHandler(screen.getByRole('button', { name: 'Excel' }));
    const cancel = pressHandler(screen.getByRole('button', { name: 'Cancel' }));
    await act(async () => {
      choose();
      choose();
      cancel();
    });
    expect(onChoose).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('moves screen reader focus into itself once it has risen, and not when it closes first', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus');
    await renderWithHosts(<Screen />);
    await fireEvent.press(screen.getByRole('button', { name: 'More' }));
    expect(focus).not.toHaveBeenCalled();
    await advance(FOCUS_INTO_SHEET_MS + 10);
    expect(focus).toHaveBeenCalledTimes(1);

    focus.mockClear();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await advance(OVERLAY_EXIT_MS + 20);
    await fireEvent.press(screen.getByRole('button', { name: 'More' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await advance(FOCUS_INTO_SHEET_MS + 10);
    // Only the return of focus to the (absent) opener could run, and it has none: nothing moves focus.
    expect(focus).not.toHaveBeenCalled();
  });

  it('with no title or message, focus goes to the first action', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus');
    await renderWithHosts(<ActionSheet visible onClose={jest.fn()} actions={[{ label: 'One' }]} />);
    await advance(FOCUS_INTO_SHEET_MS + 10);
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it('cancelling tells the owner without running an action', async () => {
    const onChoose = jest.fn();
    const onClose = jest.fn();
    await renderWithHosts(<Screen onChoose={onChoose} onClose={onClose} />);
    await fireEvent.press(screen.getByRole('button', { name: 'More' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(onChoose).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a disabled action does nothing and says it is disabled', async () => {
    await renderWithHosts(<Screen />);
    await fireEvent.press(screen.getByRole('button', { name: 'More' }));
    const row = screen.getByRole('button', { name: 'Unavailable' });
    expect(row.props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('closes without calling onClose when its owner sets visible to false', async () => {
    const onClose = jest.fn();
    const actions = [{ label: 'One' }];
    await renderWithHosts(<ActionSheet visible onClose={onClose} actions={actions} />);
    expect(screen.getByRole('button', { name: 'One' })).toBeTruthy();
    await screen.rerender(withHosts(<ActionSheet visible={false} onClose={onClose} actions={actions} />));
    await advance(OVERLAY_EXIT_MS + 20);
    expect(screen.queryByRole('button', { name: 'One' })).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('shows changed actions while it is open', async () => {
    const onClose = jest.fn();
    await renderWithHosts(<ActionSheet visible onClose={onClose} actions={[{ label: 'Before' }]} />);
    await screen.rerender(withHosts(<ActionSheet visible onClose={onClose} actions={[{ label: 'After' }]} />));
    expect(screen.queryByRole('button', { name: 'Before' })).toBeNull();
    expect(screen.getByRole('button', { name: 'After' })).toBeTruthy();
  });

  it('takes a different cancel label', async () => {
    await renderWithHosts(<ActionSheet visible onClose={jest.fn()} actions={[{ label: 'One' }]} cancelLabel="Not now" />);
    expect(screen.getByRole('button', { name: 'Not now' })).toBeTruthy();
  });
});

describe('Reduce Motion', () => {
  it('fades the action sheet in without travel', async () => {
    await renderWithHosts(null, { reduceMotion: true });
    await act(async () => {
      void ask();
    });
    await advance(duration.fade + 50);
    const style = getAnimatedStyle(screen.getByTestId('action-sheet')) as { opacity: number; transform: { translateY: number }[] };
    expect(style.opacity).toBe(1);
    expect(style.transform[0].translateY).toBe(0);
  });
});
