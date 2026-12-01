import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';

import { contrastRatio, duration } from '@/ui/theme';
import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';

import { LinkButton } from '../LinkButton';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const settle = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

describe.each(SCHEMES)('LinkButton in %s', (scheme, colors) => {
  it('is a button in sky ink, at least 44 pt high, with a 14 radius', async () => {
    await renderThemed(<LinkButton label="Use password instead" testID="link" />, { scheme });
    expect(screen.getByRole('button', { name: 'Use password instead' })).toBeTruthy();
    expect(flat(screen.getByTestId('link').props.style)).toMatchObject({ minHeight: 44, paddingHorizontal: 12, borderRadius: 14 });
    expect(flat(screen.getByText('Use password instead').props.style)).toMatchObject({ color: colors.skyInk, fontSize: 17 });
  });

  it('holds 4.5:1 on every surface it can sit on, enabled and disabled', () => {
    for (const surface of [colors.bg, colors.card, colors.fill, colors.fill2]) {
      expect(contrastRatio(colors.skyInk, surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(colors.muted, surface)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('takes the smaller 15 pt size, and an icon after the words', async () => {
    await renderThemed(<LinkButton label="See it in Apps" size="sm" icon="chev-r" />, { scheme });
    expect(flat(screen.getByText('See it in Apps').props.style).fontSize).toBe(15);
    expect(screen.getByTestId('icon-chev-r', { includeHiddenElements: true })).toBeTruthy();
  });

  it('calls onPress', async () => {
    const onPress = jest.fn();
    await renderThemed(<LinkButton label="Not now" onPress={onPress} />, { scheme });
    await fireEvent.press(screen.getByRole('button', { name: 'Not now' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('does not scale while pressed: it fades to 0.55', async () => {
    await renderThemed(<LinkButton label="Not now" testID="link" />, { scheme });
    const link = screen.getByTestId('link');
    await fireEvent(link, 'pressIn');
    await settle(duration.press + 20);
    expect(link).toHaveAnimatedStyle({ transform: [{ scale: 1 }], opacity: 0.55 });
  });

  it('can be announced as a link', async () => {
    await renderThemed(<LinkButton label="Open the page" accessibilityRole="link" />, { scheme });
    expect(screen.getByRole('link', { name: 'Open the page' })).toBeTruthy();
  });

  it('disabled: muted ink, announced as disabled, ignores presses', async () => {
    const onPress = jest.fn();
    await renderThemed(<LinkButton label="Resend" disabled onPress={onPress} />, { scheme });
    const link = screen.getByRole('button', { name: 'Resend' });
    expect(link.props.accessibilityState).toMatchObject({ disabled: true });
    expect(flat(screen.getByText('Resend').props.style).color).toBe(colors.muted);
    await fireEvent.press(link);
    expect(onPress).not.toHaveBeenCalled();
  });
});
