import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';

import { pairRatio, parseColor, type Colors } from '@/ui/theme';
import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';

import { Banner, type BannerTone } from '../Banner';

const TONES: BannerTone[] = ['warn', 'danger', 'ok'];

/** The fill, icon ink and ring ink each tone must have, from the mockup's ".banner.b-warn" and the rest. */
const expected = (tone: BannerTone, c: Colors) =>
  ({
    warn: { fill: c.sand, ink: c.coralInk },
    danger: { fill: c.dangerTint, ink: c.danger },
    ok: { fill: c.tealTint, ink: c.tealInk },
  })[tone];

describe.each(SCHEMES)('Banner in %s', (scheme, colors) => {
  it.each(TONES)('tone %s has the mockup fill and a ring of its ink', async (tone) => {
    await renderThemed(<Banner tone={tone} title="Something" />, { scheme });
    const want = expected(tone, colors);
    const style = flat(screen.getByTestId('banner').props.style);
    expect(style.backgroundColor).toBe(want.fill);
    expect(style.borderWidth).toBe(1);
    // The ring is the ink colour at 20 or 22 percent.
    const ring = parseColor(style.borderColor as string);
    const ink = parseColor(want.ink);
    expect([ring.r, ring.g, ring.b]).toEqual([ink.r, ink.g, ink.b]);
    expect(ring.a).toBeGreaterThan(0.15);
    expect(ring.a).toBeLessThan(0.25);
    expect(style).toMatchObject({ minHeight: 64, borderRadius: 18 });
  });

  it.each([
    ['warn', 'sand', 'coralInk'],
    ['danger', 'dangerTint', 'danger'],
    ['ok', 'tealTint', 'tealInk'],
  ] as const)('tone %s keeps its words and icon readable (4.5:1)', (_tone, fill, ink) => {
    // Title (lagoon) and small line (muted) on the tint, and the icon ink on its card-coloured chip.
    expect(pairRatio(scheme, { fg: 'lagoon', bg: fill })).toBeGreaterThanOrEqual(4.5);
    expect(pairRatio(scheme, { fg: 'muted', bg: fill })).toBeGreaterThanOrEqual(4.5);
    expect(pairRatio(scheme, { fg: ink, bg: 'card' })).toBeGreaterThanOrEqual(4.5);
  });

  it('shows the title and the small line, and reads them as one alert when it has no action', async () => {
    await renderThemed(<Banner tone="danger" title="The last reset did not go through" message="Try again in a minute." />, { scheme });
    expect(screen.getByText('The last reset did not go through')).toBeTruthy();
    expect(screen.getByText('Try again in a minute.')).toBeTruthy();
    const banner = screen.getByTestId('banner');
    expect(banner.props.accessible).toBe(true);
    expect(banner.props.accessibilityRole).toBe('alert');
    expect(banner.props.accessibilityLabel).toBe('The last reset did not go through. Try again in a minute.');
    expect(banner.props.accessibilityLiveRegion).toBe('assertive');
  });

  it('is a polite live region for warn and ok', async () => {
    await renderThemed(<Banner tone="ok" title="Saved" />, { scheme });
    expect(screen.getByTestId('banner').props.accessibilityLiveRegion).toBe('polite');
  });

  it('keeps a trailing action reachable as its own button', async () => {
    const onPress = jest.fn();
    await renderThemed(<Banner title="Code expired" action={{ label: 'Get a new code', onPress }} />, { scheme });
    expect(screen.getByTestId('banner').props.accessible).toBe(false);
    await fireEvent.press(screen.getByRole('button', { name: 'Get a new code' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('is one button when onPress is given', async () => {
    const onPress = jest.fn();
    await renderThemed(<Banner title="Offline" message="Tap to try again" onPress={onPress} accessibilityHint="Tries to reconnect" />, { scheme });
    const button = screen.getByRole('button', { name: 'Offline. Tap to try again' });
    expect(button.props.accessibilityHint).toBe('Tries to reconnect');
    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('can show a spinner in the icon chip while something is sent', async () => {
    await renderThemed(<Banner title="Sending" busy />, { scheme });
    expect(screen.getByTestId('spinner', { includeHiddenElements: true })).toBeTruthy();
  });

  it('lets the title wrap instead of clipping it', async () => {
    await renderThemed(<Banner title="A long sentence that needs more than one line on a small phone at a large text size" />, { scheme });
    const title = screen.getByText(/A long sentence/);
    expect(title.props.numberOfLines).toBeUndefined();
    expect(flat(screen.getByTestId('banner').props.style).height).toBeUndefined();
  });
});
