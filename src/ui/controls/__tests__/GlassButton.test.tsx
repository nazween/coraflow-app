import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';

import { contrastRatio, setHapticsEnabled } from '@/ui/theme';
import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';

import { GlassButton } from '../GlassButton';

beforeEach(() => setHapticsEnabled(true));

describe.each(SCHEMES)('GlassButton in %s', (scheme, colors) => {
  describe('the round icon form', () => {
    it('is a 44 pt button with the label it is given', async () => {
      await renderThemed(<GlassButton icon="bell" accessibilityLabel="Notifications" testID="btn" />, { scheme });
      expect(screen.getByRole('button', { name: 'Notifications' })).toBeTruthy();
      expect(flat(screen.getByTestId('btn').props.style)).toMatchObject({ minWidth: 44, minHeight: 44 });
      expect(screen.getByTestId('icon-bell', { includeHiddenElements: true })).toBeTruthy();
    });

    it('sits on the soft glass with a round 22 radius', async () => {
      await renderThemed(<GlassButton icon="bell" accessibilityLabel="Notifications" />, { scheme });
      expect(flat(screen.getByTestId('glass').props.style)).toMatchObject({ borderRadius: 22, minWidth: 44, minHeight: 44 });
    });

    it('calls onPress, and plays the haptic it is given', async () => {
      const onPress = jest.fn();
      await renderThemed(<GlassButton icon="bell" accessibilityLabel="Notifications" onPress={onPress} haptic="light" />, { scheme });
      await fireEvent.press(screen.getByRole('button', { name: 'Notifications' }));
      expect(onPress).toHaveBeenCalledTimes(1);
      expect(Haptics.impactAsync).toHaveBeenCalledWith('light');
    });

    it('shows a badge for a count, and nothing for zero', async () => {
      await renderThemed(<GlassButton icon="bell" accessibilityLabel="Notifications, 3 unread" badge={3} />, { scheme });
      expect(screen.getByText('3')).toBeTruthy();
      await screen.unmount();
      await renderThemed(<GlassButton icon="bell" accessibilityLabel="Notifications" badge={0} />, { scheme });
      expect(screen.queryByTestId('badge')).toBeNull();
    });
  });

  describe('the text form', () => {
    it('shows its label in sky ink at 15 pt, which holds 4.5:1 on the glass', async () => {
      await renderThemed(<GlassButton label="Mark all read" />, { scheme });
      expect(screen.getByRole('button', { name: 'Mark all read' })).toBeTruthy();
      expect(flat(screen.getByText('Mark all read').props.style)).toMatchObject({ color: colors.skyInk, fontSize: 15 });
      // Floating glass sits over bg or card: worst case of the two.
      for (const base of [colors.bg, colors.card]) {
        expect(contrastRatio(colors.skyInk, colors.glassSoft, base)).toBeGreaterThanOrEqual(4.5);
      }
    });
  });

  it('disabled: muted ink that holds 4.5:1 on the glass, announced as disabled, and ignores presses', async () => {
    const onPress = jest.fn();
    await renderThemed(<GlassButton label="Limit" disabled onPress={onPress} />, { scheme });
    const button = screen.getByRole('button', { name: 'Limit' });
    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
    expect(flat(screen.getByText('Limit').props.style).color).toBe(colors.muted);
    for (const base of [colors.bg, colors.card]) {
      expect(contrastRatio(colors.muted, colors.glassSoft, base)).toBeGreaterThanOrEqual(4.5);
    }
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('disabled icon form is announced as disabled', async () => {
    await renderThemed(<GlassButton icon="bell" accessibilityLabel="Notifications" disabled />, { scheme });
    expect(screen.getByRole('button', { name: 'Notifications' }).props.accessibilityState).toMatchObject({ disabled: true });
  });
});
