import React, { forwardRef } from 'react';
import { Text as NativeText, type StyleProp, type TextProps as NativeTextProps, type TextStyle } from 'react-native';

import { typeStyleWithWeight, useTheme, type TextWeight, type Theme, type TypeRole } from '@/ui/theme';

/**
 * The ink of a piece of text. The first seven are the theme's text colours (each holds 4.5:1 on the surfaces
 * pairs.ts lists); the last two are for fills: onCoral is the black on a coral fill, solidInk is the white (light) or
 * dark (dark) ink on a solid lagoon, tealInk, skyInk or danger fill. Coral itself is never a text colour.
 */
export type TextTone = 'text' | 'muted' | 'lagoon' | 'skyInk' | 'tealInk' | 'coralInk' | 'danger' | 'onCoral' | 'solidInk';

export function toneColor(theme: Theme, tone: TextTone): string {
  return tone === 'solidInk' ? theme.solidInk : theme.color[tone];
}

/** Running-text roles that `light` applies to: 15 pt and up, the sizes of reading text. */
const LIGHT_ROLES: readonly TypeRole[] = ['body', 'callout', 'subhead'];

export interface TextProps extends Omit<NativeTextProps, 'style' | 'role'> {
  /** The type role (default "body"): font, size, line height and tracking from the theme. Not the ARIA role. */
  role?: TypeRole;
  /** The ink (default "text"). */
  tone?: TextTone;
  /**
   * Another Roboto weight for this one piece of text: "regular" 400 for reading, "medium" 500 for a label or a button,
   * "semibold" 600 for emphasis. Size, line height and tracking stay the role's. The large title (the brand serif) has one
   * weight and ignores it. Use this instead of a `fontWeight` style, which does not reliably pick another weight of a bundled font (it cannot on Android).
   */
  weight?: TextWeight;
  /** Reading weight (Regular 400) for long text. Only body, callout and subhead take it, and `weight` beats it. */
  light?: boolean;
  /** Equal-width digits, for counts, times and amounts that change or line up. */
  tabular?: boolean;
  style?: StyleProp<TextStyle>;
}

/**
 * Text in one of the ten type roles. It scales with the user's text size (allowFontScaling is on) up to the role's
 * cap: 1.6 for running text, 1.3 for the titles and numerals. Pass maxFontSizeMultiplier to change the cap for
 * one piece of text, and never give a text row a fixed height. Roboto in every role except `largeTitle`, which is the
 * brand serif and belongs to the large screen title and the Home greeting only (see theme/type.ts).
 */
export const Text = forwardRef<NativeText, TextProps>(function Text(
  { role = 'body', tone = 'text', weight, light = false, tabular = false, style, allowFontScaling = true, maxFontSizeMultiplier, ...rest },
  ref,
) {
  const theme = useTheme();
  const wanted: TextWeight | undefined = weight ?? (light && LIGHT_ROLES.includes(role) ? 'regular' : undefined);
  const base = wanted ? typeStyleWithWeight(role, theme.fonts, wanted) : theme.type[role];
  // maxFontSizeMultiplier is a prop of <Text>, not a style, so it is taken out of the role's style here.
  const { maxFontSizeMultiplier: roleCap, ...roleStyle } = base;

  return (
    <NativeText
      ref={ref}
      allowFontScaling={allowFontScaling}
      maxFontSizeMultiplier={maxFontSizeMultiplier ?? roleCap}
      style={[roleStyle, { color: toneColor(theme, tone) }, tabular ? { fontVariant: ['tabular-nums'] } : null, style]}
      {...rest}
    />
  );
});
