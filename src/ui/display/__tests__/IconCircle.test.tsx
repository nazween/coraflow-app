import React from 'react';
import { screen } from '@testing-library/react-native';

import { contrastRatio, type Colors } from '@/ui/theme';
import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';

import { IconCircle, type IconCircleTone } from '../IconCircle';
import { iconCutout, iconElement, iconInk } from '../testing';

const TONES: { tone: IconCircleTone; fill: keyof Colors; ink: keyof Colors }[] = [
  { tone: 'sand', fill: 'sand', ink: 'coralInk' },
  { tone: 'sky', fill: 'skyTint', ink: 'skyInk' },
  { tone: 'fill', fill: 'fill', ink: 'lagoon' },
  { tone: 'teal', fill: 'tealTint', ink: 'tealInk' },
];

/** The circle, which is hidden from screen readers unless it has a label. */
const circle = () => screen.getByTestId('icon-circle', { includeHiddenElements: true });

describe.each(SCHEMES)('IconCircle in %s', (scheme, colors) => {
  it.each(TONES)('tone $tone is a 36 pt rounded square in $fill with $ink ink', async ({ tone, fill, ink }) => {
    await renderThemed(<IconCircle icon="exit" tone={tone} />, { scheme });
    expect(flat(circle().props.style)).toMatchObject({
      width: 36,
      height: 36,
      borderRadius: 11,
      backgroundColor: colors[fill],
      flexShrink: 0,
    });
    expect(iconInk('exit')).toBe(colors[ink].toUpperCase());
    expect(iconElement('exit').props).toMatchObject({ width: 20, height: 20 });
  });

  it('defaults to the grey fill tone', async () => {
    await renderThemed(<IconCircle icon="gear" />, { scheme });
    expect(flat(circle().props.style).backgroundColor).toBe(colors.fill);
    expect(iconInk('gear')).toBe(colors.lagoon.toUpperCase());
  });

  it('only the sand tone has the faint ring, in its own ink at 12 %', async () => {
    await renderThemed(<IconCircle icon="exit" tone="sand" />, { scheme });
    const sand = flat(circle().props.style);
    expect(sand.borderWidth).toBe(1);
    expect(String(sand.borderColor)).toMatch(/^rgba\(\d+,\d+,\d+,0\.12\)$/);
    await screen.unmount();
    await renderThemed(<IconCircle icon="exit" tone="teal" />, { scheme });
    expect(flat(circle().props.style).borderWidth).toBeUndefined();
  });

  it('has a large size: 52 pt and round, with a 26 pt icon', async () => {
    await renderThemed(<IconCircle icon="check-circle" tone="teal" size="lg" />, { scheme });
    expect(flat(circle().props.style)).toMatchObject({ width: 52, height: 52, borderRadius: 26 });
    expect(iconElement('check-circle').props).toMatchObject({ width: 26, height: 26 });
  });

  it('cuts the lines of a filled icon out in the colour it looks like behind the icon', async () => {
    await renderThemed(<IconCircle icon="feed-f" tone="fill" />, { scheme });
    // The fill tone is opaque, so the cutout is the fill itself.
    expect(iconCutout('feed-f')).toBe(colors.fill.toUpperCase());
  });

  it('is hidden from screen readers unless it is given a label', async () => {
    await renderThemed(<IconCircle icon="exit" />, { scheme });
    expect(screen.queryByTestId('icon-circle')).toBeNull();
    expect(circle().props.accessible).toBe(false);
    await screen.unmount();
    await renderThemed(<IconCircle icon="alert" tone="sand" accessibilityLabel="Warning" />, { scheme });
    expect(screen.getByRole('image', { name: 'Warning' })).toBeTruthy();
  });

  it.each(TONES)('keeps 4.5:1 between the $ink ink and the $fill fill (drawn over the card)', ({ fill, ink }) => {
    expect(contrastRatio(colors[ink], colors[fill], colors.card)).toBeGreaterThanOrEqual(4.5);
  });

  it('takes a style for placement', async () => {
    await renderThemed(<IconCircle icon="exit" style={{ marginTop: 7 }} />, { scheme });
    expect(flat(circle().props.style)).toMatchObject({ marginTop: 7, width: 36 });
  });
});
