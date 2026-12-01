import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import type { QueryObserverResult } from '@tanstack/react-query';

import { nextCursorOf, type ApiInfiniteData } from '@/lib/query';
import {
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Icon,
  LinkButton,
  Section,
  SkeletonRow,
  Spinner,
  Text,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { groupNotifications } from '../grouping';
import { useNotificationActions } from '../hooks/useNotificationActions';
import { useLoadMore, useNotifications } from '../hooks/useNotifications';
import { useNow } from '../hooks/useNow';
import type { NotificationItem, NotificationPageMeta } from '../schemas';
import { InboxHostContext } from '../screens/InboxHost';
import { NotificationRow } from './NotificationRow';

/** How long a row a push pointed at stays highlighted. */
export const HIGHLIGHT_MS = 2400;
/** How many pages are loaded at most while looking for the row a push pointed at (25 a page). */
export const HIGHLIGHT_MAX_PAGES = 8;

export const EMPTY_TITLE = "You're all caught up";
export const EMPTY_MESSAGE = 'New notifications will show up here.';
export const ERROR_TITLE = "Couldn't load notifications";
export const SWIPE_HINT = 'Swipe left to mark read, right to open.';

/** What the error card is told when the phone is offline and nothing is saved: "Check your connection and try again." */
const OFFLINE: ErrorLike = { code: 'network' };

/** What a finished read of the list tells the search: the rows loaded so far, and whether it failed. */
type Settled = Pick<QueryObserverResult<ApiInfiniteData<NotificationItem, NotificationPageMeta>, Error>, 'data' | 'isError'>;

export interface NotificationsSectionProps {
  /** The notification to scroll to and highlight once. Left out, the Inbox screen's choice is used (`InboxHostContext`). */
  highlightId?: number | null;
}

/**
 * The Notifications section of the Inbox (NOTIF-01 to NOTIF-04): the person's notifications under Today, Yesterday and
 * Earlier (Maldives days), each a swipeable row. The Inbox screen draws the section's title and count; this draws the rows.
 *
 * States (plan 9.6): a skeleton with the real row footprint while the first page loads; "You're all caught up" for an empty
 * list; an error with "Try again"; the saved first page while the phone is offline (the app's one banner says so); "no access"
 * for a 403. More rows load when the end of the screen comes near, or from "Show earlier".
 *
 * A push that carried a notification id but no route sends the person here with `highlightId`: the list is asked again if it
 * does not hold that row yet, pages on until it does, scrolls it into view and highlights it once.
 */
export function NotificationsSection({ highlightId: highlightProp }: NotificationsSectionProps) {
  const host = useContext(InboxHostContext);
  const highlightId = highlightProp !== undefined ? highlightProp : host.highlightId;
  const { color, space } = useTheme();

  const list = useNotifications();
  const { query, items } = list;
  const actions = useNotificationActions();
  const now = useNow();
  const groups = useMemo(() => groupNotifications(items, now), [items, now]);
  const loadMore = useLoadMore(query);

  // The end of the screen came near: the next page.
  const { onNearEnd } = host;
  useEffect(() => onNearEnd(loadMore), [onNearEnd, loadMore]);

  // --- The row a push pointed at ------------------------------------------------------------------------------------

  const [expired, setExpired] = useState<number | null>(null);
  const searched = useRef<number | null>(null);
  const rowRef = useRef<View>(null);
  const { hasData, forbidden } = list;
  const { refetch, fetchNextPage, hasNextPage } = query;

  // The search reads the latest rows and functions when it runs, not the ones of the render that started it.
  const latest = useRef({ items, refetch, fetchNextPage });
  useEffect(() => {
    latest.current = { items, refetch, fetchNextPage };
  });

  // Look for the row: the saved list may be older than the push, so ask once, then page on until the row is found or the pages
  // run out (at most a few: the history is not loaded for one row). Each step waits for the one before it, so the search does not
  // depend on how the screen happens to re-render in between.
  useEffect(() => {
    if (highlightId === null || highlightId === undefined || !hasData || forbidden || searched.current === highlightId) return;
    searched.current = highlightId;
    if (latest.current.items.some((item) => item.id === highlightId)) return;
    let cancelled = false;
    void (async () => {
      let answer: Settled = await latest.current.refetch();
      const found = () => answer.data?.items.some((item) => item.id === highlightId) === true;
      const more = () => nextCursorOf(answer.data?.pages[answer.data.pages.length - 1]?.meta) !== undefined;
      while (!cancelled && !answer.isError && !found() && more() && (answer.data?.pages.length ?? 0) < HIGHLIGHT_MAX_PAGES) {
        answer = await latest.current.fetchNextPage();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [highlightId, hasData, forbidden]);

  // The row is highlighted while it is in the list and its time has not run out: once for each id. A different id later (another
  // push) is highlighted again; the same one is not, because `expired` remembers it.
  const present = highlightId !== null && highlightId !== undefined && items.some((item) => item.id === highlightId);
  const active = present && expired !== highlightId ? highlightId : null;
  const { revealElement } = host;
  useEffect(() => {
    if (active === null) return;
    revealElement(rowRef.current);
    const timer = setTimeout(() => setExpired(active), HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [active, revealElement]);

  // --- What to draw ----------------------------------------------------------------------------------------------------

  if (forbidden) return <ForbiddenState testID="notifications-forbidden" />;

  if (!hasData) {
    if (query.isError) {
      return (
        <ErrorState
          testID="notifications-error"
          title={ERROR_TITLE}
          error={query.error as ErrorLike}
          onRetry={() => void refetch()}
          retrying={query.isRefetching}
        />
      );
    }
    if (query.fetchStatus === 'paused') {
      // Offline with nothing saved: the read waits for the connection, so say so instead of a skeleton that never ends.
      return <ErrorState testID="notifications-offline" title={ERROR_TITLE} error={OFFLINE} onRetry={() => void refetch()} retrying={false} />;
    }
    return <SkeletonRow testID="notifications-skeleton" count={5} leading="square" card />;
  }

  if (items.length === 0) {
    return <EmptyState testID="notifications-empty" title={EMPTY_TITLE} message={EMPTY_MESSAGE} />;
  }

  const footer = query.isFetchingNextPage ? (
    <View
      testID="notifications-more"
      accessible
      accessibilityLabel="Loading more"
      accessibilityState={{ busy: true }}
      style={{ alignItems: 'center', paddingVertical: space.lg }}
    >
      <Spinner size={20} color={color.muted} />
    </View>
  ) : query.isFetchNextPageError ? (
    <View testID="notifications-more-error" style={{ alignItems: 'center', paddingVertical: space.md }}>
      <Text role="caption" tone="muted">
        Couldn&apos;t load more.
      </Text>
      <LinkButton label="Try again" size="sm" onPress={() => void fetchNextPage()} />
    </View>
  ) : hasNextPage ? (
    <View style={{ alignItems: 'center' }}>
      <LinkButton testID="notifications-show-earlier" label="Show earlier" size="sm" onPress={loadMore} />
    </View>
  ) : null;

  return (
    <View testID="notifications-list">
      {groups.map((group) => (
        <Section key={group.key} title={group.title} variant="small" style={{ marginBottom: space.lg }}>
          <Card>
            {group.items.map((item) => (
              <NotificationRow
                key={item.id}
                ref={item.id === highlightId ? rowRef : undefined}
                item={item}
                now={now}
                highlighted={item.id === active}
                onOpen={actions.open}
                onMarkRead={actions.markRead}
              />
            ))}
          </Card>
        </Section>
      ))}
      {footer}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, marginHorizontal: space.xl }}>
        <Icon name="info" size={16} color={color.muted} />
        <Text role="caption" tone="muted" style={{ flexShrink: 1, textAlign: 'center' }}>
          {SWIPE_HINT}
        </Text>
      </View>
    </View>
  );
}
