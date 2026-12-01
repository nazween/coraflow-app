import React, { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { type StaffSearch } from '@/features/opskit';
import { useMe } from '@/lib/auth';
import { useCan } from '@/lib/modules';
import { requireOnline, useIsOnline } from '@/lib/net';
import { EmptyState, ErrorState, ForbiddenState, Group, Icon, NavBar, Screen, SkeletonRow, Text, toast, useTheme } from '@/ui';

import { fetchEmployees, updateBatch } from '../api';
import { BatchForm } from '../components/BatchForm';
import { useBatch, type UseBatchOptions } from '../hooks';
import { batchRoute, useGoBack } from '../navigation';
import { NOT_YOUR_BATCH_MESSAGE } from '../refusal';
import { formValuesOf, type BatchDetail, type BatchFormOutput, type BatchFormValues } from '../schemas';
import { isForbidden, statusOf, useSaveBatch } from '../useSaveBatch';

export interface EditBatchScreenProps {
  /** The batch's id, as the route gives it. */
  id: string;
}

const COULD_NOT_LOAD = "Couldn't load the batch";
const SAVED = 'Changes saved.';
/** What the form says above Save: the batch's own post in the staff feed is changed in place, and nobody is told again. */
const NOTE = 'Saving changes the post in the staff feed. Staff are not told again.';
const OFFLINE_TITLE = "Offline · changes can't be saved";
const OFFLINE_MESSAGE = 'You can still change the list. Save needs a connection.';
const NEEDS_CONNECTION = 'Needs a connection. Try again when you are back online.';
/** Why somebody who may log still cannot change this batch. */
const NOT_YOURS_BECAUSE = 'Only the person who logged a batch, or an Admin, can change it.';

/** The people of the picker, through the module's own call. */
const searchPeople: StaffSearch = (query, signal) => fetchEmployees(query, signal);

/** The read of the batch is asked for again whenever this screen opens (see `EditBatchScreen`). */
const ALWAYS_REFETCH: UseBatchOptions = { alwaysRefetch: true };

/** The form while the batch is on its way: where the month, the label and the rows will be. */
function FormSkeleton() {
  const { space } = useTheme();
  return (
    <View testID="ta-edit-loading">
      <SkeletonRow count={2} lines={1} leading="none" card />
      <View style={{ height: space.sm }} />
      <SkeletonRow count={4} leading="circle" card />
    </View>
  );
}

/**
 * /m/ta_mentions/batches/[id]/edit: the log form, filled from the batch. Saving sends the whole form and replaces the
 * batch's month, label and people.
 *
 * The form starts only from the batch as the server answers it now (never from a copy kept on the phone, which may be
 * older than a change made on the website), so until this screen's own read has come back the skeleton shows, or, without
 * a connection, the offline state. Only the author of a batch or an Admin may edit (`can_edit`), and it is online only. A
 * 403 says "You can only change mentions you posted".
 */
export function EditBatchScreen({ id }: EditBatchScreenProps) {
  const { color, space } = useTheme();
  const goBack = useGoBack(batchRoute(id));
  const me = useMe();
  const canLog = useCan('ta_mentions.log');
  const online = useIsOnline();
  const batch = useBatch(id, canLog, ALWAYS_REFETCH);

  // The form starts only from the batch as the server answers it now, and once set, that start stays fixed: a refresh
  // that arrives while the person is typing must not move it or overwrite what was typed.
  const fetchedNow = batch.isSuccess && batch.isFetchedAfterMount && !batch.isFetching;
  const [initial, setInitial] = useState<BatchFormValues | null>(null);
  if (initial === null && fetchedNow && batch.data && batch.data.can_edit) setInitial(formValuesOf(batch.data));

  const { save, busy, refusal, clearRefusal } = useSaveBatch({
    forbidden: NOT_YOUR_BATCH_MESSAGE,
    onSaved: (saved: BatchDetail) => {
      toast({ message: SAVED });
      goBack();
    },
  });

  const frame = (children: ReactNode) => (
    <Screen
      testID="ta-edit-screen"
      navBar={<NavBar title="Edit mentions" largeTitle subtitle="From TripAdvisor guest reviews" leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}
    >
      {children}
    </Screen>
  );

  const failure = batch.error;
  // The right to log is needed to read a batch. Somebody without it is not asked for at all, and a refusal of the server
  // is final, even over a copy that was saved on the phone.
  if ((me !== null && !canLog) || isForbidden(failure)) {
    return frame(
      <Group>
        <ForbiddenState testID="ta-edit-forbidden" />
      </Group>,
    );
  }
  if (initial === null) {
    if (statusOf(failure) === 404) {
      return frame(
        <Group>
          <EmptyState
            testID="ta-edit-not-found"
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
          <ErrorState testID="ta-edit-error" title={COULD_NOT_LOAD} error={failure} onRetry={() => void batch.refetch()} retrying={batch.isRefetching} />
        </Group>,
      );
    }
    if (fetchedNow && batch.data && !batch.data.can_edit) {
      // The server says who may change a batch: its author, or an Admin.
      return frame(
        <Group>
          <ForbiddenState testID="ta-edit-forbidden" title={NOT_YOUR_BATCH_MESSAGE} message={NOT_YOURS_BECAUSE} action={{ label: 'Back', onPress: goBack }} />
        </Group>,
      );
    }
    // Offline before this screen's own read came back, with or without a saved copy: the read waits for the connection,
    // and a skeleton that never ends would say nothing. A saved copy is no use here, because the form starts from the server.
    if (!online && !fetchedNow) {
      return frame(
        <Group>
          <ErrorState testID="ta-edit-offline" title={COULD_NOT_LOAD} error={{ code: 'network' }} onRetry={() => void batch.refetch()} />
        </Group>,
      );
    }
    return frame(<FormSkeleton />);
  }

  return frame(
    <BatchForm
      initial={initial}
      search={searchPeople}
      online={online}
      busy={busy}
      refusal={refusal}
      note={
        <View accessible style={{ flexDirection: 'row', alignItems: 'flex-start', columnGap: space.sm }}>
          <Icon name="comment" size={18} color={color.skyInk} />
          <Text role="subhead" tone="muted" style={{ flex: 1, minWidth: 0 }}>
            {NOTE}
          </Text>
        </View>
      }
      submitLabel="Save changes"
      submitSpoken="Save changes"
      peopleTitle="People guests named"
      offlineTitle={OFFLINE_TITLE}
      offlineMessage={OFFLINE_MESSAGE}
      onChange={clearRefusal}
      onSubmit={(values: BatchFormOutput) => {
        requireOnline(() => void save((body, key) => updateBatch(id, body, key), values), { toast, message: NEEDS_CONNECTION });
      }}
      prefix="ta-edit"
    />,
  );
}
