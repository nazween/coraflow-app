import React, { useMemo } from 'react';

import { useIsOnline } from '@/lib/net';
import {
  Banner,
  ErrorState,
  ForbiddenState,
  Group,
  NavBar,
  Screen,
  SkeletonRow,
  type ErrorLike,
} from '@/ui';

import { FlagHeadersProvider, teamIndex, useFlagHeaders, useGoBack, type FlagHeaders, type LeagueState, type TeamIndex } from '../../shared';
import { useAdminState } from '../hooks';

/** What a screen of the editor gets once the league is loaded and the person may edit it. */
export interface AdminView {
  state: LeagueState;
  teams: TeamIndex;
  /**
   * The headers a flag request needs. A sheet is drawn by the SheetHost, outside this frame, so a sheet hands them to its own
   * `TeamBadge`s (`headers`). `null` until they are known.
   */
  headers: FlagHeaders;
  online: boolean;
}

export interface AdminFrameProps {
  testID: string;
  title: string;
  /** The big title and its line, for the menu. The detail screens use the small title. */
  largeTitle?: boolean;
  subtitle?: string;
  /** Where Back goes when nothing is under this screen (a link or a push opened it). */
  backTo: string;
  /**
   * What else a pull to refresh reads, besides the league state: the Log screen reads its change log again. The spinner waits
   * for both.
   */
  alsoRefresh?: () => Promise<unknown>;
  children: (view: AdminView) => React.ReactNode;
}

/**
 * The frame of every editor screen: the screen with its bar and Back button, the league state, and the states around it.
 *
 *  - not an editor (the state says `can_edit` is false, or the server answered 403): the "no access" state, and no control;
 *  - the first read is running: a skeleton; it failed: "Try again"; no connection and nothing saved: the same, in words;
 *  - ready: an offline note while there is no connection, a note when a refresh failed, and then the screen's own content.
 *
 * Pull to refresh reads the league again, and what `alsoRefresh` reads. Every write of the editor needs a connection, so
 * each screen disables its controls while `online` is false.
 */
export function AdminFrame({ testID, title, largeTitle = false, subtitle, backTo, alsoRefresh, children }: AdminFrameProps) {
  const online = useIsOnline();
  const goBack = useGoBack(backTo);
  const { query, state, forbidden } = useAdminState();
  const teams = useMemo<TeamIndex>(() => (state ? teamIndex(state) : new Map()), [state]);

  const navBar = (
    <NavBar
      testID={`${testID}-nav`}
      title={title}
      largeTitle={largeTitle}
      subtitle={subtitle}
      leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
    />
  );

  let body: React.ReactNode;
  if (forbidden) {
    body = (
      <Group>
        <ForbiddenState
          testID="league-admin-forbidden"
          title="You can't change the league"
          message="Only the people the league has approved can edit it. Ask the league organisers if you should be one of them."
          action={{ label: 'Go back', onPress: goBack }}
        />
      </Group>
    );
  } else if (state === undefined && query.isError) {
    body = (
      <Group>
        <ErrorState
          testID="league-admin-error"
          title="Couldn't load the league"
          error={query.error as ErrorLike}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      </Group>
    );
  } else if (state === undefined && query.fetchStatus === 'paused') {
    // Offline with nothing saved: the query waits for a connection, so say so instead of a skeleton that never ends.
    body = (
      <Group>
        <ErrorState
          testID="league-admin-offline-empty"
          title="Couldn't load the league"
          error={{ code: 'network', status: 0 }}
          onRetry={() => void query.refetch()}
          retrying={false}
        />
      </Group>
    );
  } else if (state === undefined) {
    body = (
      <Group>
        <SkeletonRow testID="league-admin-skeleton" count={4} leading="square" lines={2} card />
      </Group>
    );
  } else {
    const refreshFailed = query.isError && online;
    body = (
      <>
        {!online ? (
          <Group>
            <Banner
              testID="league-admin-offline"
              tone="warn"
              icon="cloud-off"
              title="Offline · the league can't be changed"
              message="You can still read what is saved."
            />
          </Group>
        ) : null}
        {refreshFailed ? (
          <Group>
            <Banner
              testID="league-admin-refresh-failed"
              tone="warn"
              title="Couldn't refresh the league"
              message="You are seeing the last saved state."
              action={{ label: 'Try again', onPress: () => void query.refetch() }}
            />
          </Group>
        ) : null}
        <Ready state={state} teams={teams} online={online}>
          {children}
        </Ready>
      </>
    );
  }

  return (
    <Screen testID={testID} navBar={navBar} onRefresh={forbidden ? undefined : () => Promise.all([query.refetch(), alsoRefresh?.()])}>
      <FlagHeadersProvider>{body}</FlagHeadersProvider>
    </Screen>
  );
}

/** Reads the flag headers from the provider above and hands the screen its view. */
function Ready({
  state,
  teams,
  online,
  children,
}: {
  state: LeagueState;
  teams: TeamIndex;
  online: boolean;
  children: (view: AdminView) => React.ReactNode;
}) {
  const headers = useFlagHeaders();
  return <>{children({ state, teams, headers, online })}</>;
}
