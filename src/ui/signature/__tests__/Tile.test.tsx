import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { getAnimatedStyle } from 'react-native-reanimated';

import { iconElement, iconInk } from '@/ui/display/testing';
import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';
import { accentColorsFor } from '@/ui/theme/color';

import { TILE_PRESS_SCALE, Tile, matchRange } from '../Tile';

describe('matchRange', () => {
  it.each([
    ['Exit pass', 'exi', [0, 3]],
    ['Exit pass', 'pass', [5, 9]],
    ['Exit pass', 'XIT', [1, 4]],
    ['Exit pass', '  pa  ', [5, 7]],
    // The first word of the query, found where it first occurs.
    ['Gate pass', 'pass gate', [5, 9]],
    ['Activities', 'ti', [2, 4]],
  ] as const)('finds "%s" matching "%s" at %j', (label, query, expected) => {
    expect(matchRange(label, query)).toEqual(expected);
  });

  it.each([
    ['Exit pass', undefined],
    ['Exit pass', ''],
    ['Exit pass', '   '],
    ['Exit pass', 'zzz'],
  ])('finds nothing in "%s" for %j', (label, query) => {
    expect(matchRange(label, query)).toBeNull();
  });
});

describe.each(SCHEMES)('Tile in %s', (scheme, colors) => {
  const accents = accentColorsFor(scheme);

  it('is a button with a 56 pt rounded icon square over a centred 13 pt name', async () => {
    await renderThemed(<Tile icon="wifi" label="WiFi" />, { scheme });
    const tile = screen.getByRole('button', { name: 'WiFi' });
    expect(flat(tile.props.style)).toMatchObject({ minHeight: 98, alignItems: 'center' });
    const square = screen.getByTestId('tile-icon');
    expect(flat(square.props.style)).toMatchObject({ width: 56, height: 56, borderRadius: 17, overflow: 'hidden', borderWidth: 1 });
    expect(iconElement('wifi').props).toMatchObject({ width: 27, height: 27 });
    expect(iconInk('wifi')).toBe(accents.teal.ink.toUpperCase());
    const label = screen.getByText('WiFi');
    expect(flat(label.props.style)).toMatchObject({ fontSize: 13, color: colors.text, textAlign: 'center' });
  });

  it('draws the square as a soft tint of the brand accent of its icon, with the glyph in the stronger shade', async () => {
    await renderThemed(<Tile icon="wifi" label="WiFi" />, { scheme });
    const gradient = screen.getByTestId('tile-icon').children[0] as unknown as { props: { colors: string[]; start: object; end: object } };
    // wifi is listed under teal (access), so a tile that is given nothing else wears it.
    expect(gradient.props.colors).toEqual([accents.teal.from, accents.teal.to]);
    expect(gradient.props.start).toEqual({ x: 0, y: 0 });
    expect(gradient.props.end).toEqual({ x: 1, y: 1 });
  });

  it('wears the accent it is given, whatever the icon', async () => {
    await renderThemed(<Tile icon="wifi" accent="gold" label="WiFi" />, { scheme });
    const gradient = screen.getByTestId('tile-icon').children[0] as unknown as { props: { colors: string[] } };
    expect(gradient.props.colors).toEqual([accents.gold.from, accents.gold.to]);
    expect(iconInk('wifi')).toBe(accents.gold.ink.toUpperCase());
  });

  it('wears the lagoon accent when the icon is not listed and no accent is given', async () => {
    await renderThemed(<Tile icon="wave" label="Hello" />, { scheme });
    const gradient = screen.getByTestId('tile-icon').children[0] as unknown as { props: { colors: string[] } };
    expect(gradient.props.colors).toEqual([accents.lagoon.from, accents.lagoon.to]);
  });

  it('names the app in the page text colour', async () => {
    await renderThemed(<Tile icon="wifi" label="WiFi" />, { scheme });
    expect(flat(screen.getByText('WiFi').props.style).color).toBe(colors.text);
  });

  it('underlines the match in the sky ink', async () => {
    await renderThemed(<Tile icon="exit" label="Exit pass" query="pa" />, { scheme });
    const match = screen.getByTestId('tile-match');
    expect(match.props.children).toBe('pa');
    expect(flat(match.props.style)).toMatchObject({ textDecorationLine: 'underline', textDecorationColor: colors.skyInk });
    // The rest of the name is plain, in the same sentence.
    const parts = (screen.getByText(/Exit/, { exact: false }).props.children as React.ReactElement<{ children: unknown[] }>).props.children;
    expect(parts).toEqual(['Exit ', expect.anything(), 'ss']);
  });
});

describe('Tile', () => {
  it('has no underline without a query or without a match', async () => {
    await renderThemed(<Tile icon="exit" label="Exit pass" />);
    expect(screen.queryByTestId('tile-match')).toBeNull();
    await screen.unmount();
    await renderThemed(<Tile icon="exit" label="Exit pass" query="zzz" />);
    expect(screen.queryByTestId('tile-match')).toBeNull();
    expect(screen.getByText('Exit pass')).toBeTruthy();
  });

  it('is named by the label whatever is underlined', async () => {
    await renderThemed(<Tile icon="exit" label="Exit pass" query="xit" />);
    expect(screen.getByRole('button', { name: 'Exit pass' })).toBeTruthy();
  });

  it('can be named another way, with a hint', async () => {
    await renderThemed(<Tile icon="exit" label="Exit pass" accessibilityLabel="Exit pass, new" accessibilityHint="Opens the form" />);
    const tile = screen.getByRole('button', { name: 'Exit pass, new' });
    expect(tile.props.accessibilityHint).toBe('Opens the form');
  });

  it('presses and long-presses', async () => {
    const onPress = jest.fn();
    const onLongPress = jest.fn();
    await renderThemed(<Tile icon="exit" label="Exit pass" onPress={onPress} onLongPress={onLongPress} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Exit pass' }));
    expect(onPress).toHaveBeenCalledTimes(1);
    await fireEvent(screen.getByRole('button', { name: 'Exit pass' }), 'longPress');
    expect(onLongPress).toHaveBeenCalledTimes(1);
  });

  it('shrinks a little while held, without fading', async () => {
    jest.useFakeTimers();
    try {
      await renderThemed(<Tile icon="exit" label="Exit pass" onPress={() => undefined} />);
      const tile = screen.getByRole('button', { name: 'Exit pass' });
      await fireEvent(tile, 'pressIn');
      await act(async () => {
        jest.advanceTimersByTime(300);
      });
      const style = getAnimatedStyle(screen.getByRole('button', { name: 'Exit pass' })) as { opacity: number; transform: { scale?: number }[] };
      expect(TILE_PRESS_SCALE).toBe(0.94);
      expect(style.transform.find((entry) => 'scale' in entry)?.scale).toBeCloseTo(TILE_PRESS_SCALE, 2);
      expect(style.opacity).toBe(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('glows while held and stops when let go', async () => {
    await renderThemed(<Tile icon="exit" label="Exit pass" onPress={() => undefined} />);
    const tile = () => screen.getByRole('button', { name: 'Exit pass' });
    expect(screen.queryByTestId('tile-icon-glow', { includeHiddenElements: true })).toBeNull();
    await fireEvent(tile(), 'pressIn');
    expect(screen.getByTestId('tile-icon-glow', { includeHiddenElements: true })).toBeTruthy();
    await fireEvent(tile(), 'pressOut');
    expect(screen.queryByTestId('tile-icon-glow', { includeHiddenElements: true })).toBeNull();
  });

  it('under Reduce Motion nothing shrinks: it fades, and the glow stays', async () => {
    jest.useFakeTimers();
    try {
      await renderThemed(<Tile icon="exit" label="Exit pass" onPress={() => undefined} />, { reduceMotion: true });
      await fireEvent(screen.getByRole('button', { name: 'Exit pass' }), 'pressIn');
      await act(async () => {
        jest.advanceTimersByTime(300);
      });
      const style = getAnimatedStyle(screen.getByRole('button', { name: 'Exit pass' })) as { opacity: number; transform: { scale?: number }[] };
      expect(style.transform.find((entry) => 'scale' in entry)?.scale).toBe(1);
      expect(style.opacity).toBeCloseTo(0.7, 2);
      expect(screen.getByTestId('tile-icon-glow', { includeHiddenElements: true })).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('is dimmed and does not press when disabled', async () => {
    const onPress = jest.fn();
    await renderThemed(<Tile icon="exit" label="Exit pass" disabled onPress={onPress} />);
    const tile = screen.getByRole('button', { name: 'Exit pass' });
    expect(tile.props.accessibilityState).toMatchObject({ disabled: true });
    expect(flat(tile.props.style).opacity).toBe(0.5);
    await fireEvent.press(tile);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('takes a width from its grid', async () => {
    await renderThemed(<Tile icon="exit" label="Exit pass" style={{ width: '25%' }} />);
    expect(flat(screen.getByRole('button', { name: 'Exit pass' }).props.style).width).toBe('25%');
  });
});
