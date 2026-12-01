import React, { useMemo } from 'react';
import { View } from 'react-native';

import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { useApiQuery } from '@/lib/query';
import {
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  NavBar,
  OfflineBanner,
  Screen,
  SkeletonRow,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { fetchTrail } from '../api';
import { TrailRow } from '../components/TrailRow';
import { isForbiddenError, isNotFoundError, useBlockScreenCapture, useGoBack } from '../hooks';
import { trailKey } from '../keys';
import type { TrailEntry } from '../schemas';
import { TRAIL_LIMIT, orderTrail, trailSubject, trailTypeLabel } from '../trail';

/** Where Back goes when nothing is under this screen (a link or a push opened it): the Home tab. */
const HOME = '/(tabs)/home';

export interface TrailScreenProps {
  /** The route's `[type]`: `trip`, `event` or `attendance_sheet`. Anything else shows the "not found" state. */
  type: string | undefined;
  /** The route's `[id]`: the subject's own number. */
  id: string | undefined;
}

/**
 * `/m/activity_log/trail/<type>/<id>` (LOG-03): who did what to one trip, event or attendance sheet, as a timeline. Each line
 * shows the trail's own time text (`at_label`) and the sentence; the entries come newest first and are ordered by `at`,
 * which may be missing on a line.
 *
 * It is reached by route only (decision D22) and needs `activity_log.trail`, which only the Admin role holds. Without it, or
 * when the server answers 403, the screen says so. A type other than the three, a number that is not a plain number, and a
 * 404 all show "not found". A subject with no entries yet shows an empty state. It blocks screenshots and keeps its
 * answer off the disk.
 */
export function TrailScreen({ type, id }: TrailScreenProps) {
  useBlockScreenCapture();
  const { space } = useTheme();
  const allowed = useCan('activity_log.trail');
  const online = useIsOnline();
  const goBack = useGoBack(HOME);
  const subject = trailSubject(type, id);

  const query = useApiQuery<TrailEntry[]>(
    trailKey(type ?? '', id ?? ''),
    ({ signal }) => (subject ? fetchTrail(subject, signal).then((entries) => ({ data: entries })) : Promise.reject(new Error('No such trail'))),
    { persist: false, enabled: allowed && subject !== null },
  );

  const entries = query.data?.data;
  const ordered = useMemo(() => (entries === undefined ? undefined : orderTrail(entries)), [entries]);

  const forbidden = !allowed || (entries === undefined && query.isError && isForbiddenError(query.error));
  const notFound = subject === null || (entries === undefined && query.isError && isNotFoundError(query.error));
  const leading = { icon: 'chev-l', label: 'Back', onPress: goBack } as const;

  const navBar = (
    <NavBar
      testID="trail-nav"
      title="Activity trail"
      largeTitle
      subtitle={subject ? `${trailTypeLabel(subject.type)} ${subject.id}` : undefined}
      leading={leading}
    />
  );

  let body: React.ReactNode;
  if (forbidden) {
    // The server checks the permission before it looks at the subject, so a person without it never learns whether it exists.
    body = <ForbiddenState testID="trail-forbidden" />;
  } else if (notFound) {
    body = (
      <EmptyState
        testID="trail-not-found"
        icon="search"
        tone="fill"
        title="We can't find that"
        message="There is no trail for this. It must be a trip, an event or an attendance sheet."
        action={{ label: 'Go back', onPress: goBack }}
      />
    );
  } else if (ordered === undefined && query.isError) {
    body = (
      <ErrorState
        testID="trail-error"
        title="Couldn't load the activity trail"
        error={query.error as ErrorLike}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  } else if (ordered === undefined && query.fetchStatus === 'paused') {
    // Offline with nothing saved: the query waits for a connection, so say so instead of a skeleton that never ends.
    body = (
      <ErrorState
        testID="trail-offline-empty"
        title="Couldn't load the activity trail"
        error={{ code: 'network', status: 0 }}
        onRetry={() => void query.refetch()}
        retrying={false}
      />
    );
  } else if (ordered === undefined) {
    body = <SkeletonRow testID="trail-skeleton" count={5} leading="none" lines={2} card />;
  } else if (ordered.length === 0) {
    body = (
      <EmptyState
        testID="trail-empty"
        icon="history"
        tone="fill"
        title="No activity yet"
        message="Nothing has been recorded for this yet."
      />
    );
  } else {
    body = (
      <Card testID="trail-list" padded>
        {ordered.map((entry, index) => (
          <TrailRow
            key={`${index}-${entry.at ?? entry.at_label}`}
            testID={`trail-row-${index}`}
            entry={entry}
            first={index === 0}
            last={index === ordered.length - 1}
          />
        ))}
      </Card>
    );
  }

  const footer =
    ordered !== undefined && ordered.length >= TRAIL_LIMIT && !forbidden && !notFound
      ? `Showing the latest ${TRAIL_LIMIT} entries.`
      : undefined;
  const showOffline = !online && !forbidden && !notFound;

  return (
    <Screen testID="trail-screen" navBar={navBar} onRefresh={forbidden || notFound ? undefined : () => query.refetch()}>
      <Group footer={footer}>
        <View style={{ gap: space.md }}>
          {showOffline ? <OfflineBanner status="offline" /> : null}
          {body}
        </View>
      </Group>
    </Screen>
  );
}
