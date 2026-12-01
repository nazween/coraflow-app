import React, { useRef } from 'react';
import { View } from 'react-native';

import { Button, IconCircle, Row, type SheetProps } from '@/ui';

import { isSignableMac } from '../api';
import { deviceIcon, deviceSubtitle } from '../format';
import type { WifiDevice } from '../types';
import { NeedsConnection } from './NeedsConnection';

export interface DeviceRowProps {
  device: WifiDevice;
  /** "Signing out…": the person asked, and the list has not dropped the device yet. */
  signingOut: boolean;
  /** No connection: the button is grey, and a press on it says "Needs a connection". */
  offline: boolean;
  /** What "now" is, for "Since 07:12" versus "Since Sat 08:40". */
  now: number;
  /** The person pressed "Sign out"; `opener` is the button, so screen reader focus returns to it when the sheet closes. */
  onSignOut: (device: WifiDevice, opener: SheetProps['opener']) => void;
}

/**
 * One device on the code: its name (or "Device"), "Since 07:12 · …9C:21:7F" and a "Sign out" button. The row does not say
 * "This phone": the app cannot know which device it is, so it never claims one. A device the gateway reported without an
 * address has no button, because the server cannot sign it out.
 */
export function DeviceRow({ device, signingOut, offline, now, onSignOut }: DeviceRowProps) {
  const button = useRef<View>(null);
  const signable = isSignableMac(device.mac);

  return (
    <Row
      testID={`wifi-device-${device.key}`}
      title={device.name}
      subtitle={deviceSubtitle(device.since, device.macTail, now)}
      leading={<IconCircle icon={deviceIcon(device.name)} tone="sky" />}
      trailing={
        signable ? (
          <NeedsConnection offline={offline && !signingOut}>
            <Button
              ref={button}
              testID={`wifi-signout-${device.key}`}
              label="Sign out"
              size="sm"
              variant="secondary"
              accessibilityLabel={signingOut ? `Signing out ${device.name}` : `Sign out ${device.name}`}
              loading={signingOut}
              loadingLabel="Signing out…"
              disabled={offline && !signingOut}
              onPress={() => onSignOut(device, button)}
            />
          </NeedsConnection>
        ) : undefined
      }
    />
  );
}
