import React from 'react';

import { Button, Text } from '@/ui';

import { CenteredPanel } from '../components/CenteredPanel';
import { GateFrame } from '../components/GateFrame';

export interface WaitingScreenProps {
  /** The name the person gave the phone, when the portal said it. */
  deviceName: string | null;
  /** Ask the portal now. */
  onCheck: () => void;
  checking: boolean;
}

/**
 * The phone is registered and its email is verified: it waits for an Admin. The entry screen refreshes the state on a notice
 * from the portal and every 15 seconds while this screen is visible (`useDeviceState`), and moves to the guests by itself the
 * moment the status becomes approved. "Check now" is for a person who does not want to wait.
 */
export function WaitingScreen({ deviceName, onCheck, checking }: WaitingScreenProps) {
  return (
    <GateFrame testID="guest-id-waiting-screen">
      <CenteredPanel
        icon="clock"
        tone="sand"
        title="Waiting for an Admin to approve this phone"
        message="You will get a notification when it is approved. This screen also checks by itself."
      >
        {deviceName ? (
          <Text role="caption" tone="muted" testID="guest-id-waiting-device">
            {`Phone: ${deviceName}`}
          </Text>
        ) : null}
        <Button testID="guest-id-check-now" label="Check now" loading={checking} loadingLabel="Checking…" onPress={onCheck} />
      </CenteredPanel>
    </GateFrame>
  );
}
