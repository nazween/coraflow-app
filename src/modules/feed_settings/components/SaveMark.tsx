import React from 'react';
import { View } from 'react-native';

import { Icon, Spinner, Text, useTheme } from '@/ui';

export type SaveStatus = 'idle' | 'saving' | 'saved';

/**
 * The quiet confirmation beside a switch that saves as it is flipped: a spinner while the request runs, then a tick and
 * "Saved". Idle draws nothing. It is a polite live region, so a screen reader hears "Saved".
 */
export function SaveMark({ status, testID = 'save-mark' }: { status: SaveStatus; testID?: string }) {
  const { color, space } = useTheme();
  if (status === 'idle') return null;

  if (status === 'saving') {
    return (
      <View testID={testID} accessible accessibilityLabel="Saving" accessibilityState={{ busy: true }}>
        <Spinner size={16} thickness={2} color={color.muted} />
      </View>
    );
  }
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="text"
      accessibilityLabel="Saved"
      accessibilityLiveRegion="polite"
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}
    >
      <Icon name="check-circle" size={16} color={color.tealInk} />
      <Text role="caption" tone="tealInk">
        Saved
      </Text>
    </View>
  );
}
