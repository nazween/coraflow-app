import { usePreventScreenCapture } from 'expo-screen-capture';
import { useRouter } from 'expo-router';
import React, { useCallback, useId } from 'react';

import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { Banner, ForbiddenState, Group, NavBar, Screen, type NavBarSlot } from '@/ui';

/** The capability that opens every Permissions screen (role Admin or Super Admin on the server, which refuses the rest). */
export const ACCESS_CAP = 'settings.access';

export const SETTINGS_ROUTE = '/m/settings';
export const PERMISSIONS_ROUTE = '/m/settings/permissions';

/** `router.push` for a route string. Modules reach each other by route only (plan section 4.3). */
export function useGo() {
  const router = useRouter();
  return useCallback((href: string) => router.push(href as never), [router]);
}

/** Back one screen, or to `fallback` when this screen was the first of its stack (a link, a push or a profile opened it). */
export function useGoBack(fallback: string = PERMISSIONS_ROUTE) {
  const router = useRouter();
  return useCallback(() => {
    let canGoBack = false;
    try {
      canGoBack = router.canGoBack();
    } catch {
      canGoBack = false;
    }
    if (canGoBack) router.back();
    else router.replace(fallback as never);
  }, [router, fallback]);
}

/**
 * The cue of a pushed screen while the phone has no connection. Every control that changes who may do what is disabled while
 * it shows (the mockup's wording); what was loaded stays readable.
 */
export function OfflineNote() {
  return <Banner tone="warn" icon="cloud-off" title="Offline · settings can't be changed" message="Values stay readable." testID="permissions-offline" />;
}

/**
 * Blocks screenshots while the calling screen is mounted. expo-screen-capture keeps one set of keys and lets screenshots
 * through again as soon as that set is empty, so every mounted screen needs a key of its own: with one shared key, closing a
 * pushed screen (a person, the templates) would re-allow screenshots over the people list still shown under it.
 */
export function useBlockScreenCapture(): void {
  const id = useId();
  usePreventScreenCapture(`settings.permissions:${id}`);
}

export interface AccessGateProps {
  /** The screen's own title, shown over the "no access" card. */
  title: string;
  children: React.ReactNode;
  backTo?: string;
  backLabel?: string;
}

/**
 * Keeps the screens for the people who may use them. Without `settings.access` nothing of the screen is mounted, so no
 * request is made and no control exists; the person sees "You don't have access" under the screen's own title. (The server
 * refuses them as well: this only hides what they may not do.) It also turns on the screenshot block for every screen it
 * guards: they show who may do what, and are never captured.
 */
export function AccessGate({ title, children, backTo = SETTINGS_ROUTE, backLabel = 'Back' }: AccessGateProps) {
  useBlockScreenCapture();
  const allowed = useCan(ACCESS_CAP);
  const back = useGoBack(backTo);
  if (allowed) return <>{children}</>;
  return (
    <Screen
      testID="permissions-forbidden"
      navBar={<NavBar title={title} leading={{ icon: 'chev-l', label: backLabel, onPress: back }} />}
    >
      <Group>
        <ForbiddenState />
      </Group>
    </Screen>
  );
}

export interface FrameProps {
  title: string;
  /** The big title and its sub-line (the people list). The detail screens use the inline title. */
  large?: boolean;
  subtitle?: string;
  trailing?: NavBarSlot;
  /** Pull to refresh. */
  onRefresh?: () => Promise<unknown> | void;
  /** Where Back goes when nothing is under this screen. */
  backTo?: string;
  backLabel?: string;
  children?: React.ReactNode;
  testID?: string;
}

/**
 * The frame of a scrolling screen of the module: the screen with its bar, a Back button and the offline note while the phone
 * has no connection. The screenshot block comes from the AccessGate every screen sits in.
 */
export function Frame({ title, large = false, subtitle, trailing, onRefresh, backTo = PERMISSIONS_ROUTE, backLabel = 'Back', children, testID }: FrameProps) {
  const online = useIsOnline();
  const back = useGoBack(backTo);
  return (
    <Screen
      testID={testID}
      onRefresh={onRefresh}
      navBar={<NavBar title={title} largeTitle={large} subtitle={subtitle} leading={{ icon: 'chev-l', label: backLabel, onPress: back }} trailing={trailing} />}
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
