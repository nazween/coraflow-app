import React from 'react';
import { Platform, StyleSheet, Text } from 'react-native';
import { screen } from '@testing-library/react-native';
import { isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';

import { buildTheme, contrastRatio, lightColors, systemFaces } from '@/ui/theme';

import { Glass, type GlassVariant } from '../Glass';
import { SCHEMES, flat, renderThemed } from '../testing';

const liquid = isLiquidGlassAvailable as jest.Mock;
const glassApi = isGlassEffectAPIAvailable as jest.Mock;

type Replaced = { restore: () => void };
let replaced: Replaced[] = [];

function platform(os: 'ios' | 'android') {
  replaced.push(jest.replaceProperty(Platform, 'OS', os));
}

afterEach(() => {
  liquid.mockReturnValue(false);
  glassApi.mockReturnValue(false);
  for (const item of replaced) item.restore();
  replaced = [];
});

const VARIANTS: { variant: GlassVariant; fill: 'glass' | 'glassSoft' | 'sheetBg'; shadow: 'glassBar' | 'gbtn' | 'sheet' }[] = [
  { variant: 'bar', fill: 'glass', shadow: 'glassBar' },
  { variant: 'soft', fill: 'glassSoft', shadow: 'gbtn' },
  { variant: 'sheet', fill: 'sheetBg', shadow: 'sheet' },
];

describe.each(SCHEMES)('Glass in %s', (scheme, colors) => {
  it('is a blurred surface under the glass fill on iOS without Liquid Glass, with a highlight and a hairline', async () => {
    await renderThemed(
      <Glass>
        <Text>Tabs</Text>
      </Glass>,
      { scheme },
    );
    expect(screen.getByText('Tabs')).toBeTruthy();
    const blur = screen.getByTestId('mock-blur');
    expect(blur.props.tint).toBe(scheme === 'dark' ? 'dark' : 'light');
    expect(blur.props.intensity).toBeGreaterThan(0);
    expect(screen.queryByTestId('mock-glass')).toBeNull();
    expect(flat(screen.getByTestId('glass-fill').props.style).backgroundColor).toBe(colors.glass);
    expect(flat(screen.getByTestId('glass-highlight').props.style)).toMatchObject({ borderTopWidth: 1, borderTopColor: colors.glassLine, borderRadius: 36 });
    expect(flat(screen.getByTestId('glass-hairline').props.style)).toMatchObject({
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.sep,
      borderRadius: 36,
    });
  });

  it.each(VARIANTS)('variant $variant uses the $fill fill and the $shadow shadow', async ({ variant, fill, shadow }) => {
    await renderThemed(<Glass variant={variant} />, { scheme });
    expect(flat(screen.getByTestId('glass-fill').props.style).backgroundColor).toBe(colors[fill]);
    const theme = buildTheme({ scheme, faces: systemFaces('ios'), reduceMotion: false, reduceTransparency: false, os: 'ios' });
    expect(flat(screen.getByTestId('glass').props.style)).toMatchObject(theme.shadow[shadow]);
  });

  it.each(VARIANTS)('keeps text readable on the $variant fill (4.5:1 over the screen and the card)', ({ fill }) => {
    for (const under of [colors.bg, colors.card]) {
      for (const ink of [colors.text, colors.muted, colors.lagoon, colors.skyInk]) {
        expect(contrastRatio(ink, colors[fill], under)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('takes a radius, a shadow of its own, or none', async () => {
    await renderThemed(<Glass radius={33} shadow="toast" />, { scheme });
    expect(flat(screen.getByTestId('glass-hairline').props.style).borderRadius).toBe(33);
    expect(flat(screen.getByTestId('glass').props.style).shadowOpacity).toBeGreaterThan(0);
    await screen.unmount();
    await renderThemed(<Glass shadow={false} />, { scheme });
    expect(flat(screen.getByTestId('glass').props.style).shadowOpacity).toBeUndefined();
  });

  it('gives a sheet the highlight but no hairline, as the mockup\'s .sheet', async () => {
    await renderThemed(<Glass variant="sheet" />, { scheme });
    expect(screen.getByTestId('glass-highlight')).toBeTruthy();
    expect(screen.queryByTestId('glass-hairline')).toBeNull();
    await screen.unmount();
    await renderThemed(<Glass variant="sheet" />, { scheme, reduceTransparency: true });
    expect(screen.getByTestId('glass-highlight')).toBeTruthy();
    expect(screen.queryByTestId('glass-hairline')).toBeNull();
  });

  it('can round only the top corners, as a sheet does', async () => {
    await renderThemed(<Glass variant="sheet" radius={40} corners="top" />, { scheme });
    const highlight = flat(screen.getByTestId('glass-highlight').props.style);
    expect(highlight).toMatchObject({ borderTopLeftRadius: 40, borderTopRightRadius: 40 });
    expect(highlight.borderRadius).toBeUndefined();
  });

  it('puts the style on the glass and the content style on the content, and passes view props through', async () => {
    await renderThemed(
      <Glass testID="bar" accessibilityLabel="Tab bar" style={{ height: 66 }} contentStyle={{ flexDirection: 'row', padding: 5 }}>
        <Text>Inside</Text>
      </Glass>,
      { scheme },
    );
    const bar = screen.getByTestId('bar');
    expect(flat(bar.props.style)).toMatchObject({ height: 66 });
    expect(bar.props.accessibilityLabel).toBe('Tab bar');
    const content = screen.getByText('Inside').parent!;
    expect(flat(content.props.style)).toMatchObject({ flexDirection: 'row', padding: 5 });
  });

  it('is opaque under Reduce Transparency: no blur, a card-colour fill, same highlight and hairline', async () => {
    await renderThemed(<Glass />, { scheme, reduceTransparency: true });
    expect(screen.queryByTestId('mock-blur')).toBeNull();
    expect(screen.queryByTestId('mock-glass')).toBeNull();
    expect(screen.queryByTestId('glass-fill')).toBeNull();
    expect(flat(screen.getByTestId('glass').props.style).backgroundColor).toBe(colors.card);
    expect(screen.getByTestId('glass-highlight')).toBeTruthy();
    expect(screen.getByTestId('glass-hairline')).toBeTruthy();
  });

  it('is opaque even where Liquid Glass exists, under Reduce Transparency', async () => {
    liquid.mockReturnValue(true);
    glassApi.mockReturnValue(true);
    await renderThemed(<Glass />, { scheme, reduceTransparency: true });
    expect(screen.queryByTestId('mock-glass')).toBeNull();
    expect(flat(screen.getByTestId('glass').props.style).backgroundColor).toBe(colors.card);
  });

  it('is always opaque on Android, with an elevation instead of a blur', async () => {
    platform('android');
    await renderThemed(<Glass />, { scheme });
    expect(screen.queryByTestId('mock-blur')).toBeNull();
    expect(screen.queryByTestId('mock-glass')).toBeNull();
    const outer = flat(screen.getByTestId('glass').props.style);
    expect(outer.backgroundColor).toBe(colors.card);
    expect(outer.elevation).toBeGreaterThan(0);
  });

  it('is iOS 26 Liquid Glass when the app has it: the system draws the edge, so no highlight or hairline is added', async () => {
    liquid.mockReturnValue(true);
    glassApi.mockReturnValue(true);
    await renderThemed(
      <Glass interactive>
        <Text>Native</Text>
      </Glass>,
      { scheme },
    );
    const native = screen.getByTestId('mock-glass');
    expect(native.props).toMatchObject({ glassEffectStyle: 'regular', colorScheme: scheme, isInteractive: true });
    expect(screen.getByText('Native')).toBeTruthy();
    expect(screen.queryByTestId('mock-blur')).toBeNull();
    expect(screen.queryByTestId('glass-fill')).toBeNull();
    expect(screen.queryByTestId('glass-highlight')).toBeNull();
    expect(screen.queryByTestId('glass-hairline')).toBeNull();
    // Liquid Glass lights and lifts itself: no drop shadow is added around it.
    expect(flat(screen.getByTestId('glass').props.style).shadowOpacity).toBeUndefined();
  });

  it('falls back to the blur when the glass API is missing (some iOS 26 betas) or throws', async () => {
    liquid.mockReturnValue(true);
    glassApi.mockReturnValue(false);
    await renderThemed(<Glass />, { scheme });
    expect(screen.getByTestId('mock-blur')).toBeTruthy();
    expect(screen.queryByTestId('mock-glass')).toBeNull();
    await screen.unmount();
    liquid.mockImplementation(() => {
      throw new Error('no native module');
    });
    await renderThemed(<Glass />, { scheme });
    expect(screen.getByTestId('mock-blur')).toBeTruthy();
    liquid.mockReset();
  });

  it('uses the Liquid Glass only on iOS', async () => {
    platform('android');
    liquid.mockReturnValue(true);
    glassApi.mockReturnValue(true);
    await renderThemed(<Glass />, { scheme });
    expect(screen.queryByTestId('mock-glass')).toBeNull();
  });
});

describe('Glass colours', () => {
  it('the light hairline is the mockup\'s 12 % lagoon ring and the highlight its glass line', () => {
    expect(lightColors.sep).toBe('rgba(11,59,74,0.12)');
    expect(lightColors.glassLine).toBe('rgba(255,255,255,0.75)');
  });
});
