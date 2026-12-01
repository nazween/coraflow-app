import React from 'react';
import { View } from 'react-native';

import { Spinner, Text, useTheme } from '@/ui';

export interface UpdatingNoteProps {
  /** There is an old code that still works until the new one is applied. */
  hasOldCode: boolean;
  /** The fast checks have stopped and the reset is still not applied. */
  takingLonger: boolean;
}

/**
 * The state after a reset: "Updating your WiFi code…" with a spinner and a small line that says how long it takes and that the
 * old code works until then (mockup ".wf-busy"). It is a status, so a screen reader hears it when it appears.
 */
export function UpdatingNote({ hasOldCode, takingLonger }: UpdatingNoteProps) {
  const { space } = useTheme();
  const detail = takingLonger
    ? hasOldCode
      ? 'This is taking longer than usual. Your old code still works. Pull down to check again.'
      : 'This is taking longer than usual. Pull down to check again.'
    : hasOldCode
      ? 'Usually under a minute. Your old code works until then.'
      : 'Usually under a minute.';

  return (
    <View
      testID="wifi-updating"
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`Updating your WiFi code. ${detail}`}
      accessibilityLiveRegion="polite"
      accessibilityState={{ busy: true }}
      style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.md, marginBottom: space.lg }}
    >
      <Spinner size={18} thickness={2} />
      <View style={{ flexShrink: 1 }}>
        <Text role="subhead" tone="lagoon">
          Updating your WiFi code…
        </Text>
        <Text role="caption" tone="muted">
          {detail}
        </Text>
      </View>
    </View>
  );
}
