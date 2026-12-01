import React from 'react';

import { NavBar, Screen, useTheme } from '@/ui';

import { leave } from '../navigation';
import { DevicesRow } from './DevicesRow';

export interface GateFrameProps {
  children?: React.ReactNode;
  /** The Back button. Default: leave the module. */
  onBack?: () => void;
  testID?: string;
}

/**
 * The frame of every single-purpose Guest ID screen: the bar with Back, the content centred in a scrolling screen (the keyboard
 * can open on the registration form and the code), and, for an Admin, the "Devices waiting for approval" row at the bottom.
 */
export function GateFrame({ children, onBack = leave, testID = 'guest-id-screen' }: GateFrameProps) {
  const { space } = useTheme();
  return (
    <Screen
      testID={testID}
      navBar={<NavBar title="Guest ID" leading={{ icon: 'chev-l', label: 'Back', onPress: onBack }} />}
      contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingHorizontal: space.gutter, paddingBottom: space.xl }}
    >
      {children}
      <DevicesRow inset={false} />
    </Screen>
  );
}
