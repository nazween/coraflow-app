import React, { useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';

import { usePortalImageSource } from '@/lib/api';
import { Icon } from '@/ui/Icon';
import { Text, toneColor, type TextTone } from '@/ui/primitives/Text';
import { useTheme, type Colors, type TypeRole } from '@/ui/theme';

/** The three sizes of the mockup: a list row's 44, the approval header's 64 and the profile's 76. */
export type AvatarSize = 44 | 64 | 76;

/** The background of the initials (".av-sky", ".av-pink", ".av-teal", ".av-sand"). */
export type AvatarTone = 'sky' | 'pink' | 'teal' | 'sand';

const AVATAR_TONES: readonly AvatarTone[] = ['sky', 'pink', 'teal', 'sand'];

interface ToneSpec {
  fill: keyof Colors;
  ink: TextTone;
}

const TONES: Record<AvatarTone, ToneSpec> = {
  sky: { fill: 'skyTint', ink: 'skyInk' },
  pink: { fill: 'pinkTint', ink: 'lagoon' },
  teal: { fill: 'tealTint', ink: 'tealInk' },
  sand: { fill: 'sand', ink: 'coralInk' },
};

interface SizeSpec {
  role: TypeRole;
  fontSize: number;
  lineHeight: number;
  letterSpacing: number;
  /** The "me" glyph shown when there is neither a picture nor a name. */
  glyph: number;
}

/** From ".avatar", ".av-xl" and ".av-lg": initials in 15 pt Roboto Medium, then 23 and 27 pt Roboto SemiBold. */
const SIZES: Record<AvatarSize, SizeSpec> = {
  44: { role: 'subhead', fontSize: 15, lineHeight: 18, letterSpacing: 0.3, glyph: 22 },
  64: { role: 'title2', fontSize: 23, lineHeight: 28, letterSpacing: 0, glyph: 32 },
  76: { role: 'title', fontSize: 27, lineHeight: 32, letterSpacing: 0, glyph: 38 },
};

/** The ring: 3 pt of coral-to-pink gradient, then a 3 pt gap in the card colour (the mockup's padding and shadow). */
const RING = 3;
const RING_GAP = 3;

/** The initials of a name: the first letter of the first and the last word, in capitals ("Alex Sample" is "AS"). */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  const letter = (word: string) => Array.from(word)[0]?.toUpperCase() ?? '';
  return words.length === 1 ? letter(words[0]) : letter(words[0]) + letter(words[words.length - 1]);
}

/** A stable tone for a name, so that a list of people is varied and the same person always looks the same. */
export function avatarToneFor(name: string): AvatarTone {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

export interface AvatarProps {
  /** The person's name: the source of the initials and, unless `tone` is given, of the colour. */
  name?: string;
  /** Initials to show instead of the ones taken from the name. */
  initials?: string;
  /** A picture. If it is missing or fails to load, the initials show. */
  uri?: string | null;
  /** Default 44. */
  size?: AvatarSize;
  /** Default: picked from the name. */
  tone?: AvatarTone;
  /** A coral-to-pink gradient ring with a gap, for the person's own profile. Adds 12 pt to the width and height. */
  ring?: boolean;
  /** Only when the picture should be announced on its own. Next to the person's name it stays hidden. */
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * A round picture of a person with initials as the fallback (their first and last initial, or a person glyph when
 * there is no name). The initials are the one place text does not follow the text size all the way: they stop at 1.2
 * so that they stay inside the circle.
 */
export function Avatar({ name, initials, uri, size = 44, tone, ring = false, accessibilityLabel, style, testID = 'avatar' }: AvatarProps) {
  const theme = useTheme();
  const { color } = theme;
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const spec = SIZES[size];
  const text = (initials ?? (name ? initialsOf(name) : '')).trim();
  const look = TONES[tone ?? (name ? avatarToneFor(name) : 'sky')];
  // A picture on the portal is loaded with the person's bearer (the portal serves files to signed-in people only); one on another
  // host as it is. Until the headers are read the initials show, as they do when the picture fails.
  const source = usePortalImageSource(uri);
  const showImage = typeof uri === 'string' && uri.length > 0 && failedUri !== uri && source !== null;

  const a11y = accessibilityLabel
    ? ({ accessible: true, accessibilityRole: 'image', accessibilityLabel } as const)
    : ({ accessible: false, importantForAccessibility: 'no-hide-descendants', accessibilityElementsHidden: true } as const);

  const disc = (
    <View
      testID={ring ? 'avatar-disc' : testID}
      {...(ring ? null : a11y)}
      style={[
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: color[look.fill],
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
          flexShrink: 0,
        },
        ring ? null : style,
      ]}
    >
      {showImage ? (
        <Image
          source={source}
          contentFit="cover"
          accessible={false}
          onError={() => setFailedUri(uri)}
          style={{ width: size, height: size }}
        />
      ) : text ? (
        <Text
          role={spec.role}
          tone={look.ink}
          maxFontSizeMultiplier={1.2}
          style={{ fontSize: spec.fontSize, lineHeight: spec.lineHeight, letterSpacing: spec.letterSpacing, textAlign: 'center' }}
        >
          {text}
        </Text>
      ) : (
        <Icon name="me" size={spec.glyph} color={toneColor(theme, look.ink)} />
      )}
    </View>
  );

  if (!ring) return disc;

  const gap = size + 2 * RING_GAP;
  return (
    <LinearGradient
      testID={testID}
      {...a11y}
      colors={[color.coral, color.pink]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[{ padding: RING, borderRadius: (gap + 2 * RING) / 2, flexShrink: 0 }, style]}
    >
      <View
        testID="avatar-ring-gap"
        style={{ padding: RING_GAP, borderRadius: gap / 2, backgroundColor: color.card }}
      >
        {disc}
      </View>
    </LinearGradient>
  );
}
