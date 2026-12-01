import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useIsRestoring, useQueryClient } from '@tanstack/react-query';

import type { ApiMeta } from '@/lib/api';
import { getRegistry } from '@/lib/modules/installed';
import { STALE_TIME_MS, useApiQuery } from '@/lib/query';

import { QUICK_ACTION_LIMIT, getHome, layoutQuickActions, orderAfterDrag, routeOf, type IsInstalled } from '../api';
import { homeSummaryKey } from '../keys';
import { HomeScreen } from '../screens/HomeScreen';
import { openRoute } from '../screens/navigation';
import type { HomeCard, HomeData, QuickActionTileData } from '../types';
import { EditQuickActionsSheet } from './EditQuickActionsSheet';
import { ProposedGroup } from './ProposedGroup';
import { retryCard, settleInterruptedRetries } from './cardRetry';
import { bindHomeClient, requestReorder } from './quickActions';
import { useViewAs } from './useViewAs';
import { ViewAsControl } from './ViewAsControl';
import { WifiCodeSheet } from './WifiCodeSheet';

/** The WiFi access screen: where "See your devices or reset the code" goes. */
export const WIFI_ROUTE = '/m/wifi';

/**
 * The Home tab of the app: `HomeScreen` with the Admin Home extras passed into its optional props (task A-APP-11). The screen
 * itself is not touched; this wrapper only wires:
 *
 *   - "Viewing as" and its banner under the greeting (`renderBelowGreeting`) and the previewed layout (`profile`);
 *   - the proposed group (`renderProposed`);
 *   - the retry of a card (`onRetryCard`: GET /home/cards/{id}, written into the cached summary);
 *   - drag to reorder, and the Edit sheet (`onReorder`, `onEditQuickActions`): optimistic, saved through the outbox as `reorder`;
 *   - the WiFi code sheet (`onOpenWifiTile`).
 *
 * The manifest points `tab.component` here. It is one stable function, as the shell requires.
 */
export function HomeTab() {
  const client = useQueryClient();
  const view = useViewAs();
  const { profile } = view;

  const [editing, setEditing] = useState(false);
  const [wifiOpen, setWifiOpen] = useState(false);

  // The outbox handler writes into this client, also for a reorder that was queued before the app restarted.
  useEffect(() => {
    bindHomeClient(client);
  }, [client]);

  // A card retry the app was closed in the middle of is saved as "loading": once the saved cache is back, it is an error card again.
  const restoring = useIsRestoring();
  useEffect(() => {
    if (!restoring) settleInterruptedRetries(client);
  }, [client, restoring]);

  // The same cache entry the screen reads, observed without fetching it: the Edit sheet lists the tiles of the layout on screen.
  const observed = useApiQuery<HomeData, ApiMeta>(homeSummaryKey(profile), ({ signal }) => getHome(profile, signal), {
    staleTime: STALE_TIME_MS,
    enabled: false,
  });
  const quick = observed.data?.data.quick_actions;

  const registry = getRegistry();
  const has = useCallback<IsInstalled>((module) => registry.has(module), [registry]);

  // Every tile the person can use, in their order: the same rules as the grid on Home, without its limit of eight.
  const layout = useMemo(() => {
    if (!quick) return null;
    const opens = (tile: QuickActionTileData) => routeOf(tile.route) !== null || tile.id === 'wifi';
    return layoutQuickActions({ ...quick, items: quick.items.filter(opens) }, has, Number.POSITIVE_INFINITY);
  }, [quick, has]);

  const reorder = useCallback(
    (shown: readonly string[], rest: readonly string[]) => {
      void requestReorder({ client, profile, order: orderAfterDrag(shown, rest) });
    },
    [client, profile],
  );

  const opensLabel = useCallback((module: string) => registry.get(module)?.title, [registry]);

  return (
    <>
      <HomeScreen
        profile={profile}
        renderBelowGreeting={(home) => <ViewAsControl home={home} view={view} />}
        renderProposed={(cards: HomeCard[], title: string) => (
          <ProposedGroup
            title={title}
            cards={cards}
            opensLabel={opensLabel}
            onOpen={(card) => void openRoute(card.route)}
            onRetry={(card) => void retryCard(client, profile, card.id)}
          />
        )}
        onRetryCard={(id) => void retryCard(client, profile, id)}
        onReorder={(order) => {
          // HomeScreen hands over the whole order already (the dragged tiles, then every id Home does not draw).
          void requestReorder({ client, profile, order });
        }}
        onEditQuickActions={() => setEditing(true)}
        onOpenWifiTile={() => setWifiOpen(true)}
      />

      <EditQuickActionsSheet
        visible={editing}
        onClose={() => setEditing(false)}
        tiles={layout?.shown ?? []}
        homeLimit={QUICK_ACTION_LIMIT}
        onReorder={(ids) => reorder(ids, layout?.rest ?? [])}
      />

      <WifiCodeSheet
        visible={wifiOpen}
        onClose={() => setWifiOpen(false)}
        onOpenWifi={() => {
          setWifiOpen(false);
          void openRoute(WIFI_ROUTE);
        }}
      />
    </>
  );
}
