import React, { useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';

import { usePortalImageSource } from '@/lib/api';
import { Text, avatarToneFor, initialsOf, useTheme, type AvatarTone, type TextTone } from '@/ui';
import type { Colors } from '@/ui/theme';

interface ToneSpec {
  fill: keyof Colors;
  ink: TextTone;
}

/** The kit's own avatar tones (display/Avatar.tsx), so a person has the same colour here as in a list row. */
const TONES: Record<AvatarTone, ToneSpec> = {
  sky: { fill: 'skyTint', ink: 'skyInk' },
  pink: { fill: 'pinkTint', ink: 'lagoon' },
  teal: { fill: 'tealTint', ink: 'tealInk' },
  sand: { fill: 'sand', ink: 'coralInk' },
};

export interface PersonDotProps {
  name: string;
  /** The person's photo (a file on the portal or another host); initials show without one and when it cannot load. */
  uri: string | null;
  /** The diameter. The kit's Avatar starts at 44; the leaderboard and the going stack are smaller. */
  size: number;
  /** A ring of the card's colour around the dot, so that dots in a stack read as separate. */
  ring?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * A small round picture of a person with initials as the fallback, for the places the kit's 44 pt Avatar is too big (a
 * leaderboard row, the faces of a trip). The photo is loaded the way the Avatar loads it: with the person's bearer when it
 * is a file on the portal, as it is otherwise, and the initials show until the headers are read and when the load fails.
 * Decoration: hidden from a screen reader, the row or the stack that holds it speaks for it.
 */
export function PersonDot({ name, uri, size, ring = false, style, testID = 'person-dot' }: PersonDotProps) {
  const { color } = useTheme();
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const source = usePortalImageSource(uri);
  const showImage = typeof uri === 'string' && uri.length > 0 && failedUri !== uri && source !== null;
  const look = TONES[avatarToneFor(name)];
  const initials = initialsOf(name);

  return (
    <View
      testID={testID}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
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
          borderWidth: ring ? 2 : 0,
          borderColor: color.card,
        },
        style,
      ]}
    >
      {showImage ? (
        <Image
          source={source}
          contentFit="cover"
          accessible={false}
          onError={() => setFailedUri(uri)}
          style={{ width: '100%', height: '100%' }}
        />
      ) : (
        <Text
          role="caption"
          tone={look.ink}
          maxFontSizeMultiplier={1.2}
          style={{ fontSize: Math.max(10, Math.round(size * 0.38)), lineHeight: Math.round(size * 0.5), textAlign: 'center' }}
        >
          {initials}
        </Text>
      )}
    </View>
  );
}
