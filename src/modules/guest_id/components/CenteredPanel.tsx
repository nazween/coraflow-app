import React from 'react';
import { View } from 'react-native';

import { IconCircle, Text, useTheme, type IconName } from '@/ui';

export interface CenteredPanelProps {
  icon: IconName;
  /** Default "fill". */
  tone?: 'sand' | 'sky' | 'fill' | 'teal';
  title: string;
  message?: string;
  /** What goes under the words: the one primary Button, a notice. */
  children?: React.ReactNode;
  testID?: string;
}

/**
 * The look of the single-purpose screens of Guest ID (register, enter the code, waiting, refused, not available): a large icon
 * circle, a title, one paragraph and the one thing to do, centred, like the PIN and code screens of the mockup.
 */
export function CenteredPanel({ icon, tone = 'fill', title, message, children, testID }: CenteredPanelProps) {
  const { space } = useTheme();
  return (
    <View testID={testID} style={{ alignItems: 'center', gap: space.md, paddingVertical: space.xl }}>
      <IconCircle icon={icon} tone={tone} size="lg" />
      <Text role="title2" tone="lagoon" accessibilityRole="header" style={{ textAlign: 'center' }}>
        {title}
      </Text>
      {message ? (
        <Text role="body" tone="muted" style={{ textAlign: 'center' }}>
          {message}
        </Text>
      ) : null}
      {children}
    </View>
  );
}
