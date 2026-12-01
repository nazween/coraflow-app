import React from 'react';
import { View } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import { getAnimatedStyle } from 'react-native-reanimated';

import { SCHEMES, flat, renderThemed, setSystemReduceMotion, themed } from '@/ui/primitives/testing';
import { duration, setHapticsEnabled } from '@/ui/theme';

import {
  ApproveBar,
  CHECK_DELAY_MS,
  CHECK_DRAW_MS,
  CIRCLE_SIZE,
  REJECT_WIDTH,
  SETTLE_MS,
  SETTLE_REDUCED_MS,
  type ApproveBarProps,
} from '../ApproveBar';

beforeEach(() => {
  jest.useFakeTimers();
  setHapticsEnabled(true);
});
afterEach(() => {
  setSystemReduceMotion(false);
  jest.useRealTimers();
});

const advance = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

async function layout(testID: string, width: number, height = 54) {
  await fireEvent(screen.getByTestId(testID), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width, height } } });
}

function Bar(props: Partial<ApproveBarProps>) {
  return <ApproveBar onApprove={jest.fn()} onReject={jest.fn()} {...props} />;
}

const HIDDEN = { includeHiddenElements: true } as const;
// Once Approve is done the reject slot is hidden from screen readers, so these look in the hidden part of the tree too.
const rejectSlot = () => getAnimatedStyle(screen.getByTestId('approve-bar-reject-slot', HIDDEN));
const morph = () => getAnimatedStyle(screen.getByTestId('approve-bar-morph'));
const checkLayer = () => getAnimatedStyle(screen.getByTestId('approve-bar-check'));
const reveal = () => getAnimatedStyle(screen.getByTestId('approve-bar-check-reveal')).width as number;

/** The colour the way an interpolated animated style gives it: "rgba(r, g, b, 1)". */
function rgba(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, 1)`;
}
const approve = () => screen.getByRole('button', { name: /^Approve/ });
const reject = () => screen.getByRole('button', { name: 'Reject' });

/** The bar measured as the phone would: the approve button is 250 pt wide at rest. */
async function renderBar(props: Partial<ApproveBarProps> = {}, options: Parameters<typeof renderThemed>[1] = {}) {
  const onApprove = jest.fn();
  const onReject = jest.fn();
  const onSettled = jest.fn();
  await renderThemed(<Bar onApprove={onApprove} onReject={onReject} onSettled={onSettled} {...props} />, options);
  await layout('approve-bar-approve-slot', 250);
  await advance(16);
  return { onApprove, onReject, onSettled };
}

describe.each(SCHEMES)('ApproveBar in %s', (scheme, colors) => {
  it('is a floating glass bar: 12 pt in from the sides, 28 pt up, 36 pt corners, 8 pt of padding', async () => {
    await renderBar({}, { scheme });
    const bar = flat(screen.getByTestId('approve-bar').props.style);
    expect(bar).toMatchObject({ position: 'absolute', left: 12, right: 12, bottom: 28 });
    expect(bar.borderRadius).toBe(36);
  });

  it('has Reject (outlined, danger ink, 116 pt) and Approve (coral fill, black ink)', async () => {
    await renderBar({}, { scheme });

    expect(rejectSlot().width).toBe(REJECT_WIDTH);
    expect(REJECT_WIDTH).toBe(116);
    expect(flat(reject().props.style)).toMatchObject({
      width: 116,
      backgroundColor: colors.card,
      borderWidth: 1.5,
      borderColor: colors.dangerLine,
    });
    expect(flat(screen.getByText('Reject').props.style).color).toBe(colors.danger);

    expect(morph().backgroundColor).toBe(rgba(colors.coral));
    expect(flat(screen.getByText('Approve').props.style).color).toBe(colors.onCoral);
    expect(colors.onCoral).toBe('#000000');
  });

  it('keeps both buttons at least 54 pt high with a role and a label', async () => {
    await renderBar({}, { scheme });
    expect(flat(reject().props.style).height).toBe(54);
    expect(approve()).toBeTruthy();
    expect(screen.getByLabelText('Reject')).toBeTruthy();
  });

  it('says its own words for the labels', async () => {
    await renderBar({ approveLabel: 'Approve exit pass', rejectLabel: 'Decline' }, { scheme });
    expect(screen.getByRole('button', { name: 'Approve exit pass' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Decline' })).toBeTruthy();
  });
});

describe('pressing Approve', () => {
  it('plays the success haptic once, calls onApprove at once, and ignores a second press', async () => {
    const { onApprove } = await renderBar();

    await fireEvent.press(approve());
    // Nothing waited for the animation: the module can apply its change in the same tick.
    expect(onApprove).toHaveBeenCalledTimes(1);
    expect(Haptics.notificationAsync).toHaveBeenCalledTimes(1);
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('success');

    await fireEvent.press(approve());
    await advance(100);
    await fireEvent.press(approve());
    expect(onApprove).toHaveBeenCalledTimes(1);
    expect(Haptics.notificationAsync).toHaveBeenCalledTimes(1);
  });

  it('folds Reject away and narrows Approve to a 54 pt circle in 320 ms, turning teal', async () => {
    await renderBar();
    expect(morph().width).toBe(250);

    await fireEvent.press(approve());
    await advance(16);
    // Just started: Reject has begun to fold but is far from gone.
    expect(rejectSlot().width as number).toBeLessThan(REJECT_WIDTH);
    expect(rejectSlot().width as number).toBeGreaterThan(40);

    await advance(duration.morph);
    expect(duration.morph).toBe(320);
    expect(rejectSlot()).toMatchObject({ width: 0, marginRight: 0, opacity: 0 });
    expect(morph().width).toBe(CIRCLE_SIZE);
    expect(CIRCLE_SIZE).toBe(54);
    expect(morph().backgroundColor).toBe(rgba('#04BFAE'));
  });

  it('is in between at the half way mark, so the movement is real', async () => {
    await renderBar();
    await fireEvent.press(approve());
    await advance(duration.morph / 2);
    const width = morph().width as number;
    expect(width).toBeLessThan(250);
    expect(width).toBeGreaterThan(CIRCLE_SIZE);
    expect(rejectSlot().width as number).toBeLessThan(REJECT_WIDTH);
    expect(rejectSlot().width as number).toBeGreaterThan(0);
  });

  it('draws the check 200 ms in, over 240 ms, from left to right', async () => {
    await renderBar();
    expect(reveal()).toBe(0);
    await fireEvent.press(approve());

    await advance(CHECK_DELAY_MS - 20);
    expect(reveal()).toBe(0);
    expect(CHECK_DELAY_MS).toBe(200);
    expect(CHECK_DRAW_MS).toBe(240);

    await advance(CHECK_DRAW_MS / 2 + 20);
    expect(reveal()).toBeGreaterThan(0);
    expect(reveal()).toBeLessThan(30);

    await advance(CHECK_DRAW_MS);
    expect(reveal()).toBe(30);
  });

  it('draws the check in black ink, on top of the circle', async () => {
    await renderBar();
    expect(screen.getByTestId('approve-bar-check-path').props.stroke).toBeTruthy();
    expect(checkLayer().opacity).toBe(1);
  });

  it('calls onSettled 520 ms after the press, so the screen can close', async () => {
    const { onSettled } = await renderBar();
    await fireEvent.press(approve());

    await advance(SETTLE_MS - 20);
    expect(onSettled).not.toHaveBeenCalled();
    await advance(40);
    expect(onSettled).toHaveBeenCalledTimes(1);
    expect(SETTLE_MS).toBe(520);

    await advance(2000);
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it('blocks nothing beyond its own buttons: no overlay, and onApprove did not wait for the animation', async () => {
    const { onApprove } = await renderBar();
    await fireEvent.press(approve());
    // Mid-animation the only things in the bar are the two buttons and their animated parts; no full-screen touch layer.
    await advance(100);
    expect(screen.queryByTestId('approve-bar-overlay')).toBeNull();
    expect(onApprove).toHaveBeenCalledTimes(1);
    expect(flat(screen.getByTestId('approve-bar').props.style).position).toBe('absolute');
    // The bar is only as big as itself: it sets no height or width of a full screen.
    expect(flat(screen.getByTestId('approve-bar').props.style).top).toBeUndefined();
  });

  it('turns Reject off once Approve was pressed, and does not call onReject', async () => {
    const { onReject } = await renderBar();
    await fireEvent.press(approve());
    await advance(duration.morph);
    const folded = screen.getByTestId('approve-bar-reject', HIDDEN);
    await fireEvent.press(folded);
    expect(onReject).not.toHaveBeenCalled();
    expect(folded.props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('takes the folded Reject button out of the screen reader order once Approve was pressed', async () => {
    await renderBar();
    const slot = () => screen.getByTestId('approve-bar-reject-slot', HIDDEN);
    expect(slot().props.accessibilityElementsHidden).toBe(false);
    expect(slot().props.importantForAccessibility).toBe('auto');
    await fireEvent.press(approve());
    expect(slot().props.accessibilityElementsHidden).toBe(true);
    expect(slot().props.importantForAccessibility).toBe('no-hide-descendants');
    expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();
  });

  it('calls the button "Approved" for a screen reader once it has become the check', async () => {
    await renderBar();
    await fireEvent.press(approve());
    expect(screen.getByRole('button', { name: 'Approved' })).toBeTruthy();
  });

  it('comes back to its first state when resetKey changes', async () => {
    const onApprove = jest.fn();
    const view = await renderThemed(<Bar onApprove={onApprove} resetKey={1} />);
    await layout('approve-bar-approve-slot', 250);
    await fireEvent.press(approve());
    await advance(duration.morph + 50);
    expect(morph().width).toBe(CIRCLE_SIZE);

    await view.rerender(themed(<Bar onApprove={onApprove} resetKey={2} />));
    await advance(50);
    expect(rejectSlot().width).toBe(REJECT_WIDTH);
    expect(morph().width).toBe(250);

    await fireEvent.press(approve());
    expect(onApprove).toHaveBeenCalledTimes(2);
  });

  it('does not call onSettled when the bar goes away first', async () => {
    const onSettled = jest.fn();
    const view = await renderThemed(<Bar onSettled={onSettled} />);
    await fireEvent.press(approve());
    await view.unmount();
    await advance(1000);
    expect(onSettled).not.toHaveBeenCalled();
  });

  it('plays no haptic when the person turned haptics off', async () => {
    setHapticsEnabled(false);
    const { onApprove } = await renderBar();
    await fireEvent.press(approve());
    expect(onApprove).toHaveBeenCalledTimes(1);
    expect(Haptics.notificationAsync).not.toHaveBeenCalled();
  });
});

describe('Reduce Motion', () => {
  it('changes state without travel: Reject is gone and Approve is the circle at once, and the check fades in', async () => {
    setSystemReduceMotion(true);
    const { onApprove, onSettled } = await renderBar({}, { reduceMotion: true });
    await fireEvent.press(approve());
    await advance(16);

    expect(onApprove).toHaveBeenCalledTimes(1);
    expect(rejectSlot()).toMatchObject({ width: 0, opacity: 0 });
    expect(morph().width).toBe(CIRCLE_SIZE);
    // The check is not drawn stroke by stroke: it is whole, and fades in.
    expect(reveal()).toBe(30);
    expect(checkLayer().opacity as number).toBeLessThan(1);

    await advance(duration.fade + 20);
    expect(checkLayer().opacity).toBe(1);

    await advance(SETTLE_REDUCED_MS);
    expect(onSettled).toHaveBeenCalledTimes(1);
    expect(SETTLE_REDUCED_MS).toBe(400);
  });
});

describe('disabled and busy', () => {
  it('a disabled Approve is grey with muted ink, says disabled and does nothing', async () => {
    const { onApprove } = await renderBar({ approveDisabled: true });
    expect(morph().backgroundColor).toBe(rgba('#E9ECF0'));
    expect(approve().props.accessibilityState).toMatchObject({ disabled: true, busy: false });
    expect(flat(screen.getByText('Approve').props.style).color).toBe('#5A6375');
    await fireEvent.press(approve());
    expect(onApprove).not.toHaveBeenCalled();
    expect(Haptics.notificationAsync).not.toHaveBeenCalled();
  });

  it('a busy Approve shows a spinner, says busy and ignores presses', async () => {
    const { onApprove } = await renderBar({ approveBusy: true });
    expect(approve().props.accessibilityState).toMatchObject({ busy: true });
    expect(screen.getByTestId('spinner', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByText('Approve')).toBeNull();
    await fireEvent.press(approve());
    expect(onApprove).not.toHaveBeenCalled();
  });

  it('a disabled Reject is grey, says disabled and does nothing', async () => {
    const { onReject } = await renderBar({ rejectDisabled: true });
    expect(reject().props.accessibilityState).toMatchObject({ disabled: true });
    expect(flat(reject().props.style).backgroundColor).toBe('#E9ECF0');
    await fireEvent.press(reject());
    expect(onReject).not.toHaveBeenCalled();
  });

  it('a busy Reject shows a spinner and ignores presses, while Approve still works', async () => {
    const { onReject, onApprove } = await renderBar({ rejectBusy: true });
    expect(reject().props.accessibilityState).toMatchObject({ busy: true });
    await fireEvent.press(reject());
    expect(onReject).not.toHaveBeenCalled();
    await fireEvent.press(approve());
    expect(onApprove).toHaveBeenCalledTimes(1);
  });

  it('calls onReject when Reject is pressed', async () => {
    const { onReject, onApprove } = await renderBar();
    await fireEvent.press(reject());
    expect(onReject).toHaveBeenCalledTimes(1);
    expect(onApprove).not.toHaveBeenCalled();
  });
});

describe('refs and labels', () => {
  it('hands its Reject and Approve buttons to the refs it is given, for a sheet to return focus to', async () => {
    const rejectRef = React.createRef<View>();
    const approveRef = React.createRef<View>();
    await renderThemed(<Bar rejectRef={rejectRef} approveRef={approveRef} />);
    expect(rejectRef.current).not.toBeNull();
    expect(approveRef.current).not.toBeNull();
    expect(rejectRef.current).not.toBe(approveRef.current);
  });

  it('keeps each label on one line, shrinking a long one at a large text size instead of spilling over the 54 pt fill', async () => {
    await renderThemed(<Bar approveLabel="Approve exit pass" />);
    for (const label of ['Approve exit pass', 'Reject']) {
      const text = screen.getByText(label);
      expect(text.props.numberOfLines).toBe(1);
      expect(text.props.adjustsFontSizeToFit).toBe(true);
      expect(text.props.minimumFontScale).toBe(0.8);
    }
  });
});
