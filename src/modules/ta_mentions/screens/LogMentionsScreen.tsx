import React, { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { type StaffSearch } from '@/features/opskit';
import { useMe } from '@/lib/auth';
import { useCan } from '@/lib/modules';
import { requireOnline, useIsOnline } from '@/lib/net';
import {
  Card,
  ErrorState,
  ForbiddenState,
  Group,
  Icon,
  NavBar,
  Screen,
  Section,
  Skeleton,
  SkeletonRow,
  Text,
  toast,
  useTheme,
} from '@/ui';

import { createBatch, fetchEmployees } from '../api';
import { BatchRow } from '../components/BatchRow';
import { BatchForm } from '../components/BatchForm';
import { useLog } from '../hooks';
import { TA_BATCHES, TA_MINE, batchRoute, useGo, useGoBack } from '../navigation';
import { type BatchDetail, type BatchFormOutput, type BatchFormValues } from '../schemas';
import { isForbidden, useSaveBatch } from '../useSaveBatch';

/** What the form says above Save: a new batch is not only saved, it is posted to the staff feed. */
const NOTE = 'Saving posts this list to the staff feed and tells all staff.';
const POSTED = 'Posted to the staff feed.';
const OFFLINE_TITLE = "Offline · mentions can't be logged";
const OFFLINE_MESSAGE = 'Adding people and saving need a connection.';
const COULD_NOT_LOAD = "Couldn't load the log form";
const NEEDS_CONNECTION = 'Needs a connection. Try again when you are back online.';

/** A new batch starts on the month the server gives, with no label and nobody on the list. */
function blankForm(month: string): BatchFormValues {
  return { month, period_label: '', entries: [] };
}

/**
 * /m/ta_mentions: Log mentions. The month (it starts on the server's default month), an optional period label, and the
 * people guests named with how often, added through the staff picker. Save posts the batch, says that it was posted to
 * the staff feed, and opens it. Under the form are the five newest batches.
 *
 * Only people with the right to log see this screen: anybody else is sent to My mentions at once. Logging is online
 * only, because a new batch posts to the staff feed, so there is no outbox: without a connection Save and Add person are
 * switched off and the banner says why.
 */
export function LogMentionsScreen() {
  const { color, space } = useTheme();
  const router = useRouter();
  const go = useGo();
  const goBack = useGoBack();
  const canLog = useCan('ta_mentions.log');
  const me = useMe();
  const online = useIsOnline();
  const log = useLog(canLog);

  // What a person may do is read before anything is asked for, so nobody is sent away by mistake while it is not known.
  useEffect(() => {
    if (me !== null && !canLog) router.replace(TA_MINE as never);
  }, [me, canLog, router]);

  const search = useCallback<StaffSearch>((query, signal) => fetchEmployees(query, signal), []);

  // The form is mounted fresh for every batch: after a save it starts empty again.
  const [round, setRound] = useState(0);
  const { save, busy, refusal, clearRefusal } = useSaveBatch({
    onSaved: (batch: BatchDetail) => {
      toast({ message: POSTED });
      setRound((count) => count + 1);
      router.replace(batchRoute(batch.id) as never);
    },
  });

  const frame = (children: ReactNode) => (
    <Screen
      testID="ta-log-screen"
      navBar={
        <NavBar
          title="Log mentions"
          largeTitle
          subtitle="From TripAdvisor guest reviews"
          leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
          trailing={{ icon: 'starbubble', label: 'My mentions', onPress: () => go(TA_MINE) }}
        />
      }
      onRefresh={() => log.refetch()}
    >
      {children}
    </Screen>
  );

  const failure = log.error;

  // The person may have lost the right since the launcher was drawn: the server's word is final, even over a copy of the
  // form's answer that was saved on the phone.
  if (isForbidden(failure)) {
    return frame(
      <Group>
        <ForbiddenState testID="ta-log-forbidden" />
      </Group>,
    );
  }
  if (log.data === undefined) {
    if (failure) {
      return frame(
        <Group>
          <ErrorState testID="ta-log-error" title={COULD_NOT_LOAD} error={failure} onRetry={() => void log.refetch()} retrying={log.isRefetching} />
        </Group>,
      );
    }
    // Offline with nothing saved: the query waits for the connection, and a skeleton that never ends would say nothing.
    if (!online) {
      return frame(
        <Group>
          <ErrorState testID="ta-log-offline" title={COULD_NOT_LOAD} error={{ code: 'network' }} onRetry={() => void log.refetch()} />
        </Group>,
      );
    }
    return frame(
      <View testID="ta-log-loading">
        <View style={{ marginHorizontal: space.gutter, marginBottom: space.xxl }}>
          <Card padded>
            <View style={{ gap: space.md }}>
              <Skeleton width={220} height={28} radius={8} style={{ alignSelf: 'center' }} />
              <Skeleton height={58} radius={16} />
            </View>
          </Card>
        </View>
        <View style={{ marginHorizontal: space.gutter }}>
          <SkeletonRow count={3} leading="circle" card />
        </View>
      </View>,
    );
  }
  const recent = log.data.recent;

  return frame(
    <View style={{ gap: space.xxl }}>
      <BatchForm
        key={round}
        initial={blankForm(log.data.default_month)}
        search={search}
        online={online}
        busy={busy}
        refusal={refusal}
        note={
          <View accessible style={[styles.note, { columnGap: space.sm }]}>
            <Icon name="comment" size={18} color={color.skyInk} />
            <Text role="subhead" tone="muted" style={styles.noteText}>
              {NOTE}
            </Text>
          </View>
        }
        submitLabel="Save"
        submitSpoken="Save & post to feed"
        peopleTitle="People guests named"
        offlineTitle={OFFLINE_TITLE}
        offlineMessage={OFFLINE_MESSAGE}
        onChange={clearRefusal}
        onSubmit={(values: BatchFormOutput) => {
          // The button is switched off without a connection; this asks again at the moment of the press.
          requireOnline(() => void save((body, key) => createBatch(body, key), values), { toast, message: NEEDS_CONNECTION });
        }}
      />

      <View style={{ marginHorizontal: space.gutter }}>
        <Section title="Recent batches" action={{ label: 'Batches', icon: 'history', onPress: () => go(TA_BATCHES) }} />
        <Card>
          {recent.length === 0 ? (
            <View style={{ paddingHorizontal: space.gutter, paddingVertical: space.xl }} testID="ta-log-recent-empty">
              <Text role="subhead" tone="muted">
                No batches yet. The ones you log will appear here.
              </Text>
            </View>
          ) : (
            recent.map((batch) => (
              <BatchRow key={batch.id} bare batch={batch} testID={`ta-log-recent-${batch.id}`} onPress={(opened) => go(batchRoute(opened.id))} />
            ))
          )}
        </Card>
      </View>
    </View>,
  );
}

const styles = StyleSheet.create({
  note: { flexDirection: 'row', alignItems: 'flex-start' },
  noteText: { flex: 1, minWidth: 0 },
});
