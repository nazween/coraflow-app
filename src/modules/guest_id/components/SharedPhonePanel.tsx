import React from 'react';

import { MESSAGE_SHARED } from '../errors';
import { CenteredPanel } from './CenteredPanel';

/** "Guest ID is not available on a shared phone": what every Guest ID route shows in shared-device mode, before any call. */
export function SharedPhonePanel() {
  return (
    <CenteredPanel
      testID="guest-id-shared"
      icon="lock"
      title={MESSAGE_SHARED}
      message="Guest ID shows guest passports, so it only works on your own phone. Sign in on your own phone to use it."
    />
  );
}
