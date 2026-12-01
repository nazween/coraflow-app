import React from 'react';

import { useIsSharedDevice } from '@/lib/auth';
import { useIsOnline } from '@/lib/net';
import { Banner, EmptyState, ErrorState, ForbiddenState, Group, NavBar, OfflineBanner, Screen, SkeletonRow, Text, useTheme, type ErrorLike, type NavBarSlot } from '@/ui';

import { StateFrame } from '../../board/components/StateFrame';
import { isForbiddenError, serverSentence, useGoBack } from '../../board/hooks';
import type { FsmsSettings } from '../schemas';
import { ADMIN_ONLY_TITLE, SETTINGS_ROUTE, useSettingsQuery } from '../hooks';

export const OFFLINE_NOT_SAVED_MESSAGE = "You're offline and this isn't saved on this phone yet. It shows when you are back online.";
export const OFFLINE_SHARED_MESSAGE = "You're offline. This phone is shared, so nothing is kept on it. This shows again when you are back online.";

export interface AdminFrameProps {
  title: string;
  testID: string;
  /** Where Back goes when nothing is under this screen (a link or a push opened it). Default: the settings list. */
  fallback?: string;
  /**
   * The title big, under the bar (the settings list and the reports, as the mockup's root screens), or in the bar from the start
   * (the pages pushed from the list, the mockup's detail screens). Default: big.
   */
  largeTitle?: boolean;
  /** A muted line under the large title ("Food safety · FSMS admin"). */
  subtitle?: string;
  /** A bar action, or an element of the screen's own (a `BarAction`, which keeps the ref a sheet needs to give focus back). */
  trailing?: NavBarSlot;
  onRefresh?: () => void;
  refreshing?: boolean;
  children: React.ReactNode;
}

/**
 * A screen of the settings and the reports: its own bar with a Back button (these routes have no tab bar), the global offline
 * banner, and pull to refresh. Its children are Groups.
 */
export function AdminFrame({ title, testID, fallback = SETTINGS_ROUTE, largeTitle = true, subtitle, trailing, onRefresh, refreshing, children }: AdminFrameProps) {
  const goBack = useGoBack(fallback);
  const online = useIsOnline();
  return (
    <Screen
      testID={`${testID}-screen`}
      onRefresh={onRefresh}
      refreshing={refreshing}
      navBar={
        <NavBar testID={`${testID}-nav`} title={title} subtitle={subtitle} largeTitle={largeTitle} leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} trailing={trailing} />
      }
    >
      {!online ? <OfflineBanner testID={`${testID}-offline-banner`} status="offline" /> : null}
      {children}
    </Screen>
  );
}

/** The whole screen when the person may not be here at all: no way in but Back. */
export function AdminForbidden({ title, sentence, testID, fallback = SETTINGS_ROUTE }: { title: string; sentence?: string | null; testID: string; fallback?: string }) {
  const goBack = useGoBack(fallback);
  return (
    <StateFrame title={title} onBack={goBack} testID={`${testID}-screen`}>
      <ForbiddenState title={sentence ?? undefined} testID={`${testID}-forbidden`} />
    </StateFrame>
  );
}

/** The whole screen for a person who is not an FSMS admin: every settings page answers the same sentence. */
export function SettingsForbidden({ title, testID }: { title: string; testID: string }) {
  return <AdminForbidden title={title} sentence={ADMIN_ONLY_TITLE} testID={testID} />;
}

/** The loading rows: cards with the footprint of what they stand for. */
export const loadingRows = (testID: string, count = 4): React.ReactNode => <SkeletonRow testID={`${testID}-skeleton`} count={count} leading="square" card />;

export interface AdminLoadProps {
  testID: string;
  /** The error of the query, when it failed. */
  error: unknown;
  /** The answer is not on the phone yet. */
  pending: boolean;
  /** The query is waiting: the phone is offline and React Query paused it. */
  paused: boolean;
  /** "Couldn't load the settings": names the thing. */
  errorTitle: string;
  /** The sentence of the forbidden state. Default "FSMS admins only". */
  forbiddenTitle?: string;
  onRetry: () => void;
  retrying: boolean;
  /** The loading rows, with the footprint of what they stand for. */
  skeleton: React.ReactNode;
  /** Each state in a Group of its own (the 16 pt side gutter and the space below), as on a screen. Off inside a sheet, which has its own margins. */
  grouped?: boolean;
  children: React.ReactNode;
}

/**
 * The states of one load (plan section 9.6): an error with Try again, the forbidden state when the server says 403, and the
 * loading rows. Offline, an answer that was loaded stays where it is (the banner says why); with nothing loaded, the screen says
 * so. Each state sits in a Group of its own; what is loaded is placed as the screen wants it.
 *
 * An answer that is already on the phone stays on screen when asking for it again fails (pull to refresh, a notice, the app
 * coming back to the front): a small banner above it says it could not be refreshed, with Try again, and a form under it keeps
 * what was typed. Only a 403 takes a loaded screen away: the person may no longer see it.
 *
 * A refusal is titled with the server's own sentence when it sent one ("You do not work in this outlet"), and with
 * `forbiddenTitle` when it sent none: the sentence says which rule stopped the person, and it is the same one the website shows.
 */
export function AdminLoad({
  testID,
  error,
  pending,
  paused,
  errorTitle,
  forbiddenTitle = ADMIN_ONLY_TITLE,
  onRetry,
  retrying,
  skeleton,
  grouped = true,
  children,
}: AdminLoadProps) {
  const online = useIsOnline();
  const shared = useIsSharedDevice();
  let state: React.ReactNode = null;
  if (error && isForbiddenError(error)) {
    state = <ForbiddenState title={serverSentence(error) ?? forbiddenTitle} testID={`${testID}-forbidden`} />;
  } else if (error && pending) {
    state = <ErrorState testID={`${testID}-error`} error={error as ErrorLike} title={errorTitle} onRetry={onRetry} retrying={retrying} />;
  } else if (pending) {
    if (!online || paused) {
      state = (
        <EmptyState
          testID={`${testID}-offline`}
          icon="cloud-off"
          tone="fill"
          title="No connection"
          message={shared ? OFFLINE_SHARED_MESSAGE : OFFLINE_NOT_SAVED_MESSAGE}
        />
      );
    } else {
      state = skeleton;
    }
  } else {
    // Loaded. When asking again failed, a banner above says the newest answer did not come. The children keep their place in
    // the tree either way (the banner's slot is there, empty, when all is well), so a form under it is not mounted again.
    const banner = error ? (
      <Banner
        testID={`${testID}-stale`}
        tone="warn"
        icon="alert"
        title="Couldn't refresh"
        message="What is on screen may not be the newest."
        action={{ label: 'Try again', onPress: onRetry, loading: retrying }}
      />
    ) : null;
    return (
      <>
        {banner && grouped ? <Group>{banner}</Group> : banner}
        {children}
      </>
    );
  }
  return grouped ? <Group>{state}</Group> : state;
}

export interface SettingsPageFrameProps {
  title: string;
  testID: string;
  /** The server answered 403 to a save: the person is no longer an FSMS admin. */
  forbidden: boolean;
  /** The settings query. */
  query: ReturnType<typeof useSettingsQuery>;
  trailing?: NavBarSlot;
  /** The line under the title that says what the page is for, as the detail screens of the mockup (screen 10). */
  lead?: string;
  /** What the page shows once the settings are on the phone, in Groups of its own. */
  children: (settings: FsmsSettings) => React.ReactNode;
}

/**
 * A page of the settings, pushed from the list: the title in the bar, a lead under it that says what the page is for (the
 * mockup's detail screens, screen 10), the states of the load, and the page's own content built from the loaded settings. It is
 * what every page from Access to Limits is made of; each gives its form and its Save.
 */
export function SettingsPageFrame({ title, testID, forbidden, query, trailing, lead, children }: SettingsPageFrameProps) {
  const { space } = useTheme();
  const settings = query.data?.data ?? null;
  if (forbidden) return <SettingsForbidden title={title} testID={testID} />;
  return (
    <AdminFrame title={title} testID={testID} largeTitle={false} trailing={trailing} onRefresh={() => query.refetch()} refreshing={query.isRefetching}>
      {lead ? (
        <Group>
          <Text role="body" tone="muted" style={{ marginHorizontal: space.xs }}>
            {lead}
          </Text>
        </Group>
      ) : null}
      <AdminLoad
        testID={`${testID}-load`}
        error={query.error}
        pending={settings === null}
        paused={query.fetchStatus === 'paused'}
        errorTitle={`Couldn't load the ${title.toLowerCase()}`}
        onRetry={() => void query.refetch()}
        retrying={query.isRefetching}
        skeleton={loadingRows(`${testID}-load`)}
      >
        {settings ? children(settings) : null}
      </AdminLoad>
    </AdminFrame>
  );
}
