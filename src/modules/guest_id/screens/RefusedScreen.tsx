import React from 'react';
import { router } from 'expo-router';

import { Button } from '@/ui';

import { CenteredPanel } from '../components/CenteredPanel';
import { GateFrame } from '../components/GateFrame';
import { REGISTER_ROUTE } from '../navigation';

export interface RefusedScreenProps {
  /** An Admin rejected the phone, or took its access away later. */
  status: 'rejected' | 'revoked';
}

/** The phone may not open Guest ID. The way forward is to register it again (a new registration, a new code, a new approval). */
export function RefusedScreen({ status }: RefusedScreenProps) {
  const rejected = status === 'rejected';
  return (
    <GateFrame testID="guest-id-refused-screen">
      <CenteredPanel
        icon="slash"
        tone="sand"
        title={rejected ? 'This phone was not approved' : 'This phone no longer has access'}
        message={
          rejected
            ? 'An Admin did not approve this phone for Guest ID. You can register it again, or ask an Admin why.'
            : 'An Admin removed the access of this phone. You can register it again, or ask an Admin why.'
        }
      >
        <Button testID="guest-id-register-again" label="Register again" onPress={() => router.push(REGISTER_ROUTE as never)} />
      </CenteredPanel>
    </GateFrame>
  );
}
