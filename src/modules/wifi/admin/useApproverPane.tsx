/**
 * The approver's part of the WiFi screen (WIFI-05). `WifiScreen` calls this once and hands the three answers to the optional
 * props task A-APP-50 left on it (`headerControl`, `pane`, `paneContent`):
 *
 *   - without the capability `wifi.admin` it answers nothing, and the screen is the staff view, unchanged;
 *   - with it, the "My WiFi / Requests (n)" control, which pane is showing, and the Requests pane itself.
 *
 * `/m/wifi/requests` (the push for a new request) opens the same screen on the Requests pane: its route wraps the screen in
 * `WifiPaneStart pane="requests"`, and this hook starts there.
 */
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

import { useCan } from '@/lib/modules';
import { requireOnline, useIsOnline } from '@/lib/net';
import { toast } from '@/ui';

import type { WifiPane } from '../screens/WifiScreen';
import { useNow } from '../useNow';
import type { UseWifi } from '../useWifi';
import { WIFI_ACCESS_CAP } from '../constants';
import { WIFI_ADMIN_CAP } from './constants';
import { decide } from './outbox';
import { RequestsControl, type ApproverPaneName } from './RequestsControl';
import { RequestsPane } from './RequestsPane';
import { useWifiRequests } from './useRequests';
import type { WifiRequest } from './types';

const PaneStart = createContext<ApproverPaneName>('mine');

/** Which pane the WiFi screen opens on. The route of the new-request push gives "requests". */
export function WifiPaneStart({ pane, children }: { pane: ApproverPaneName; children?: React.ReactNode }) {
  return <PaneStart.Provider value={pane}>{children}</PaneStart.Provider>;
}

export interface ApproverPane {
  headerControl?: React.ReactNode;
  pane?: WifiPane;
  paneContent?: React.ReactNode;
}

const NOTHING: ApproverPane = {};

export function useApproverPane(wifi: UseWifi): ApproverPane {
  const canAccess = useCan(WIFI_ACCESS_CAP);
  const canAdmin = useCan(WIFI_ADMIN_CAP);
  const enabled = canAccess && canAdmin;
  const online = useIsOnline();
  const now = useNow();
  const start = useContext(PaneStart);
  const [pane, setPane] = useState<ApproverPaneName>(start);

  const requests = useWifiRequests(enabled, wifi.state?.pendingRequests ?? 0);

  // Pull to refresh and the 60 second refresh of the screen read the person's own state again; the requests follow them, whether
  // that read answered or failed (a failed GET /wifi must not leave the list un-asked). The first answer does not count: the list
  // asked for itself when it mounted. A list read already on its way (after an approval, say) is joined, not started again.
  const updatedAt = Math.max(wifi.query.dataUpdatedAt, wifi.query.errorUpdatedAt);
  const seenAt = useRef(updatedAt);
  const { refetch } = requests.query;
  useEffect(() => {
    const before = seenAt.current;
    seenAt.current = updatedAt;
    if (enabled && before > 0 && updatedAt !== before) void refetch({ cancelRefetch: false });
  }, [enabled, updatedAt, refetch]);

  const approve = useCallback(
    (request: WifiRequest) => {
      requireOnline(() => void decide({ request, kind: 'approve' }), { toast });
    },
    [],
  );
  const reject = useCallback(
    (request: WifiRequest) => {
      requireOnline(() => void decide({ request, kind: 'reject' }), { toast });
    },
    [],
  );

  if (!enabled) return NOTHING;

  return {
    headerControl: <RequestsControl pane={pane} onChange={setPane} count={requests.waiting} />,
    pane,
    paneContent: <RequestsPane model={requests} offline={!online} now={now} onApprove={approve} onReject={reject} />,
  };
}
