import { router } from 'expo-router';
import type { UseQueryResult } from '@tanstack/react-query';
import React from 'react';

import type { ApiError } from '@/lib/api';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { Banner, ErrorState, ForbiddenState, Group, NavBar, Screen, SkeletonRow, type NavBarSlot } from '@/ui';

/** The capability that opens the module (role Admin or Super Admin on the server). */
export const ACCESS_CAP = 'settings.access';

export const SETTINGS_ROUTE = '/m/settings';
export const APPS_ROUTE = '/(tabs)/apps';

function canGoBack(): boolean {
  try {
    return router.canGoBack();
  } catch {
    // No navigator yet (a test renders one screen alone): ask the router to go back and let it decide.
    return true;
  }
}

/** Back one screen, or to `fallback` when this screen was the first of the stack (a link or a push opened it). */
export function goBack(fallback: string = SETTINGS_ROUTE): void {
  if (canGoBack()) router.back();
  else router.replace(fallback as never);
}

/** Opens another screen by its route. Modules are reached by route string only (plan section 4.3). */
export function go(route: string): void {
  router.push(route as never);
}

/**
 * The cue of a pushed settings screen while the phone has no connection. Pushed `/m/...` screens have no global offline
 * banner, and every control of this module is disabled while it shows (the mockup's wording).
 */
export function OfflineNote() {
  return <Banner tone="warn" icon="cloud-off" title="Offline · settings can't be changed" message="Values stay readable." testID="offline-note" />;
}

/**
 * Keeps the module for the people who may use it. Without `settings.access` nothing of the screen is mounted, so no request
 * is made and no control exists; the person sees "You don't have access" under the screen's own title. (The server refuses
 * them as well: this only hides what they may not do.)
 */
export function AccessGate({ title, children, backTo = SETTINGS_ROUTE, backLabel = 'Back to Settings' }: {
  title: string;
  children: React.ReactNode;
  backTo?: string;
  backLabel?: string;
}) {
  const allowed = useCan(ACCESS_CAP);
  if (allowed) return <>{children}</>;
  return (
    <Screen
      testID="settings-forbidden"
      navBar={<NavBar title={title} leading={{ icon: 'chev-l', label: backLabel, onPress: () => goBack(backTo) }} />}
    >
      <Group>
        <ForbiddenState />
      </Group>
    </Screen>
  );
}

export interface FrameProps {
  title: string;
  /** The big title and its sub-line, for the top list. The detail screens use the inline title (mockup `.nav.solid`). */
  large?: boolean;
  subtitle?: string;
  trailing?: NavBarSlot;
  /** Pull to refresh. */
  onRefresh?: () => Promise<unknown> | void;
  /** Where Back goes when nothing is under this screen. */
  backTo?: string;
  /** What a screen reader calls the Back button ("Back to Apps" on the top list, "Back to Settings" below it). */
  backLabel?: string;
  children?: React.ReactNode;
  testID?: string;
}

/**
 * The frame of every screen of the module: the screen with its bar, a Back button, and the offline note while the phone has
 * no connection.
 */
export function Frame({
  title,
  large = false,
  subtitle,
  trailing,
  onRefresh,
  backTo = SETTINGS_ROUTE,
  backLabel = 'Back to Settings',
  children,
  testID,
}: FrameProps) {
  const online = useIsOnline();
  return (
    <Screen
      testID={testID}
      onRefresh={onRefresh}
      navBar={
        <NavBar
          title={title}
          largeTitle={large}
          subtitle={subtitle}
          leading={{ icon: 'chev-l', label: backLabel, onPress: () => goBack(backTo) }}
          trailing={trailing}
        />
      }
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

export interface QueryBodyProps<T> {
  query: UseQueryResult<T, ApiError>;
  /** What the screen is about, for "Couldn't load <title>". */
  title: string;
  /** How many skeleton rows to draw while the first answer is on its way. */
  rows?: number;
  children: (data: T) => React.ReactNode;
}

/**
 * The states of a screen that reads one query: a skeleton with the footprint of the rows while it loads, "You don't have
 * access" for a 403, an error with "Try again" (also when the phone is offline and nothing was cached), and the content once
 * there is data. Data that is already there stays on screen while a refresh fails.
 */
export function QueryBody<T>({ query, title, rows = 4, children }: QueryBodyProps<T>) {
  if (query.data !== undefined) return <>{children(query.data)}</>;

  if (query.isError) {
    if (query.error?.status === 403) {
      return (
        <Group>
          <ForbiddenState />
        </Group>
      );
    }
    return (
      <Group>
        <ErrorState title={`Couldn't load ${title}`} error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
      </Group>
    );
  }

  if (query.fetchStatus === 'paused') {
    return (
      <Group>
        <ErrorState
          title={`Couldn't load ${title}`}
          error={{ code: 'network', status: 0 }}
          onRetry={() => void query.refetch()}
          retrying={false}
        />
      </Group>
    );
  }

  return (
    <Group testID="settings-loading">
      <SkeletonRow count={rows} card />
    </Group>
  );
}
