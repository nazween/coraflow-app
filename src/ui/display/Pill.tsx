import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/ui/Icon';
import { Text, toneColor, type TextTone } from '@/ui/primitives/Text';
import { useTheme, type Colors } from '@/ui/theme';

import { withAlpha } from './withAlpha';

/**
 * The status colours (the mockup's ".p-teal" and the rest). Each is a tint with its own ink, and each pair holds
 * 4.5:1 in both schemes:
 *  - "teal": done, on, connected. "sky": waiting, pending. "coral": needs a look, near a limit.
 *  - "danger": failed, offline, refused (with a faint red ring). "lagoon": a plain count or label.
 *  - "grey": neutral, off, not yet.
 */
export type PillTone = 'teal' | 'sky' | 'grey' | 'coral' | 'danger' | 'lagoon';

interface ToneSpec {
  fill: keyof Colors;
  ink: TextTone;
}

const TONES: Record<PillTone, ToneSpec> = {
  teal: { fill: 'tealTint', ink: 'tealInk' },
  sky: { fill: 'skyTint', ink: 'skyInk' },
  grey: { fill: 'fill', ink: 'muted' },
  coral: { fill: 'coralTint', ink: 'coralInk' },
  danger: { fill: 'dangerTint', ink: 'danger' },
  lagoon: { fill: 'lagoonTint', ink: 'lagoon' },
};

export interface PillProps {
  /** The status word, in sentence case ("Connected", "Pending"). */
  label: string;
  /** Required: a status is never colour alone. */
  icon: IconName;
  /** Default "grey". */
  tone?: PillTone;
  /** What a screen reader says instead of the word. */
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * A small status capsule: an icon and a word on a tint. It has no press behaviour. It is at least 26 pt high and
 * grows with the text size, and a long word wraps instead of being cut off. In a column it stretches, so give it an
 * alignSelf there; in a row it is as wide as its content.
 */
export function Pill({ label, icon, tone = 'grey', accessibilityLabel, style, testID = 'pill' }: PillProps) {
  const theme = useTheme();
  const { color } = theme;
  const spec = TONES[tone];
  const ink = toneColor(theme, spec.ink);

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="text"
      accessibilityLabel={accessibilityLabel}
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 5,
          minHeight: 26,
          // The mockup's padding is 3 10 3 8. Every pill has a 1 pt border (clear, or the danger ring) that is
          // taken off the padding, so a danger pill is the same size as the others.
          paddingTop: 2,
          paddingBottom: 2,
          paddingLeft: 7,
          paddingRight: 9,
          borderWidth: 1,
          // ".p-danger" has an inset ring of red at 18 %.
          borderColor: tone === 'danger' ? withAlpha(color.danger, 0.18) : 'transparent',
          borderRadius: 13,
          backgroundColor: color[spec.fill],
        },
        style,
      ]}
    >
      <Icon name={icon} size={15} color={ink} strokeWidth="pill" />
      <Text role="caption" tone={spec.ink} style={{ flexShrink: 1 }}>
        {label}
      </Text>
    </View>
  );
}
