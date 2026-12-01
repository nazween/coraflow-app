import { router } from 'expo-router';
import React from 'react';

import { useIsOnline } from '@/lib/net';
import { useCan } from '@/lib/modules';
import { ForbiddenState, Group, NavBar, Screen, type NavBarSlot } from '@/ui';

import { OfflineNote } from './OfflineNote';

/** The capability that opens the whole module (role Admin or Super Admin on the server). */
export const ACCESS_CAP = 'feed_settings.access';

/** Where "back" goes when the screen was opened from a link and there is nothing under it. */
export const OVERVIEW_ROUTE = '/m/feed_settings';
export const APPS_ROUTE = '/(tabs)/apps';

function canGoBack(): boolean {
  try {
    return router.canGoBack();
  } catch {
    // No navigator yet (a test renders one screen alone): ask the router to go back and let it decide.
    return true;
  }
}

/** Back one screen, or to `fallback` when this screen was the first of the stack. */
export function goBack(fallback: string = OVERVIEW_ROUTE): void {
  if (canGoBack()) router.back();
  else router.replace(fallback as never);
}

function backAction(fallback: string) {
  return { icon: 'chev-l' as const, label: 'Back', onPress: () => goBack(fallback) };
}

/**
 * Keeps the module for the people who may use it. Without `feed_settings.access` nothing of the screen is mounted, so no
 * request is made and no control exists; the person sees the "You don't have access" state under the screen's own title.
 * (The server refuses them as well: this only hides what they may not do.)
 */
export function AccessGate({ title, children, backTo = OVERVIEW_ROUTE }: { title: string; children: React.ReactNode; backTo?: string }) {
  const allowed = useCan(ACCESS_CAP);
  if (allowed) return <>{children}</>;
  return (
    <Screen testID="feed-settings-forbidden" navBar={<NavBar title={title} leading={backAction(backTo)} />}>
      <Group>
        <ForbiddenState />
      </Group>
    </Screen>
  );
}

export interface FrameProps {
  title: string;
  /** The big title and its sub-line, for the overview. The detail screens use the inline title. */
  large?: boolean;
  subtitle?: string;
  trailing?: NavBarSlot;
  /** Pull to refresh. */
  onRefresh?: () => Promise<unknown> | void;
  /** Where Back goes when nothing is under this screen. */
  backTo?: string;
  children?: React.ReactNode;
  testID?: string;
}

/**
 * The frame of every screen of the module: the screen with its bar, a Back button, and the offline note while the phone
 * has no connection (a pushed screen has no global banner).
 */
export function Frame({ title, large = false, subtitle, trailing, onRefresh, backTo = OVERVIEW_ROUTE, children, testID }: FrameProps) {
  const online = useIsOnline();
  return (
    <Screen
      testID={testID}
      onRefresh={onRefresh}
      navBar={<NavBar title={title} largeTitle={large} subtitle={subtitle} leading={backAction(backTo)} trailing={trailing} />}
    >
      {online ? null : (
        <Group>
          <OfflineNote />
        </Group>
      )}
      {children}
    </Screen>
  );
}
