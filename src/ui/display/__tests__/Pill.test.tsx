import React from 'react';
import { screen } from '@testing-library/react-native';

import { contrastRatio, type Colors } from '@/ui/theme';
import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';

import { Pill, type PillTone } from '../Pill';
import { iconElement, iconInk, iconShapes } from '../testing';

const TONES: { tone: PillTone; fill: keyof Colors; ink: keyof Colors }[] = [
  { tone: 'teal', fill: 'tealTint', ink: 'tealInk' },
  { tone: 'sky', fill: 'skyTint', ink: 'skyInk' },
  { tone: 'grey', fill: 'fill', ink: 'muted' },
  { tone: 'coral', fill: 'coralTint', ink: 'coralInk' },
  { tone: 'danger', fill: 'dangerTint', ink: 'danger' },
  { tone: 'lagoon', fill: 'lagoonTint', ink: 'lagoon' },
];

describe.each(SCHEMES)('Pill in %s', (scheme, colors) => {
  it.each(TONES)('tone $tone is a $fill capsule with $ink icon and word', async ({ tone, fill, ink }) => {
    await renderThemed(<Pill tone={tone} icon="check" label="Connected" />, { scheme });
    expect(flat(screen.getByTestId('pill').props.style)).toMatchObject({
      backgroundColor: colors[fill],
      borderRadius: 13,
      minHeight: 26,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    });
    const word = screen.getByText('Connected');
    expect(flat(word.props.style)).toMatchObject({ color: colors[ink], fontSize: 13 });
    expect(iconInk('check')).toBe(colors[ink].toUpperCase());
    expect(iconElement('check').props).toMatchObject({ width: 15, height: 15 });
  });

  it('always has an icon and a word', async () => {
    await renderThemed(<Pill icon="clock" label="Pending" tone="sky" />, { scheme });
    expect(screen.getByText('Pending')).toBeTruthy();
    expect(iconElement('clock')).toBeTruthy();
  });

  it('is grey by default', async () => {
    await renderThemed(<Pill icon="circle-dash" label="Not set up" />, { scheme });
    expect(flat(screen.getByTestId('pill').props.style).backgroundColor).toBe(colors.fill);
  });

  it('draws the 2 pt icon stroke of the mockup', async () => {
    await renderThemed(<Pill icon="check" label="On" tone="teal" />, { scheme });
    expect(iconShapes('check')[0].props.strokeWidth).toBe(2);
  });

  it('is the same size in every tone: the danger ring takes its width off the padding', async () => {
    await renderThemed(<Pill icon="x-circle" label="Offline" tone="danger" />, { scheme });
    const danger = flat(screen.getByTestId('pill').props.style);
    expect(danger.borderWidth).toBe(1);
    expect(String(danger.borderColor)).toMatch(/^rgba\(\d+,\d+,\d+,0\.18\)$/);
    await screen.unmount();
    await renderThemed(<Pill icon="check" label="On" tone="teal" />, { scheme });
    const teal = flat(screen.getByTestId('pill').props.style);
    expect(teal).toMatchObject({ borderWidth: 1, borderColor: 'transparent' });
    for (const key of ['paddingTop', 'paddingBottom', 'paddingLeft', 'paddingRight'] as const) {
      expect(teal[key]).toBe(danger[key]);
    }
  });

  it('is read as one piece of text, with the word, or with a label of its own', async () => {
    await renderThemed(<Pill icon="check" label="On" tone="teal" />, { scheme });
    const pill = screen.getByTestId('pill');
    expect(pill.props.accessible).toBe(true);
    expect(pill.props.accessibilityRole).toBe('text');
    expect(screen.getByText('On')).toBeTruthy();
    await screen.unmount();
    await renderThemed(<Pill icon="check" label="On" tone="teal" accessibilityLabel="PIN is on" />, { scheme });
    expect(screen.getByLabelText('PIN is on')).toBeTruthy();
  });

  it('lets a long word wrap and grow with the text size, with the running-text cap', async () => {
    await renderThemed(<Pill icon="alert" label="Waiting for the front office to approve" tone="coral" />, { scheme });
    const word = screen.getByText('Waiting for the front office to approve');
    expect(word.props.numberOfLines).toBeUndefined();
    expect(word.props.allowFontScaling).toBe(true);
    expect(word.props.maxFontSizeMultiplier).toBe(1.6);
    expect(flat(screen.getByTestId('pill').props.style).height).toBeUndefined();
  });

  it.each(TONES)('keeps 4.5:1 between the $ink ink and the $fill tint (drawn over the card)', ({ fill, ink }) => {
    expect(contrastRatio(colors[ink], colors[fill], colors.card)).toBeGreaterThanOrEqual(4.5);
  });

  it('takes a style for placement', async () => {
    await renderThemed(<Pill icon="check" label="On" style={{ alignSelf: 'flex-start' }} />, { scheme });
    expect(flat(screen.getByTestId('pill').props.style).alignSelf).toBe('flex-start');
  });
});
