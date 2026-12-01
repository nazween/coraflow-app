import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';

import { contrastRatio, duration } from '@/ui/theme';
import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';

import { PinPad } from '../PinPad';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const settle = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

const noop = () => {};

describe.each(SCHEMES)('PinPad in %s', (scheme, colors) => {
  it('has the digits 1 to 9, then the biometric key, 0 and delete, each a labelled button', async () => {
    await renderThemed(<PinPad onDigit={noop} onDelete={noop} onBiometric={noop} />, { scheme });
    for (const digit of '1234567890') expect(screen.getByRole('button', { name: digit })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete last digit' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Unlock with Face ID' })).toBeTruthy();
    expect(screen.getAllByRole('button')).toHaveLength(12);
  });

  it('lays the keys out in the mockup order', async () => {
    await renderThemed(<PinPad onDigit={noop} onDelete={noop} onBiometric={noop} />, { scheme });
    const ids = screen.getAllByTestId(/^pin-key-/).map((node) => node.props.testID);
    expect(ids).toEqual([
      'pin-key-1', 'pin-key-2', 'pin-key-3',
      'pin-key-4', 'pin-key-5', 'pin-key-6',
      'pin-key-7', 'pin-key-8', 'pin-key-9',
      'pin-key-biometric', 'pin-key-0', 'pin-key-delete',
    ]);
  });

  it('draws 78 pt circles, three across with 30 pt between them and 16 pt between the rows', async () => {
    await renderThemed(<PinPad onDigit={noop} onDelete={noop} testID="pad" />, { scheme });
    expect(flat(screen.getByTestId('pad').props.style)).toMatchObject({ width: 294, flexWrap: 'wrap', columnGap: 30, rowGap: 16 });
    expect(flat(screen.getByTestId('pin-key-5').props.style)).toMatchObject({ width: 78, height: 78, borderRadius: 39 });
  });

  it('shows the digits in Roboto SemiBold at 32 pt, lagoon, on a fill circle', async () => {
    await renderThemed(<PinPad onDigit={noop} onDelete={noop} />, { scheme });
    expect(flat(screen.getByText('5').props.style)).toMatchObject({ fontSize: 32, color: colors.lagoon });
    expect(flat(screen.getByTestId('pin-key-5').props.style).backgroundColor).toBe(colors.fill);
    // Larger text still fits a 78 pt circle: the digit is capped at the display 1.3.
    expect(screen.getByText('5').props.maxFontSizeMultiplier).toBe(1.3);
  });

  it('holds 4.5:1 for the digits at rest and while pressed', () => {
    expect(contrastRatio(colors.lagoon, colors.fill)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.lagoon, colors.keyPressed)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.muted, colors.fill)).toBeGreaterThanOrEqual(4.5);
  });

  it('calls onDigit with the digit, onDelete and onBiometric', async () => {
    const onDigit = jest.fn();
    const onDelete = jest.fn();
    const onBiometric = jest.fn();
    await renderThemed(<PinPad onDigit={onDigit} onDelete={onDelete} onBiometric={onBiometric} />, { scheme });
    await fireEvent.press(screen.getByRole('button', { name: '7' }));
    await fireEvent.press(screen.getByRole('button', { name: '0' }));
    expect(onDigit.mock.calls).toEqual([['7'], ['0']]);
    await fireEvent.press(screen.getByRole('button', { name: 'Delete last digit' }));
    expect(onDelete).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Unlock with Face ID' }));
    expect(onBiometric).toHaveBeenCalledTimes(1);
  });

  it('plays no haptic of its own: PinDots plays the one for each digit', async () => {
    await renderThemed(<PinPad onDigit={noop} onDelete={noop} onBiometric={noop} />, { scheme });
    await fireEvent.press(screen.getByRole('button', { name: '3' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Delete last digit' }));
    expect(Haptics.impactAsync).not.toHaveBeenCalled();
    expect(Haptics.selectionAsync).not.toHaveBeenCalled();
  });

  it('leaves the biometric key out, and its place empty, when there is no handler', async () => {
    await renderThemed(<PinPad onDigit={noop} onDelete={noop} />, { scheme });
    expect(screen.queryByRole('button', { name: 'Unlock with Face ID' })).toBeNull();
    expect(screen.getAllByRole('button')).toHaveLength(11);
  });

  it('takes its own biometric icon and label (a fingerprint key, for example)', async () => {
    await renderThemed(<PinPad onDigit={noop} onDelete={noop} onBiometric={noop} biometricIcon="lock" biometricLabel="Unlock with fingerprint" />, { scheme });
    expect(screen.getByRole('button', { name: 'Unlock with fingerprint' })).toBeTruthy();
    expect(screen.getByTestId('icon-lock', { includeHiddenElements: true })).toBeTruthy();
  });

  it('shrinks to 0.93 while a key is pressed, and shows the pressed fill', async () => {
    await renderThemed(<PinPad onDigit={noop} onDelete={noop} />, { scheme });
    const key = screen.getByTestId('pin-key-4');
    await fireEvent(key, 'pressIn');
    await settle(duration.press + 20);
    expect(key).toHaveAnimatedStyle({ transform: [{ scale: 0.93 }] });
    expect(flat(screen.getByTestId('pin-key-4').props.style).backgroundColor).toBe(colors.keyPressed);
    await fireEvent(key, 'pressOut');
    await settle(duration.press + 20);
    expect(key).toHaveAnimatedStyle({ transform: [{ scale: 1 }] });
    expect(flat(screen.getByTestId('pin-key-4').props.style).backgroundColor).toBe(colors.fill);
  });

  it('draws the icon keys without a fill until pressed', async () => {
    await renderThemed(<PinPad onDigit={noop} onDelete={noop} onBiometric={noop} />, { scheme });
    expect(flat(screen.getByTestId('pin-key-delete').props.style).backgroundColor).toBe('transparent');
    await fireEvent(screen.getByTestId('pin-key-delete'), 'pressIn');
    await settle(20);
    expect(flat(screen.getByTestId('pin-key-delete').props.style).backgroundColor).toBe(colors.fill);
  });

  it('ignores presses while busy, without being read out as dimmed', async () => {
    const onDigit = jest.fn();
    await renderThemed(<PinPad onDigit={onDigit} onDelete={noop} busy />, { scheme });
    const key = screen.getByRole('button', { name: '1' });
    expect(key.props.accessibilityState).toMatchObject({ disabled: false });
    await fireEvent.press(key);
    expect(onDigit).not.toHaveBeenCalled();
  });

  it('disabled: muted digits, announced as disabled, taps ignored', async () => {
    const onDigit = jest.fn();
    await renderThemed(<PinPad onDigit={onDigit} onDelete={noop} onBiometric={noop} disabled />, { scheme });
    for (const key of screen.getAllByRole('button')) expect(key.props.accessibilityState).toMatchObject({ disabled: true });
    expect(flat(screen.getByText('1').props.style).color).toBe(colors.muted);
    await fireEvent.press(screen.getByRole('button', { name: '1' }));
    expect(onDigit).not.toHaveBeenCalled();
  });
});
