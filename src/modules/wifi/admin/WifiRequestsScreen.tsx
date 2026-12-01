import React from 'react';

import { WifiScreen } from '../screens/WifiScreen';
import { WifiPaneStart } from './useApproverPane';

/**
 * `/m/wifi/requests`: the WiFi screen opened on its Requests pane. This is where the push for a new device request lands. It is the
 * ordinary screen: a person without `wifi.admin` gets the staff view (the control and the pane exist only for the approver account).
 */
export function WifiRequestsScreen() {
  return (
    <WifiPaneStart pane="requests">
      <WifiScreen />
    </WifiPaneStart>
  );
}
