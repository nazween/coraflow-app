import React, { useState } from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';

import { contrastRatio, duration, setHapticsEnabled } from '@/ui/theme';
import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';

import { Switch } from '../Switch';

beforeEach(() => {
  jest.useFakeTimers();
  setHapticsEnabled(true);
});
afterEach(() => jest.useRealTimers());

const settle = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

function Controlled({ initial = false, ...rest }: { initial?: boolean; disabled?: boolean }) {
  const [value, setValue] = useState(initial);
  return <Switch accessibilityLabel="Haptics" value={value} onChange={setValue} testID="switch" {...rest} />;
}

describe.each(SCHEMES)('Switch in %s', (scheme, colors) => {
  const solidInk = scheme === 'light' ? '#FFFFFF' : colors.bg;

  it('is a switch with its label and checked state', async () => {
    await renderThemed(<Controlled />, { scheme });
    const off = screen.getByRole('switch', { name: 'Haptics' });
    expect(off.props.accessibilityState).toMatchObject({ checked: false, disabled: false });
    await screen.unmount();
    await renderThemed(<Controlled initial />, { scheme });
    expect(screen.getByRole('switch', { name: 'Haptics', checked: true })).toBeTruthy();
  });

  it('is 51 x 31 with a 27 pt knob and a 16 radius track', async () => {
    await renderThemed(<Controlled />, { scheme });
    expect(flat(screen.getByTestId('switch').props.style)).toMatchObject({ width: 51, height: 31 });
    expect(flat(screen.getByTestId('switch-knob').props.style)).toMatchObject({ width: 27, height: 27, borderRadius: 13.5, top: 2, left: 2 });
    expect(flat(screen.getByTestId('switch-on-layer').props.style)).toMatchObject({ width: 51, height: 31, borderRadius: 16 });
  });

  it('has an off track in switchOff and an on track in tealInk', async () => {
    await renderThemed(<Controlled />, { scheme });
    expect(flat(screen.getByTestId('switch-on-layer').props.style).backgroundColor).toBe(colors.tealInk);
    const track = screen.getByTestId('switch-on-layer').parent!;
    expect(flat(track.props.style).backgroundColor).toBe(colors.switchOff);
  });

  it('is off: the on layer is clear, the knob at the left, the off ring shown', async () => {
    await renderThemed(<Controlled />, { scheme });
    expect(screen.getByTestId('switch-on-layer')).toHaveAnimatedStyle({ opacity: 0 });
    expect(screen.getByTestId('switch-on-mark')).toHaveAnimatedStyle({ opacity: 0 });
    expect(screen.getByTestId('switch-off-mark')).toHaveAnimatedStyle({ opacity: 1 });
    expect(screen.getByTestId('switch-knob')).toHaveAnimatedStyle({ transform: [{ translateX: 0 }] });
  });

  it('is on: the track shows, the knob is 20 pt to the right, the on bar is shown', async () => {
    await renderThemed(<Controlled initial />, { scheme });
    expect(screen.getByTestId('switch-on-layer')).toHaveAnimatedStyle({ opacity: 1 });
    expect(screen.getByTestId('switch-on-mark')).toHaveAnimatedStyle({ opacity: 1 });
    expect(screen.getByTestId('switch-off-mark')).toHaveAnimatedStyle({ opacity: 0 });
    expect(screen.getByTestId('switch-knob')).toHaveAnimatedStyle({ transform: [{ translateX: 20 }] });
  });

  it('draws the state as a mark, not colour alone: a 1.75 x 11 bar and a 10 pt ring', async () => {
    await renderThemed(<Controlled />, { scheme });
    expect(flat(screen.getByTestId('switch-on-mark').props.style)).toMatchObject({
      width: 1.75,
      height: 11,
      left: 13,
      top: 10,
      backgroundColor: solidInk,
    });
    expect(flat(screen.getByTestId('switch-off-mark').props.style)).toMatchObject({
      width: 10,
      height: 10,
      right: 9,
      top: 10,
      borderWidth: 1.75,
      borderColor: colors.lineStrong,
    });
    // The on bar is ink on a solid tealInk fill: it holds 4.5:1.
    expect(contrastRatio(solidInk, colors.tealInk)).toBeGreaterThanOrEqual(4.5);
  });

  it('toggles on tap: onChange gets the opposite value and a selection haptic plays', async () => {
    const onChange = jest.fn();
    await renderThemed(<Switch accessibilityLabel="Haptics" value={false} onChange={onChange} />, { scheme });
    await fireEvent.press(screen.getByRole('switch', { name: 'Haptics' }));
    expect(onChange).toHaveBeenCalledWith(true);
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
    await screen.unmount();
    await renderThemed(<Switch accessibilityLabel="Haptics" value onChange={onChange} />, { scheme });
    await fireEvent.press(screen.getByRole('switch', { name: 'Haptics' }));
    expect(onChange).toHaveBeenLastCalledWith(false);
  });

  it('moves the knob over 320 ms on the soft spring, and fades the track in 200 ms', async () => {
    await renderThemed(<Controlled />, { scheme });
    await fireEvent.press(screen.getByRole('switch', { name: 'Haptics' }));
    await settle(duration.fade + 20);
    // The track has finished its fade; the knob is still on its way.
    expect(screen.getByTestId('switch-on-layer')).toHaveAnimatedStyle({ opacity: 1 });
    expect(screen.getByTestId('switch-knob')).not.toHaveAnimatedStyle({ transform: [{ translateX: 20 }] });
    expect(screen.getByTestId('switch-knob')).not.toHaveAnimatedStyle({ transform: [{ translateX: 0 }] });
    await settle(duration.morph);
    expect(screen.getByTestId('switch-knob')).toHaveAnimatedStyle({ transform: [{ translateX: 20 }] });
    expect(screen.getByRole('switch', { name: 'Haptics', checked: true })).toBeTruthy();
  });

  it('under Reduce Motion the knob jumps and the track still fades', async () => {
    await renderThemed(<Controlled />, { scheme, reduceMotion: true });
    await fireEvent.press(screen.getByRole('switch', { name: 'Haptics' }));
    await settle(20);
    expect(screen.getByTestId('switch-knob')).toHaveAnimatedStyle({ transform: [{ translateX: 20 }] });
    expect(screen.getByTestId('switch-on-layer')).not.toHaveAnimatedStyle({ opacity: 1 });
    await settle(duration.fade);
    expect(screen.getByTestId('switch-on-layer')).toHaveAnimatedStyle({ opacity: 1 });
  });

  it('disabled: dimmed, announced as disabled, ignores taps', async () => {
    const onChange = jest.fn();
    await renderThemed(<Switch accessibilityLabel="Haptics" value={false} onChange={onChange} disabled testID="switch" />, { scheme });
    const control = screen.getByRole('switch', { name: 'Haptics' });
    expect(control.props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('switch')).toHaveAnimatedStyle({ opacity: 0.5 });
    await fireEvent.press(control);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('takes a hint for a screen reader', async () => {
    await renderThemed(<Switch accessibilityLabel="Haptics" accessibilityHint="Vibrates on actions" value onChange={() => {}} />, { scheme });
    expect(screen.getByRole('switch').props.accessibilityHint).toBe('Vibrates on actions');
  });

  it('gives the 31 pt switch a 44 pt touch area', async () => {
    await renderThemed(<Controlled />, { scheme });
    await fireEvent(screen.getByTestId('switch'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 51, height: 31 } } });
    expect(screen.getByTestId('switch').props.hitSlop).toEqual({ top: 6.5, bottom: 6.5, left: 0, right: 0 });
  });
});
