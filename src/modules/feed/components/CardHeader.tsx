import React from 'react';
import { View } from 'react-native';

import { PressableScale, Text, useTheme } from '@/ui';

import { MoreGlyph } from './Glyphs';

export interface CardHeaderProps {
  /** An Avatar or an IconCircle. */
  leading: React.ReactNode;
  /** The first line: the author, or what the card is. */
  title: string;
  /** The second line: the time and the pills. */
  meta?: React.ReactNode;
  /** Shows a "more" button at the end that calls this. */
  onMenu?: () => void;
  menuLabel?: string;
  testID?: string;
}

/** The top of a card: a leading picture, a title and a line of small facts, and an optional "more" button at the end. */
export function CardHeader({ leading, title, meta, onMenu, menuLabel = 'Post options', testID = 'card-header' }: CardHeaderProps) {
  const { color, space } = useTheme();
  return (
    <View testID={testID} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
      {leading}
      <View accessible style={{ flex: 1, gap: space.xs / 2 }}>
        <Text role="subhead" numberOfLines={2}>
          {title}
        </Text>
        {meta}
      </View>
      {onMenu ? (
        <PressableScale
          testID={`${testID}-menu`}
          accessibilityLabel={menuLabel}
          accessibilityHint="Shows what you can do with it"
          onPress={onMenu}
          style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginRight: -space.sm }}
        >
          <MoreGlyph color={color.muted} />
        </PressableScale>
      ) : null}
    </View>
  );
}
