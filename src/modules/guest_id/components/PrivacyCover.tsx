import React from 'react';
import { StyleSheet, View } from 'react-native';

import { Icon, Text, useTheme } from '@/ui';

export interface PrivacyCoverProps {
  /** True while the app is not in the foreground (see `useAppActive`): the guest data is hidden. */
  covered: boolean;
  testID?: string;
}

/**
 * A solid cover over guest data while the app is inactive or in the background, so that the system's app-switcher snapshot
 * (taken when the app leaves the foreground) shows a lock and no guest, name or photo. It fills the nearest positioned
 * parent and draws above everything in it. Nothing is drawn while the app is active.
 */
export function PrivacyCover({ covered, testID = 'guest-id-cover' }: PrivacyCoverProps) {
  const { color, space } = useTheme();
  if (!covered) return null;
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel="Guest ID is hidden"
      style={[styles.fill, { backgroundColor: color.bg, gap: space.md, padding: space.xl }]}
    >
      <Icon name="lock" size={32} color={color.muted} />
      <Text role="subhead" tone="muted" style={styles.text}>
        Guest ID is hidden
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', zIndex: 1000, elevation: 1000 },
  text: { textAlign: 'center' },
});
