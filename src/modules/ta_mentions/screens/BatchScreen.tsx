import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { StyleSheet, View } from 'react-native';

import { FactsCard, type Fact } from '@/features/workflow';
import { newIdempotencyKey } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import { useCan } from '@/lib/modules';
import { requireOnline, useIsOnline } from '@/lib/net';
import { Banner, Card, EmptyState, ErrorState, ForbiddenState, Group, NavBar, Row, Screen, Section, Skeleton, SkeletonRow, Text, confirm, toast, useTheme } from '@/ui';

import { deleteBatch } from '../api';
import { forgetBatch, refreshTaMentions, useBatch } from '../hooks';
import { TA_BATCHES, batchEditRoute, useGo, useGoBack } from '../navigation';
import { NOT_YOUR_BATCH_MESSAGE, describeRefusal } from '../refusal';
import { countMentions, peopleMentions, type BatchDetail, type BatchEntry } from '../schemas';
import { answerLost, handledElsewhere, isForbidden, statusOf } from '../useSaveBatch';

export interface BatchScreenProps {
  /** The batch's id, as the route gives it. */
  id: string;
}

const COULD_NOT_LOAD = "Couldn't load the batch";
/** The delete asks first: it cannot be undone. */
const DELETE_QUESTION = 'Delete this batch?';
const DELETE_MESSAGE = 'The batch and its post in the staff feed will be removed. This cannot be undone.';
const DELETED = 'Batch deleted.';
const ALREADY_GONE = 'This batch was already deleted.';
const NEEDS_CONNECTION = 'Needs a connection. Try again when you are back online.';

/** The facts under the month of a batch. Their labels are their keys, so none is given separately. */
function factsOf(batch: BatchDetail): Fact[] {
  return [
    { label: 'Logged by', value: batch.created_by ? batch.created_by.name : 'Unknown' },
    { label: 'Logged on', value: formatDate(batch.created_at, { weekday: true }) },
    { label: 'People', value: String(batch.entries_count) },
    { label: 'Mentions', value: String(batch.total_mentions) },
  ];
}

/** One person of the batch at their position: the position in digits of equal width, the name, and how often. */
function RankedRow({ entry, position }: { entry: BatchEntry; position: number }) {
  const { space } = useTheme();
  const said = [`${position}.`, entry.employee.name, entry.employee.department ?? '', countMentions(entry.count)]
    .filter((part) => part !== '')
    .join(', ');
  return (
    <Row
      testID={`ta-batch-entry-${position}`}
      leading={
        <Text role="title2" tone="lagoon" tabular style={{ width: space.hit, textAlign: 'center' }}>
          {position}
        </Text>
      }
      title={entry.employee.name}
      subtitle={entry.employee.department ?? undefined}
      value={`${entry.count}`}
      accessibilityLabel={said}
      separatorInset={72}
    />
  );
}

/** The detail while the batch is on its way: a header and four rows, where the real ones will be. */
function DetailSkeleton() {
  const { space } = useTheme();
  return (
    <View testID="ta-batch-loading">
      <View style={{ marginHorizontal: space.gutter, marginBottom: space.xxl }}>
        <Card padded>
          <View style={{ gap: space.md }}>
            <Skeleton width={72} height={14} />
            <Skeleton width={220} height={30} />
            <Skeleton width="70%" height={18} />
          </View>
        </Card>
      </View>
      <View style={{ marginHorizontal: space.gutter }}>
        <SkeletonRow count={4} leading="square" card />
      </View>
    </View>
  );
}

/**
 * /m/ta_mentions/batches/[id]: one batch. The month and its period, who logged it and when, and the ranked list of the
 * people guests named, highest count first, each with their position.
 *
 * Edit (the same form as the log form, filled from the batch) and Delete are offered only when the server says the person
 * may change this batch (`can_edit`: its author, or an Admin). Both are online only. The delete asks first, because it
 * cannot be undone and it also removes the post from the staff feed. A 403 from either says "You can only change
 * mentions you posted".
 */
export function BatchScreen({ id }: BatchScreenProps) {
  const { space } = useTheme();
  const go = useGo();
  const goBack = useGoBack(TA_BATCHES);
  const client = useQueryClient();
  const me = useMe();
  const canLog = useCan('ta_mentions.log');
  const online = useIsOnline();
  const batch = useBatch(id, canLog);

  const [refusal, setRefusal] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const running = useRef(false);
  const mounted = useRef(true);
  const deleteRow = useRef<View>(null);
  /** The last delete whose answer did not arrive, with its key: it is sent again under the same one. */
  const pendingDelete = useRef<{ id: string; key: string } | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const frame = (children: ReactNode) => (
    <Screen
      testID="ta-batch-screen"
      navBar={
        <NavBar
          title="Batch"
          largeTitle
          leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
          trailing={batch.data?.can_edit ? { icon: 'pencil', label: 'Edit mentions', onPress: () => go(batchEditRoute(id)) } : undefined}
        />
      }
      onRefresh={() => batch.refetch()}
    >
      {children}
    </Screen>
  );

  /** After the person said yes: online only, and one at a time. */
  const runDelete = async () => {
    const yes = await confirm({ title: DELETE_QUESTION, message: DELETE_MESSAGE, confirmLabel: 'Delete', destructive: true, opener: deleteRow });
    if (!yes || running.current) return;
    running.current = true;
    setDeleting(true);
    setRefusal(null);
    let gone = false;
    try {
      const key = pendingDelete.current?.id === id ? pendingDelete.current.key : newIdempotencyKey();
      pendingDelete.current = { id, key };
      await deleteBatch(id, key);
      gone = true;
      toast({ message: DELETED });
    } catch (caught) {
      if (statusOf(caught) === 404) {
        // Somebody else removed it first, so there is nothing left to show.
        gone = true;
        toast({ message: ALREADY_GONE });
      } else if (mounted.current) {
        // The server answered, so the next try is a new one. A lost answer keeps the key.
        if (!answerLost(caught)) pendingDelete.current = null;
        if (!handledElsewhere(caught)) setRefusal(describeRefusal(caught, { forbidden: NOT_YOUR_BATCH_MESSAGE }).message);
      }
    } finally {
      pendingDelete.current = gone ? null : pendingDelete.current;
      running.current = false;
      if (mounted.current) setDeleting(false);
    }
    if (!gone) return;
    forgetBatch(client, id);
    refreshTaMentions(client);
    // Only while this screen is still on top. When the person left it meanwhile (Back is not held while the delete is on
    // its way), going back now would take one more screen away.
    if (mounted.current) goBack();
  };

  const data = batch.data;
  const failure = batch.error;
  // The right to log is needed to read a batch. Somebody without it is not asked for at all, and a refusal of the server
  // is final, even over a copy that was saved on the phone.
  if ((me !== null && !canLog) || isForbidden(failure)) {
    return frame(
      <Group>
        <ForbiddenState testID="ta-batch-forbidden" />
      </Group>,
    );
  }
  if (data === undefined) {
    if (statusOf(failure) === 404) {
      return frame(
        <Group>
          <EmptyState
            testID="ta-batch-not-found"
            title="We can't find that batch"
            message="It may have been deleted."
            icon="starbubble"
            tone="sand"
            action={{ label: 'Back', onPress: goBack }}
          />
        </Group>,
      );
    }
    if (failure) {
      return frame(
        <Group>
          <ErrorState testID="ta-batch-error" title={COULD_NOT_LOAD} error={failure} onRetry={() => void batch.refetch()} retrying={batch.isRefetching} />
        </Group>,
      );
    }
    // Offline with nothing saved: the query waits for the connection, and a skeleton that never ends would say nothing.
    if (!online) {
      return frame(
        <Group>
          <ErrorState testID="ta-batch-offline" title={COULD_NOT_LOAD} error={{ code: 'network' }} onRetry={() => void batch.refetch()} />
        </Group>,
      );
    }
    return frame(<DetailSkeleton />);
  }

  return frame(
    <View>
      {!online ? (
        <View style={{ marginHorizontal: space.gutter, marginBottom: space.md }}>
          <Banner tone="warn" icon="cloud-off" title="Offline" message="You can still read this batch." testID="ta-batch-offline-note" />
        </View>
      ) : null}

      <View style={{ marginHorizontal: space.gutter, marginBottom: space.xxl }}>
        <Card padded testID="ta-batch-head">
          <Text role="caption" tone="muted" style={styles.overline}>
            Batch
          </Text>
          <Text role="title" tone="lagoon" accessibilityRole="header">
            {data.month_label}
          </Text>
          <Text role="body" tone="muted">
            {data.period_label ?? 'No period label'}
          </Text>
        </Card>
      </View>

      <FactsCard facts={factsOf(data)} testID="ta-batch-facts" />

      <View style={{ marginHorizontal: space.gutter }}>
        <Section title="Ranking" aside={peopleMentions(data.entries_count, data.total_mentions)} />
        <Card>
          {data.entries.length === 0 ? (
            <Text role="subhead" tone="muted" style={styles.empty}>
              Nobody is on this batch.
            </Text>
          ) : (
            data.entries.map((entry, index) => <RankedRow key={entry.employee.id} entry={entry} position={index + 1} />)
          )}
        </Card>
        <Text role="caption" tone="muted" style={styles.foot}>
          Sorted by mentions, highest first.
        </Text>
      </View>

      {data.can_edit ? (
        <View style={{ marginHorizontal: space.gutter, marginTop: space.xxl, gap: space.sm }}>
          {refusal ? <Banner tone="danger" title={refusal} testID="ta-batch-refusal" /> : null}
          <Card>
            <View ref={deleteRow} collapsable={false}>
              <Row
                testID="ta-batch-delete"
                icon="slash"
                title="Delete batch"
                subtitle="Removes the batch and its post in the staff feed."
                destructive
                disabled={deleting || !online}
                onPress={() => requireOnline(runDelete, { toast, message: NEEDS_CONNECTION })}
              />
            </View>
          </Card>
          <Text role="caption" tone="muted" style={styles.foot}>
            {online ? 'This cannot be undone.' : 'Connect to delete this batch.'}
          </Text>
        </View>
      ) : null}
    </View>,
  );
}

const styles = StyleSheet.create({
  overline: { textTransform: 'uppercase', letterSpacing: 0.65, marginBottom: 4 },
  empty: { paddingHorizontal: 16, paddingVertical: 20 },
  foot: { marginHorizontal: 4 },
});
