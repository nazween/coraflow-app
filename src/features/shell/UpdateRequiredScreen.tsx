import React, { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';

import { env } from '@/env';
import { IconCircle } from '@/ui/display/IconCircle';
import { Screen } from '@/ui/layout/Screen';
import { Button } from '@/ui/primitives/Button';
import { Text } from '@/ui/primitives/Text';

import { useUpgradeRequired } from './upgrade';
import { storeUrl } from './versions';

export interface UpdateRequiredScreenProps {
  /** Opens a URL. Defaults to the phone's `Linking.openURL`; tests pass their own. */
  openUrl?: (url: string) => Promise<unknown>;
}

/**
 * "Update required" (parity AUTH-14): the portal's minimum version is above this app's, or a call was refused with 426.
 * There is one button, which opens the store page, and no way past the screen: it has no close button, no gesture and no
 * link to anything else. The shell keeps the person here until a newer build is installed.
 */
export function UpdateRequiredScreen({ openUrl = (url) => Linking.openURL(url) }: UpdateRequiredScreenProps) {
  const { minimum } = useUpgradeRequired();
  const [failed, setFailed] = useState(false);

  const open = () => {
    setFailed(false);
    openUrl(storeUrl(env.platform)).catch(() => setFailed(true));
  };

  const store = env.platform === 'ios' ? 'App Store' : 'Play Store';
  const detail = minimum
    ? `You have version ${env.appVersion}. Version ${minimum} or newer is needed.`
    : `You have version ${env.appVersion}.`;

  return (
    <Screen scroll={false} testID="update-required-screen">
      <View style={styles.center}>
        <IconCircle icon="refresh" size="lg" tone="sand" />
        <Text role="title" tone="lagoon" accessibilityRole="header" style={styles.centered}>
          Update required
        </Text>
        <Text role="body" tone="muted" style={styles.centered}>
          This version of CoraFlow is out of date. Install the latest version to keep using the app.
        </Text>
        <Text role="subhead" tone="muted" style={styles.centered} testID="update-detail">
          {detail}
        </Text>
        <Button testID="update-now" label={`Open the ${store}`} onPress={open} style={styles.button} />
        {failed ? (
          <Text role="subhead" tone="danger" style={styles.centered} accessibilityLiveRegion="polite" testID="update-failed">
            {`We couldn't open the ${store}. Search for CoraFlow there.`}
          </Text>
        ) : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 12 },
  centered: { textAlign: 'center' },
  button: { marginTop: 12, minWidth: 240 },
});
