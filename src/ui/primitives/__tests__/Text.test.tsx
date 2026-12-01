import React, { createRef } from 'react';
import { Text as NativeText } from 'react-native';
import { screen } from '@testing-library/react-native';

import { TEXT_TOKENS, TYPE_ROLES, buildTheme, contrastRatio, systemFaces, typeSpecs, type TextToken, type TypeRole } from '@/ui/theme';

import { Text, toneColor, type TextTone } from '../Text';
import { SCHEMES, flat, renderThemed } from '../testing';

const RUNNING: TypeRole[] = ['body', 'callout', 'subhead', 'caption'];
/** The large roles: four titles and two numerals. */
const DISPLAY: TypeRole[] = ['largeTitle', 'title', 'title2', 'section', 'numeralL', 'numeralXL'];

describe.each(SCHEMES)('Text in %s', (scheme, colors) => {
  it('defaults to the body role in the text colour', async () => {
    await renderThemed(<Text>Hello</Text>, { scheme });
    const node = screen.getByText('Hello');
    const style = flat(node.props.style);
    expect(style).toMatchObject({ fontSize: 17, lineHeight: 24, color: colors.text });
    expect(node.props.allowFontScaling).toBe(true);
    expect(node.props.maxFontSizeMultiplier).toBe(1.6);
  });

  it.each(TYPE_ROLES)('role %s takes its size, line height, tracking and scaling cap from the theme', async (role) => {
    await renderThemed(<Text role={role}>Sample</Text>, { scheme });
    const node = screen.getByText('Sample');
    const style = flat(node.props.style);
    const spec = typeSpecs[role];
    expect(style).toMatchObject({ fontSize: spec.fontSize, lineHeight: spec.lineHeight, letterSpacing: spec.letterSpacing });
    expect(typeof style.fontFamily).toBe('string');
    expect(node.props.allowFontScaling).toBe(true);
    expect(node.props.maxFontSizeMultiplier).toBe(spec.maxFontSizeMultiplier);
    // maxFontSizeMultiplier belongs to the Text props, not to its style.
    expect(style).not.toHaveProperty('maxFontSizeMultiplier');
  });

  it('caps running text at 1.6 and the titles and numerals at 1.3', async () => {
    for (const role of RUNNING) expect(typeSpecs[role].maxFontSizeMultiplier).toBe(1.6);
    for (const role of DISPLAY) expect(typeSpecs[role].maxFontSizeMultiplier).toBe(1.3);
    await renderThemed(<Text role="numeralXL">40</Text>, { scheme });
    expect(screen.getByText('40').props.maxFontSizeMultiplier).toBe(1.3);
  });

  it('lets one piece of text change its cap, and switch scaling off', async () => {
    await renderThemed(
      <>
        <Text maxFontSizeMultiplier={1.2}>Tab label</Text>
        <Text allowFontScaling={false}>Fixed</Text>
      </>,
      { scheme },
    );
    expect(screen.getByText('Tab label').props.maxFontSizeMultiplier).toBe(1.2);
    expect(screen.getByText('Fixed').props.allowFontScaling).toBe(false);
  });

  it.each(TEXT_TOKENS)('tone %s is the theme colour and holds 4.5:1 on a card', async (tone: TextToken) => {
    await renderThemed(<Text tone={tone}>Tone</Text>, { scheme });
    expect(flat(screen.getByText('Tone').props.style).color).toBe(colors[tone]);
    expect(contrastRatio(colors[tone], colors.card)).toBeGreaterThanOrEqual(4.5);
  });

  it('onCoral is black ink on the coral fill, and the solid ink holds 4.5:1 on every solid fill', async () => {
    await renderThemed(
      <>
        <Text tone="onCoral">On coral</Text>
        <Text tone="solidInk">On solid</Text>
      </>,
      { scheme },
    );
    expect(flat(screen.getByText('On coral').props.style).color).toBe('#000000');
    expect(contrastRatio('#000000', colors.coral)).toBeGreaterThanOrEqual(4.5);
    const solid = flat(screen.getByText('On solid').props.style).color as string;
    expect(solid).toBe(scheme === 'light' ? '#FFFFFF' : '#0B1418');
    for (const fill of ['lagoon', 'tealInk', 'skyInk', 'danger'] as const) {
      expect(contrastRatio(solid, colors[fill])).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('a style prop wins over the role and the tone', async () => {
    await renderThemed(<Text style={{ color: '#123456', textAlign: 'center' }}>Mine</Text>, { scheme });
    expect(flat(screen.getByText('Mine').props.style)).toMatchObject({ color: '#123456', textAlign: 'center', fontSize: 17 });
  });

  it('uses the reading weight for `light` only where it is allowed: 15 pt and up', async () => {
    await renderThemed(
      <>
        <Text role="body">Regular</Text>
        <Text role="body" light>
          Light body
        </Text>
        <Text role="subhead">Medium subhead</Text>
        <Text role="subhead" light>
          Light subhead
        </Text>
        <Text role="caption" light>
          Light caption
        </Text>
      </>,
      { scheme },
    );
    // The system font stands in for the bundled fonts until they are loaded: its weight tells the faces apart.
    expect(flat(screen.getByText('Regular').props.style).fontWeight).toBe('400');
    expect(flat(screen.getByText('Light body').props.style).fontWeight).toBe('400');
    expect(flat(screen.getByText('Medium subhead').props.style).fontWeight).toBe('500');
    expect(flat(screen.getByText('Light subhead').props.style).fontWeight).toBe('400');
    expect(flat(screen.getByText('Light caption').props.style).fontWeight).toBe('500');
  });

  it('takes a Roboto weight for one piece of text, keeping the role size, line height and tracking', async () => {
    await renderThemed(
      <>
        <Text role="caption">Caption</Text>
        <Text role="caption" weight="semibold">
          Caption semibold
        </Text>
        <Text role="body" weight="medium">
          Body medium
        </Text>
        <Text role="body" weight="semibold" light>
          Body semibold, weight beats light
        </Text>
      </>,
      { scheme },
    );
    const caption = flat(screen.getByText('Caption').props.style);
    const heavy = flat(screen.getByText('Caption semibold').props.style);
    expect(caption.fontWeight).toBe('500');
    expect(heavy.fontWeight).toBe('600');
    expect(heavy).toMatchObject({ fontSize: caption.fontSize, lineHeight: caption.lineHeight, letterSpacing: caption.letterSpacing });
    expect(flat(screen.getByText('Body medium').props.style).fontWeight).toBe('500');
    expect(flat(screen.getByText('Body semibold, weight beats light').props.style).fontWeight).toBe('600');
  });

  it('keeps the numeral roles in equal-width digits without asking', async () => {
    await renderThemed(<Text role="numeralL">1,234</Text>, { scheme });
    expect(flat(screen.getByText('1,234').props.style)).toMatchObject({ fontVariant: ['tabular-nums'], fontWeight: '600' });
  });

  it('can show equal-width digits', async () => {
    await renderThemed(<Text tabular>12:30</Text>, { scheme });
    expect(flat(screen.getByText('12:30').props.style).fontVariant).toEqual(['tabular-nums']);
  });

  it('does not pass its type role to the native text as an ARIA role, and passes accessibility props through', async () => {
    await renderThemed(
      <Text role="largeTitle" accessibilityRole="header" testID="title">
        Heading
      </Text>,
      { scheme },
    );
    const node = screen.getByTestId('title');
    expect(node.props.role).toBeUndefined();
    expect(node.props.accessibilityRole).toBe('header');
  });

  it('forwards its ref to the native text', async () => {
    const ref = createRef<NativeText>();
    await renderThemed(<Text ref={ref}>Ref</Text>, { scheme });
    expect(ref.current).toBeTruthy();
  });
});

describe('toneColor', () => {
  it('maps every tone, and the solid ink follows the scheme', () => {
    const tones: TextTone[] = ['text', 'muted', 'lagoon', 'skyInk', 'tealInk', 'coralInk', 'danger', 'onCoral', 'solidInk'];
    for (const scheme of ['light', 'dark'] as const) {
      const theme = buildTheme({ scheme, faces: systemFaces('ios'), reduceMotion: false, reduceTransparency: false });
      for (const tone of tones) expect(toneColor(theme, tone)).toBe(tone === 'solidInk' ? theme.solidInk : theme.color[tone]);
    }
  });
});
