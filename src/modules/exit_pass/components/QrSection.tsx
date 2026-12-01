import React from 'react';
import { View } from 'react-native';

import { QrCard } from '@/features/workflow';
import { Card, Icon, Text, useTheme } from '@/ui';

export interface QrSectionProps {
  /** What the code holds: the pass id as text, the same text the website's code holds. */
  value: string;
  /** "EPID/123". */
  number: string;
}

/** The brightness hint. The app does not change the screen brightness or keep the screen awake (decision D13). */
export const BRIGHTNESS_HINT = 'Turn the brightness up if the scanner struggles.';

/**
 * The QR code of an approved pass, for the gate at the jetty. It is drawn on the phone, so it works with no connection. The
 * guard scans it in a second or two, well inside the normal screen timeout.
 */
export function QrSection({ value, number }: QrSectionProps) {
  const { color, space } = useTheme();
  return (
    <Card padded testID="exit-pass-qr-section" style={{ marginHorizontal: space.gutter, marginBottom: space.md }}>
      <QrCard testID="exit-pass-qr" value={value} label={`Exit pass ${number}`} caption="Show this at the jetty" />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, marginTop: space.md }}>
        <Icon name="sun" size={16} color={color.muted} />
        <Text role="caption" tone="muted" style={{ flexShrink: 1 }} testID="exit-pass-qr-hint">
          {BRIGHTNESS_HINT}
        </Text>
      </View>
    </Card>
  );
}
