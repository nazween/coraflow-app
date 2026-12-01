import React, { useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';

import { contrastRatio, duration } from '@/ui/theme';
import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';

import { Stepper, type StepperProps } from '../Stepper';

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const settle = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

function Controlled({ initial = 0, ...rest }: { initial?: number } & Partial<StepperProps>) {
  const [value, setValue] = useState(initial);
  return <Stepper label="Still water" value={value} onChange={setValue} max={9} {...rest} />;
}

const popScale = () => screen.getByTestId('stepper-value').parent!;

describe.each(SCHEMES)('Stepper in %s', (scheme, colors) => {
  it('has a minus button, the number and a plus button, each button 44 x 44 pt', async () => {
    await renderThemed(<Controlled initial={2} testID="stepper" />, { scheme });
    expect(screen.getByText('2')).toBeTruthy();
    const minus = screen.getByRole('button', { name: 'One less Still water' });
    const plus = screen.getByRole('button', { name: 'One more Still water' });
    expect(flat(minus.props.style)).toMatchObject({ width: 44, height: 44, borderRadius: 22 });
    expect(flat(plus.props.style)).toMatchObject({ width: 44, height: 44 });
    expect(flat(screen.getByTestId('stepper').props.style)).toMatchObject({ backgroundColor: colors.fill, borderRadius: 22, gap: 4 });
  });

  it('reads "One less" and "One more" without a label', async () => {
    await renderThemed(<Stepper value={1} onChange={() => {}} />, { scheme });
    expect(screen.getByRole('button', { name: 'One less' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'One more' })).toBeTruthy();
  });

  it('shows the number as 17 pt tabular digits', async () => {
    await renderThemed(<Controlled initial={3} />, { scheme });
    expect(flat(screen.getByText('3').props.style)).toMatchObject({ fontSize: 17, minWidth: 22, fontVariant: ['tabular-nums'], color: colors.text });
  });

  it('adds and takes one on each tap, and tells the new number to a screen reader', async () => {
    const announce = AccessibilityInfo.announceForAccessibility as jest.Mock;
    await renderThemed(<Controlled />, { scheme });
    await fireEvent.press(screen.getByRole('button', { name: 'One more Still water' }));
    await fireEvent.press(screen.getByRole('button', { name: 'One more Still water' }));
    expect(screen.getByText('2')).toBeTruthy();
    expect(announce).toHaveBeenLastCalledWith('Still water, 2');
    await fireEvent.press(screen.getByRole('button', { name: 'One less Still water' }));
    expect(screen.getByText('1')).toBeTruthy();
    expect(announce).toHaveBeenLastCalledWith('Still water, 1');
  });

  it('passes the new value to onChange, in steps of `step`', async () => {
    const onChange = jest.fn();
    await renderThemed(<Stepper value={10} step={5} min={0} max={30} onChange={onChange} label="Towels" />, { scheme });
    await fireEvent.press(screen.getByRole('button', { name: 'One more Towels' }));
    expect(onChange).toHaveBeenLastCalledWith(15);
    await fireEvent.press(screen.getByRole('button', { name: 'One less Towels' }));
    expect(onChange).toHaveBeenLastCalledWith(5);
  });

  it('disables minus at the least number and plus at the most, in the muted icon colour', async () => {
    await renderThemed(<Controlled initial={0} />, { scheme });
    const minus = screen.getByRole('button', { name: 'One less Still water' });
    expect(minus.props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByRole('button', { name: 'One more Still water' }).props.accessibilityState).toMatchObject({ disabled: false });
    expect(screen.getAllByTestId('icon-minus', { includeHiddenElements: true })).toHaveLength(1);
    await fireEvent.press(minus);
    expect(screen.getByText('0')).toBeTruthy();

    await screen.rerender(<Stepper value={9} max={9} onChange={() => {}} label="Still water" />);
    expect(screen.getByRole('button', { name: 'One more Still water' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByRole('button', { name: 'One less Still water' }).props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('never goes past its limits', async () => {
    const onChange = jest.fn();
    await renderThemed(<Stepper value={9} max={9} onChange={onChange} label="Water" />, { scheme });
    await fireEvent.press(screen.getByRole('button', { name: 'One more Water' }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('pops the number to 1.28 and back in 340 ms when it changes', async () => {
    await renderThemed(<Controlled />, { scheme });
    expect(popScale()).toHaveAnimatedStyle({ transform: [{ scale: 1 }] });
    await fireEvent.press(screen.getByRole('button', { name: 'One more Still water' }));
    await settle(duration.standard * 0.4);
    expect(popScale()).toHaveAnimatedStyle({ transform: [{ scale: 1.28 }] });
    await settle(duration.standard);
    expect(popScale()).toHaveAnimatedStyle({ transform: [{ scale: 1 }] });
  });

  it('does not pop under Reduce Motion', async () => {
    await renderThemed(<Controlled />, { scheme, reduceMotion: true });
    await fireEvent.press(screen.getByRole('button', { name: 'One more Still water' }));
    await settle(duration.standard * 0.4);
    expect(popScale()).toHaveAnimatedStyle({ transform: [{ scale: 1 }] });
  });

  it('whole control disabled: both buttons off, muted number that holds 4.5:1, taps ignored', async () => {
    const onChange = jest.fn();
    await renderThemed(<Stepper value={3} disabled onChange={onChange} label="Water" />, { scheme });
    for (const button of screen.getAllByRole('button')) expect(button.props.accessibilityState).toMatchObject({ disabled: true });
    expect(flat(screen.getByText('3').props.style).color).toBe(colors.muted);
    expect(contrastRatio(colors.muted, colors.fill)).toBeGreaterThanOrEqual(4.5);
    await fireEvent.press(screen.getByRole('button', { name: 'One more Water' }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('keeps 4.5:1 for the number and the enabled icons on the pill', () => {
    expect(contrastRatio(colors.text, colors.fill)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.lagoon, colors.fill)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.lagoon, colors.keyPressed)).toBeGreaterThanOrEqual(4.5);
  });
});
