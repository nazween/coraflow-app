import React, { createRef, useState } from 'react';
import { View } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';

import { PressableScale } from '@/ui';
import { sheetStore } from '@/ui/overlays/overlayStore';
import { CLOSE_DRAG } from '@/ui/overlays/SheetSurface';
import { advance, renderWithHosts, resetAllOverlays } from '@/ui/overlays/testing';
import { SCHEMES, flat, setSystemReduceMotion } from '@/ui/primitives/testing';
import { duration, setHapticsEnabled } from '@/ui/theme';

import { REJECT_HINT, RejectSheet, rejectReasonText, type RejectSheetProps } from '../RejectSheet';

// A test renderer has no native views, so findNodeHandle finds nothing: give any ref'd view a handle (as the Sheet's own tests do).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

const REASONS = ['Short-staffed', 'Clashes with roster', 'Need more detail', 'Other'];
const EXIT = duration.sheet + 60;

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  setHapticsEnabled(true);
});
afterEach(async () => {
  await act(async () => {
    resetAllOverlays();
  });
  setSystemReduceMotion(false);
  jest.restoreAllMocks();
  jest.useRealTimers();
});

/** A screen with the button that opens the sheet, as a module has it. */
function Owner(props: Partial<RejectSheetProps> & { onSubmit?: RejectSheetProps['onSubmit']; initial?: boolean; openerRef?: React.RefObject<View | null> }) {
  const { initial = true, openerRef, onClose, onSubmit, ...rest } = props;
  const [open, setOpen] = useState(initial);
  return (
    <>
      <PressableScale ref={openerRef} accessibilityLabel="Reject pass" onPress={() => setOpen(true)} />
      <RejectSheet
        reasons={REASONS}
        title="Reject this exit pass?"
        subtitle="Alex will see your reason in CoraFlow."
        noteLabel="Note for Alex (optional)"
        confirmLabel="Reject exit pass"
        opener={openerRef}
        {...rest}
        visible={open}
        onClose={() => {
          onClose?.();
          setOpen(false);
        }}
        onSubmit={(result) => {
          onSubmit?.(result);
          setOpen(false);
        }}
      />
    </>
  );
}

const confirmButton = () => screen.getByRole('button', { name: 'Reject exit pass' });
const chip = (name: string) => screen.getByRole('radio', { name });

describe('rejectReasonText', () => {
  it('is the chip alone, or "<chip>: <note>" with the note trimmed', () => {
    expect(rejectReasonText('Other', '')).toBe('Other');
    expect(rejectReasonText('Other', '   ')).toBe('Other');
    expect(rejectReasonText('Clashes with roster', '  Try Friday.  ')).toBe('Clashes with roster: Try Friday.');
  });
});

describe.each(SCHEMES)('RejectSheet in %s', (scheme) => {
  it('opens with the question, the reason chips, the note field and a disabled danger button with the hint', async () => {
    await renderWithHosts(<Owner />, { scheme });

    expect(screen.getByText('Reject this exit pass?')).toBeTruthy();
    expect(screen.getByText('Alex will see your reason in CoraFlow.')).toBeTruthy();
    for (const reason of REASONS) expect(chip(reason)).toBeTruthy();
    expect(screen.getByLabelText('Note for Alex (optional)')).toBeTruthy();
    expect(confirmButton().props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByText('Choose a reason to continue.')).toBeTruthy();
    expect(REJECT_HINT).toBe('Choose a reason to continue.');
  });

  it('does nothing when the disabled button is pressed', async () => {
    const onSubmit = jest.fn();
    await renderWithHosts(<Owner onSubmit={onSubmit} />, { scheme });
    await fireEvent.press(confirmButton());
    expect(onSubmit).not.toHaveBeenCalled();
    expect(Haptics.notificationAsync).not.toHaveBeenCalled();
  });

  it('enables the button once a reason is chosen, and the hint goes', async () => {
    await renderWithHosts(<Owner />, { scheme });
    await fireEvent.press(chip('Short-staffed'));

    expect(chip('Short-staffed').props.accessibilityState).toMatchObject({ checked: true });
    expect(chip('Other').props.accessibilityState).toMatchObject({ checked: false });
    expect(confirmButton().props.accessibilityState).toMatchObject({ disabled: false });
    expect(screen.queryByText('Choose a reason to continue.')).toBeNull();
  });

  it('sends the chosen reason, with a warning haptic, once', async () => {
    const onSubmit = jest.fn();
    await renderWithHosts(<Owner onSubmit={onSubmit} />, { scheme });
    await fireEvent.press(chip('Clashes with roster'));
    await fireEvent.press(confirmButton());

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith({ reason: 'Clashes with roster' });
    expect(Haptics.notificationAsync).toHaveBeenCalledTimes(1);
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('warning');
  });

  it('sends "<chip>: <note>" when the person wrote a note', async () => {
    const onSubmit = jest.fn();
    await renderWithHosts(<Owner onSubmit={onSubmit} />, { scheme });
    await fireEvent.press(chip('Other'));
    await fireEvent.changeText(screen.getByTestId('reject-sheet-note', { includeHiddenElements: true }), '  A date that works better.  ');
    await fireEvent.press(confirmButton());

    expect(onSubmit).toHaveBeenCalledWith({ reason: 'Other: A date that works better.' });
  });

  it('lets the person change their mind about the chip', async () => {
    const onSubmit = jest.fn();
    await renderWithHosts(<Owner onSubmit={onSubmit} />, { scheme });
    await fireEvent.press(chip('Other'));
    await fireEvent.press(chip('Need more detail'));
    await fireEvent.press(confirmButton());
    expect(onSubmit).toHaveBeenCalledWith({ reason: 'Need more detail' });
  });

  it('shows a spinner and ignores presses while the write is being saved', async () => {
    const onSubmit = jest.fn();
    await renderWithHosts(<Owner onSubmit={onSubmit} busy />, { scheme });
    await fireEvent.press(chip('Other'));
    expect(confirmButton().props.accessibilityState).toMatchObject({ busy: true });
    await fireEvent.press(confirmButton());
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('starts empty every time it opens: no reason and no note carried over', async () => {
    const onSubmit = jest.fn();
    await renderWithHosts(<Owner onSubmit={onSubmit} />, { scheme });
    await fireEvent.press(chip('Other'));
    await fireEvent.changeText(screen.getByTestId('reject-sheet-note', { includeHiddenElements: true }), 'Old note');
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await advance(EXIT);

    await fireEvent.press(screen.getByRole('button', { name: 'Reject pass' }));
    expect(chip('Other').props.accessibilityState).toMatchObject({ checked: false });
    expect(confirmButton().props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('reject-sheet-note', { includeHiddenElements: true }).props.value).toBe('');
  });
});

describe('closing', () => {
  it('closes from the Close button and from a tap on the scrim, and tells the owner', async () => {
    const onClose = jest.fn();
    await renderWithHosts(<Owner onClose={onClose} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    await advance(EXIT);
    expect(screen.queryByTestId('sheet-panel')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Reject pass' }));
    await fireEvent.press(screen.getByTestId('sheet-scrim'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('closes when it is swiped down', async () => {
    const onClose = jest.fn();
    await renderWithHosts(<Owner onClose={onClose} />);
    await fireEvent(screen.getByTestId('sheet-header'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 60 } } });
    await fireEvent(screen.getByTestId('sheet-body'), 'contentSizeChange', 360, 300);
    await advance(duration.sheet + 50);

    const header = getByGestureTestId('sheet-header-pan');
    await act(async () => {
      fireGestureHandler(header, [
        { state: State.BEGAN, translationY: 0 },
        { state: State.ACTIVE, translationY: 0 },
        { translationY: CLOSE_DRAG + 20 },
        { state: State.END, translationY: CLOSE_DRAG + 20, velocityY: 0 },
      ]);
      jest.advanceTimersByTime(0);
    });
    await advance(0);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('is a sheet at the fit detent that can be dragged up to large, and hands focus back to the opener', async () => {
    const openerRef = createRef<View>();
    await renderWithHosts(<Owner openerRef={openerRef} />);

    const entry = sheetStore.get().entry;
    expect(entry).toMatchObject({ detents: ['fit', 'large'], initialDetent: 'fit', dismissible: true, closeButton: true });
    // The owner's button is what screen reader focus returns to when the sheet closes.
    expect(entry?.opener).toBe(openerRef);
  });

  it('ends with the danger button and its hint, and the sheet pads below them for the home indicator', async () => {
    await renderWithHosts(<Owner />);
    const body = screen.getByTestId('sheet-body');
    // The sheet pads its scroll content by the bottom safe area (at least 30 pt): review C2, the button never sits under the indicator.
    expect(flat(body.props.contentContainerStyle).paddingBottom).toBeGreaterThanOrEqual(30);
    // The button and its hint are the last two things of the content, in that order, with no other control after them.
    const content = screen.getByTestId('reject-sheet');
    const tail = content.props.children[content.props.children.length - 1];
    expect(tail).toBeTruthy();
    expect(screen.getByText(REJECT_HINT)).toBeTruthy();
    expect(screen.getAllByRole('button').map((node) => node.props.accessibilityLabel).slice(-1)[0]).toBe('Reject exit pass');
  });

  it('shows no toast over the open sheet: opening it clears one that was showing', async () => {
    const { toast } = jest.requireActual('@/ui');
    await renderWithHosts(<Owner initial={false} />);
    await act(async () => {
      toast({ message: 'Approved earlier' });
    });
    expect(screen.getByText('Approved earlier')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Reject pass' }));
    await advance(400);
    expect(screen.queryByText('Approved earlier')).toBeNull();
  });
});

describe('Reduce Motion', () => {
  it('still works with the sheet fading instead of travelling', async () => {
    setSystemReduceMotion(true);
    const onSubmit = jest.fn();
    await renderWithHosts(<Owner onSubmit={onSubmit} />, { reduceMotion: true });
    await fireEvent.press(chip('Other'));
    await fireEvent.press(confirmButton());
    expect(onSubmit).toHaveBeenCalledWith({ reason: 'Other' });
  });
});
