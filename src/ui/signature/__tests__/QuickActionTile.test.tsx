import React from 'react';
import { fireEvent, screen, within } from '@testing-library/react-native';

import { iconElement, iconInk } from '@/ui/display/testing';
import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';
import { accentColorsFor } from '@/ui/theme/color';

import { QUICK_ACTION_MIN_HEIGHT, QuickActionTile } from '../QuickActionTile';

const hidden = { includeHiddenElements: true } as const;

describe.each(SCHEMES)('QuickActionTile in %s', (scheme, colors) => {
  const accents = accentColorsFor(scheme);

  it('is a card of at least 94 pt with an accent-tinted icon square above a 13 pt lagoon name', async () => {
    await renderThemed(<QuickActionTile icon="wifi" label="WiFi code" />, { scheme });
    const tile = screen.getByRole('button', { name: 'WiFi code' });
    expect(QUICK_ACTION_MIN_HEIGHT).toBe(94);
    expect(flat(tile.props.style)).toMatchObject({
      minHeight: 94,
      borderRadius: 18,
      backgroundColor: colors.card,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    });
    const square = screen.getByTestId('quick-action-tile-icon');
    expect(flat(square.props.style)).toMatchObject({ width: 42, height: 42, borderRadius: 13 });
    expect(iconElement('wifi').props).toMatchObject({ width: 24, height: 24 });
    // wifi is listed under teal, so the action wears the colour of the WiFi app.
    const gradient = square.children[0] as unknown as { props: { colors: string[] } };
    expect(gradient.props.colors).toEqual([accents.teal.from, accents.teal.to]);
    expect(iconInk('wifi')).toBe(accents.teal.ink.toUpperCase());
    expect(flat(screen.getByText('WiFi code').props.style)).toMatchObject({ fontSize: 13, color: colors.lagoon, textAlign: 'center' });
  });

  it('wears the accent it is given', async () => {
    await renderThemed(<QuickActionTile icon="wifi" accent="coral" label="WiFi code" />, { scheme });
    const gradient = screen.getByTestId('quick-action-tile-icon').children[0] as unknown as { props: { colors: string[] } };
    expect(gradient.props.colors).toEqual([accents.coral.from, accents.coral.to]);
    expect(iconInk('wifi')).toBe(accents.coral.ink.toUpperCase());
  });

  it('wears the lagoon accent for an icon that is not listed', async () => {
    await renderThemed(<QuickActionTile icon="wave" label="Hello" />, { scheme });
    const gradient = screen.getByTestId('quick-action-tile-icon').children[0] as unknown as { props: { colors: string[] } };
    expect(gradient.props.colors).toEqual([accents.lagoon.from, accents.lagoon.to]);
  });

  it('turns to the pressed card colour while held', async () => {
    await renderThemed(<QuickActionTile icon="wifi" label="WiFi code" onPress={() => undefined} />, { scheme });
    const tile = () => screen.getByRole('button', { name: 'WiFi code' });
    expect(flat(tile().props.style).backgroundColor).toBe(colors.card);
    await fireEvent(tile(), 'pressIn');
    expect(flat(tile().props.style).backgroundColor).toBe(colors.pressedCard);
    await fireEvent(tile(), 'pressOut');
    expect(flat(tile().props.style).backgroundColor).toBe(colors.card);
  });

  it('glows on its icon square while held', async () => {
    await renderThemed(<QuickActionTile icon="wifi" label="WiFi code" onPress={() => undefined} />, { scheme });
    const tile = () => screen.getByRole('button', { name: 'WiFi code' });
    expect(screen.queryByTestId('quick-action-tile-icon-glow', hidden)).toBeNull();
    await fireEvent(tile(), 'pressIn');
    expect(screen.getByTestId('quick-action-tile-icon-glow', hidden)).toBeTruthy();
    await fireEvent(tile(), 'pressOut');
    expect(screen.queryByTestId('quick-action-tile-icon-glow', hidden)).toBeNull();
  });
});

describe('QuickActionTile', () => {
  it('presses', async () => {
    const onPress = jest.fn();
    await renderThemed(<QuickActionTile icon="exit" label="Exit pass" onPress={onPress} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Exit pass' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('shows a count on its corner, hidden from the screen reader because the label says it', async () => {
    await renderThemed(<QuickActionTile icon="bed" label="My room" badge={3} />);
    expect(screen.getByRole('button', { name: 'My room, 3' })).toBeTruthy();
    const badge = within(screen.getByTestId('quick-action-tile')).getByTestId('badge', hidden);
    expect(within(badge).getByText('3', hidden)).toBeTruthy();
    expect(badge.parent!.props).toMatchObject({ accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' });
  });

  it('shows no badge for zero or none', async () => {
    await renderThemed(<QuickActionTile icon="bed" label="My room" badge={0} />);
    expect(screen.queryByTestId('badge', hidden)).toBeNull();
    expect(screen.getByRole('button', { name: 'My room' })).toBeTruthy();
  });

  it('can be named another way', async () => {
    await renderThemed(<QuickActionTile icon="bed" label="My room" badge={3} accessibilityLabel="My room, 3 new" accessibilityHint="Opens your room" />);
    expect(screen.getByRole('button', { name: 'My room, 3 new' }).props.accessibilityHint).toBe('Opens your room');
  });

  it('is dimmed and does not press when disabled', async () => {
    const onPress = jest.fn();
    await renderThemed(<QuickActionTile icon="exit" label="Exit pass" disabled onPress={onPress} />);
    const tile = screen.getByRole('button', { name: 'Exit pass' });
    expect(tile.props.accessibilityState).toMatchObject({ disabled: true });
    expect(flat(tile.props.style).opacity).toBe(0.5);
    await fireEvent.press(tile);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('passes accessibility actions on to its button', async () => {
    const onAccessibilityAction = jest.fn();
    await renderThemed(
      <QuickActionTile
        icon="exit"
        label="Exit pass"
        accessibilityActions={[{ name: 'moveLeft', label: 'Move left' }]}
        onAccessibilityAction={onAccessibilityAction}
      />,
    );
    const tile = screen.getByRole('button', { name: 'Exit pass' });
    expect(tile.props.accessibilityActions).toEqual([{ name: 'moveLeft', label: 'Move left' }]);
    await fireEvent(tile, 'accessibilityAction', { nativeEvent: { actionName: 'moveLeft' } });
    expect(onAccessibilityAction).toHaveBeenCalledTimes(1);
  });

  it('wraps a long name and grows with it instead of cutting it', async () => {
    await renderThemed(<QuickActionTile icon="exit" label="Security check and a very long name" />);
    const label = screen.getByText('Security check and a very long name');
    expect(label.props.numberOfLines).toBeUndefined();
    expect(flat(screen.getByRole('button', { name: 'Security check and a very long name' }).props.style).height).toBeUndefined();
  });
});
