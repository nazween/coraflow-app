import React from 'react';
import { View } from 'react-native';
import type { UseQueryResult } from '@tanstack/react-query';

import { isApiError } from '@/lib/api';
import { useIsOnline } from '@/lib/net';
import { useOutbox } from '@/lib/outbox';
import { EmptyState, ErrorState, ForbiddenState, Group, OfflineBanner, Screen, useTheme, type ErrorLike, type ScreenProps } from '@/ui';

import { leave } from '../navigation';

/** The one test id of the forbidden state on every admin screen. */
export const FORBIDDEN_TEST_ID = 'hk-admin-forbidden';

/**
 * "You don't have access", with the way out. Every admin screen shows it without `hk.admin` (and then asks the server for nothing), and
 * when the server answers 403 because the right was taken away meanwhile. There is no "Try again": asking again will not change the answer.
 */
export function AdminForbidden() {
  return <ForbiddenState testID={FORBIDDEN_TEST_ID} action={{ label: 'Go back', onPress: leave }} />;
}

/** `offlineTestID` names the banner; the screen itself is `testID`. */
export interface AdminScreenProps extends ScreenProps {
  testID?: string;
  offlineTestID?: string;
}

/**
 * The frame of an admin screen that has its answer: the page, the bar, pull to refresh, and, while the phone is offline, the banner.
 * A pushed `/m/...` screen has no global offline banner, so it draws its own; what was read before stays on screen.
 */
export function AdminScreen({ testID = 'hk-admin-screen', offlineTestID = 'hk-admin-offline', navBar, children, ...rest }: AdminScreenProps) {
  const online = useIsOnline();
  const { pending } = useOutbox();
  return (
    <Screen testID={testID} navBar={navBar} {...rest}>
      {!online ? (
        <Group style={{ marginBottom: 0 }}>
          <OfflineBanner testID={offlineTestID} status="offline" pendingCount={pending} />
        </Group>
      ) : null}
      {children}
    </Screen>
  );
}

/** What one read of a board tells the waiting state. */
export interface WaitingQuery {
  isError: boolean;
  error: unknown;
  fetchStatus: string;
  isFetching: boolean;
  refetch: () => unknown;
}

export type WaitingMode = 'loading' | 'offline' | 'error';

/** Which waiting state a read is in: a failure, no connection, or still on its way. */
export function waitingMode(query: WaitingQuery): WaitingMode {
  if (query.isError) return 'error';
  return query.fetchStatus === 'paused' ? 'offline' : 'loading';
}

/**
 * True when the server answered 404: what this screen reads is not there anymore (plan section 5.2: a 404 shows an empty state, never
 * "Try again", because asking again cannot bring it back). It also holds after an answer, so a visit that was reset while its editor
 * was open is not left on screen as if it still existed.
 */
export function isGone(query: WaitingQuery): boolean {
  return isApiError(query.error) && query.error.status === 404;
}

/** What the not-found state says, and its one way out when there is one. */
export interface NotFoundCopy {
  title: string;
  message?: string;
  action?: { label: string; onPress: () => void };
}

/** The card for a 404. `copy` is the screen's own words; without it the sentence is a general one. */
export function BoardNotFound({ testID, copy }: { testID: string; copy?: NotFoundCopy }) {
  return (
    <Group>
      <EmptyState
        testID={`${testID}-not-found`}
        icon="alert"
        tone="sand"
        title={copy?.title ?? 'This is no longer there'}
        message={copy?.message ?? 'It may have been removed. Pull down to read again.'}
        action={copy?.action}
      />
    </Group>
  );
}

/**
 * One of the three things a board shows before its first answer (plan section 9.6): the error with "Try again", the offline card, or the
 * skeleton. A failure after an answer leaves the cached content on screen and says nothing here: the banner of the write or the pull to
 * refresh covers it. A 404 never comes here: `AdminBoard` shows the not-found state for it.
 */
export function BoardWaiting({ query, testID, title, skeleton, mode = waitingMode(query) }: { query: WaitingQuery; testID: string; title: string; skeleton: React.ReactNode; mode?: WaitingMode }) {
  const { space } = useTheme();
  if (mode === 'error') {
    return (
      <View style={{ paddingHorizontal: space.gutter, paddingTop: space.sm }}>
        <ErrorState testID={`${testID}-error`} title={title} error={query.error as ErrorLike} onRetry={() => void query.refetch()} retrying={query.isFetching} />
      </View>
    );
  }
  if (mode === 'offline') {
    return (
      <View style={{ paddingHorizontal: space.gutter, paddingTop: space.sm }}>
        <EmptyState
          testID={`${testID}-offline-empty`}
          icon="cloud-off"
          tone="fill"
          title="You're offline"
          message="This loads as soon as the phone is back online. What you open once stays on the phone."
        />
      </View>
    );
  }
  return (
    <View testID={`${testID}-loading`} style={{ gap: space.md, paddingHorizontal: space.gutter, paddingTop: space.sm }}>
      {skeleton}
    </View>
  );
}

export interface AdminBoardProps<T> {
  /** Names the screen for tests: `hk-admin-rooms`. The screen is `-screen`; the states add `-error`, `-loading`, `-offline-empty`, `-offline` and `-not-found`. */
  testID: string;
  navBar: React.ReactNode;
  /** The capability `hk.admin`. False shows the forbidden state and nothing else. */
  allowed: boolean;
  query: UseQueryResult<T, Error>;
  /** "Couldn't load the rooms board": the headline of the error card. */
  errorTitle: string;
  /**
   * What the person steers the board with: a date stepper, a service switch. It is drawn first, in the same place of the tree, whether
   * or not an answer has arrived. A step starts a new read, and this way it never unmounts the control under the finger.
   */
  controls?: React.ReactNode;
  /** The skeleton while the first answer is on its way, with the footprint of the real content. Not read when `waiting` is given. */
  skeleton?: React.ReactNode;
  /** Draws the waiting body (under the controls) in place of the default one. `mode` says which of the three it is. */
  waiting?: (mode: WaitingMode) => React.ReactNode;
  /**
   * The words of the not-found state, for a screen that reads one thing that can be gone (a 404): its title, a sentence, and when
   * there is somewhere to go, one button. A board without this shows the general sentence and no button.
   */
  notFound?: NotFoundCopy;
  /** Extra room under the content, past the bottom safe area, for a bar that floats over the screen. */
  bottomInset?: number;
  /**
   * Something that floats over the screen (a floating action bar). It is drawn beside the scrolling page, not inside it, so it stays
   * put while the content scrolls.
   */
  overlay?: React.ReactNode;
  children: (data: T) => React.ReactNode;
}

/**
 * The frame every admin board is built on (acceptance 7). It draws, in this order:
 *
 *   no hk.admin, or a 403 from the server   the forbidden state, and nothing else
 *   the controls, when the screen has any   always in the same place
 *   a 404 from the server                   the not-found state (no "Try again": asking again cannot bring it back)
 *   no answer yet                           the error with Try again, the offline card, or the skeleton
 *   an answer                               the content, pull to refresh, and the offline banner when offline
 */
export function AdminBoard<T>({ testID, navBar, allowed, query, errorTitle, controls, skeleton, waiting, notFound, bottomInset, overlay, children }: AdminBoardProps<T>) {
  const { space } = useTheme();
  const refresh = () => query.refetch();
  if (!allowed || (isApiError(query.error) && query.error.status === 403)) {
    return (
      <Screen testID={`${testID}-screen`} navBar={navBar}>
        <AdminForbidden />
      </Screen>
    );
  }
  const data = query.data;
  const body = isGone(query) ? (
    <BoardNotFound testID={testID} copy={notFound} />
  ) : data === undefined ? (
    waiting ? (
      waiting(waitingMode(query))
    ) : (
      <BoardWaiting query={query} testID={testID} title={errorTitle} skeleton={skeleton} />
    )
  ) : (
    children(data)
  );
  return (
    <>
      <AdminScreen
        testID={`${testID}-screen`}
        offlineTestID={`${testID}-offline`}
        navBar={navBar}
        onRefresh={refresh}
        bottomInset={bottomInset}
        contentContainerStyle={{ paddingTop: space.sm }}
      >
        {controls}
        {body}
      </AdminScreen>
      {overlay}
    </>
  );
}

/** The back button of a pushed admin screen: back where the person came from, or Home when a link or a push opened it. */
export const BACK = { icon: 'chev-l', label: 'Back', onPress: leave } as const;
