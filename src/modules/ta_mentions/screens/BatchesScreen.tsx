import type { ReactNode } from 'react';

import { CursorList } from '@/features/workflow';
import { useMe } from '@/lib/auth';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { ErrorState, ForbiddenState, Group, NavBar, OfflineBanner, Screen } from '@/ui';

import { fetchBatchPage, pageOf } from '../api';
import { BatchRow } from '../components/BatchRow';
import { useBatches } from '../hooks';
import { taKeys } from '../keys';
import { TA_HOME, batchRoute, useGo, useGoBack } from '../navigation';
import type { BatchSummary } from '../schemas';

const COULD_NOT_LOAD = "Couldn't load the batches";

/**
 * /m/ta_mentions/batches: every batch that was logged, 20 a page, newest first. A row shows the month, the period label,
 * who logged it and how many people and mentions it holds, and opens the batch.
 *
 * The list kit draws every state of plan 9.6: skeleton rows, the empty list, "Try again", the forbidden state when the
 * server refuses (the right to log was needed), and pull to refresh. Offline, the rows that are saved stay on screen and
 * the banner says so. Without a connection and without saved rows, the screen says so itself and offers "Try again": the
 * read waits for the connection, and a skeleton that never ends would say nothing.
 */
export function BatchesScreen() {
  const go = useGo();
  // Back goes to where the list was opened from; with nothing under it (the website's link), to the log form.
  const goBack = useGoBack(TA_HOME);
  const me = useMe();
  const canLog = useCan('ta_mentions.log');
  const online = useIsOnline();
  // The same read the list makes (one query, by its key), to know what the list has before it draws.
  const list = useBatches(canLog);

  const navBar = <NavBar title="Batches" largeTitle subtitle="Every batch that was logged" leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />;
  const frame = (children: ReactNode) => (
    <Screen testID="ta-batches-screen" navBar={navBar}>
      {children}
    </Screen>
  );

  // The right to log is needed to read the batches. Somebody without it is not asked for at all.
  if (me !== null && !canLog) {
    return frame(
      <Group>
        <ForbiddenState testID="ta-batches-list-forbidden" />
      </Group>,
    );
  }
  if (!online && list.data === undefined && !list.isError) {
    return frame(
      <Group>
        <ErrorState testID="ta-batches-offline" title={COULD_NOT_LOAD} error={{ code: 'network' }} onRetry={() => void list.refetch()} />
      </Group>,
    );
  }

  return (
    <Screen testID="ta-batches-screen" scroll="list" navBar={navBar}>
      <CursorList<BatchSummary>
        testID="ta-batches-list"
        queryKey={taKeys.custom('batches')}
        fetchPage={(cursor, signal) => fetchBatchPage(pageOf(cursor), signal)}
        renderItem={({ item }) => (
          <BatchRow batch={item} testID={`ta-batches-row-${item.id}`} onPress={(batch) => go(batchRoute(batch.id))} />
        )}
        keyExtractor={(batch) => String(batch.id)}
        skeletonCount={5}
        // The rows carry the kit's rounded square of a row icon.
        skeletonLeading="square"
        empty={{ title: 'No batches yet', message: 'The batches that are logged will appear here.', icon: 'starbubble' }}
        errorTitle={COULD_NOT_LOAD}
        // The list waits until it is known whether the person may log.
        queryOptions={{ enabled: canLog }}
        header={!online ? <OfflineBanner testID="ta-batches-offline-note" status="offline" /> : null}
      />
    </Screen>
  );
}
