import React, { useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { Banner, ForbiddenState, Group, NavBar, Screen } from '@/ui';

import { WIFI_ADMIN_CAP } from './constants';
import { personMeta } from './format';
import { wifiAdminKeys } from './keys';
import { leave } from './navigation';
import { knownPerson } from './people';
import { WifiAdminUserCard } from './WifiAdminUserCard';

export interface UserCodeScreenProps {
  /** The staff ID from the route: the only thing the route says. */
  staffId: string;
}

/**
 * `/m/wifi/admin/user/[staffId]` (WIFI-07, WIFI-08): one person's WiFi code under their name. It is `WifiAdminUserCard` with a
 * title, the offline cue a pushed screen has to draw for itself, and pull to refresh. A person without `wifi.admin` (or a server
 * that says 403) sees the no-access state.
 *
 * The name and department come only from the staff WiFi codes list that opened the screen (people.ts), never from the route's
 * query; opened from a link for a staff ID the list has not shown, the screen is titled "WiFi code" and the confirmations ask
 * about "this WiFi code".
 */
export function UserCodeScreen({ staffId }: UserCodeScreenProps) {
  const canAdmin = useCan(WIFI_ADMIN_CAP);
  const online = useIsOnline();
  const client = useQueryClient();

  const id = staffId.trim();
  const known = useMemo(() => knownPerson(id), [id]);
  const name = known?.name ?? null;
  const department = known?.department ?? null;
  const navBar = (
    <NavBar
      testID="wifi-user-nav"
      title={name ?? 'WiFi code'}
      largeTitle
      subtitle={personMeta({ staffId: id, department })}
      leading={{ icon: 'chev-l', label: 'Back', onPress: leave }}
    />
  );

  return (
    <Screen
      testID="wifi-user-screen"
      navBar={navBar}
      onRefresh={
        canAdmin && online
          ? () => client.refetchQueries({ queryKey: wifiAdminKeys.user(id) }).catch(() => undefined)
          : undefined
      }
    >
      {canAdmin && !online ? (
        <Group>
          <Banner testID="wifi-user-offline" tone="warn" icon="cloud-off" title="Offline · changes need a connection" />
        </Group>
      ) : null}
      <Group>
        {canAdmin ? (
          <WifiAdminUserCard staffId={id} name={name} noAccess="state" />
        ) : (
          <ForbiddenState action={{ label: 'Go back', onPress: leave }} />
        )}
      </Group>
    </Screen>
  );
}
