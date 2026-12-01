import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/ui/Icon';
import { compositeOver, parseColor, toHex, useTheme, type Colors } from '@/ui/theme';

import { withAlpha } from './withAlpha';

/**
 * Which colours the circle has (the mockup's ".ic-sand", ".ic-sky", ".ic-fill", ".ic-teal"):
 *  - "sand": a warm sand fill with coral ink and a faint ring. For things that need a look (approvals, warnings).
 *  - "sky": a sky tint with sky ink.
 *  - "fill": the grey fill with lagoon ink. The quiet default for settings rows.
 *  - "teal": a teal tint with teal ink. For done and healthy.
 */
export type IconCircleTone = 'sand' | 'sky' | 'fill' | 'teal';

/** "md" is the 36 pt rounded square of a row, "lg" the 52 pt round one of an empty state. */
export type IconCircleSize = 'md' | 'lg';

interface ToneSpec {
  fill: keyof Colors;
  ink: keyof Colors;
}

const TONES: Record<IconCircleTone, ToneSpec> = {
  sand: { fill: 'sand', ink: 'coralInk' },
  sky: { fill: 'skyTint', ink: 'skyInk' },
  fill: { fill: 'fill', ink: 'lagoon' },
  teal: { fill: 'tealTint', ink: 'tealInk' },
};

/** From ".ic-circle" (36 pt, radius 11, 20 pt icon) and ".ap-empty .ic-circle" (52 pt, radius 26). */
const SIZES: Record<IconCircleSize, { box: number; radius: number; icon: number }> = {
  md: { box: 36, radius: 11, icon: 20 },
  lg: { box: 52, radius: 26, icon: 26 },
};

export interface IconCircleProps {
  icon: IconName;
  /** Default "fill". */
  tone?: IconCircleTone;
  /** Default "md". */
  size?: IconCircleSize;
  /** Only for a circle that carries meaning on its own. Next to a word it stays hidden from a screen reader. */
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * The tinted square behind a row's icon. It never shrinks. The icon is the theme's ink for the tone, so the pair
 * holds 4.5:1 in light and dark (pairs.ts checks sand, skyTint, fill and tealTint with their inks).
 */
export function IconCircle({ icon, tone = 'fill', size = 'md', accessibilityLabel, style, testID = 'icon-circle' }: IconCircleProps) {
  const { color } = useTheme();
  const spec = TONES[tone];
  const metrics = SIZES[size];
  const fill = color[spec.fill];
  const ink = color[spec.ink];
  // A filled icon cuts its lines out in the colour behind it. The tints are translucent in dark, so use what they
  // look like drawn over the card.
  const cutout = toHex(compositeOver(parseColor(fill), parseColor(color.card)));

  const a11y = accessibilityLabel
    ? ({ accessible: true, accessibilityRole: 'image', accessibilityLabel } as const)
    : ({ accessible: false, importantForAccessibility: 'no-hide-descendants', accessibilityElementsHidden: true } as const);

  return (
    <View
      testID={testID}
      {...a11y}
      style={[
        {
          width: metrics.box,
          height: metrics.box,
          borderRadius: metrics.radius,
          backgroundColor: fill,
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        },
        // ".ic-sand" has an inset ring of the same ink at 12 %.
        tone === 'sand' ? { borderWidth: 1, borderColor: withAlpha(ink, 0.12) } : null,
        style,
      ]}
    >
      <Icon name={icon} size={metrics.icon} color={ink} cutoutColor={cutout} />
    </View>
  );
}
