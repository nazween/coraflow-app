import React, { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch } from 'react-hook-form';

import { DateField, TimeField, isValidYmd, todayYmd } from '@/features/datetime';
import { FormScreen, useSubmit } from '@/features/workflow';
import { useMe } from '@/lib/auth';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import {
  Banner,
  Card,
  EmptyState,
  ErrorState,
  Field,
  ForbiddenState,
  Group,
  NavBar,
  OfflineBanner,
  Row,
  Screen,
  Section,
  SkeletonRow,
  Switch,
  TextArea,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { ACTIVITY_HOME, activityIdParam, isForbiddenError, isNotFoundError, useActivity, useGo, useGoBack, usePendingCount } from '../hooks';
import { requestCreate, requestUpdate, useBindActivityClient } from '../outbox';
import {
  DEFAULT_START_TIME,
  LOCATION_MAX,
  TITLE_MAX,
  activityFormSchema,
  activityToFormValues,
  buildBody,
  emptyFormValues,
  formDropsEnd,
  spansSeveralDays,
} from '../schemas';
import type { ActivityFormValues } from '../types';

export interface ActivityFormScreenProps {
  /** The `[id]` of the route: the activity to edit. Leave it out for a new activity. */
  id?: string | string[] | undefined;
  /** The `?date=YYYY-MM-DD` of the route: the day a new activity starts on. Today when it is missing or not a day. */
  date?: string | string[] | undefined;
  /** Says which of the two this is, because a route with no `[id]` and one whose `[id]` is not a number look alike. */
  intent?: 'create' | 'edit';
}

function firstOf(param: string | string[] | undefined): string | undefined {
  return Array.isArray(param) ? param[0] : param;
}

/**
 * `/m/activity/new` and `/m/activity/[id]/edit` (ACT-04, ACT-05): the activity form. Only a person with `activity.manage` gets
 * it. The title (120), the day, "All day" (which hides the two times), the start and end time (the end not before the start;
 * the start is 09:00 when left empty and the end may stay empty), the place, the notes and "Track attendance".
 *
 * Saving does not wait for the server: the activity is changed on screen at once and the write goes through the outbox, so it
 * also works with no connection. If the server later refuses it, the change is taken back and a toast says why.
 */
export function ActivityFormScreen({ id: idParam, date, intent: given }: ActivityFormScreenProps) {
  const intent = given ?? (idParam === undefined ? 'create' : 'edit');
  const goBack = useGoBack();
  const go = useGo();
  const online = useIsOnline();
  const pending = usePendingCount();
  const canManage = useCan('activity.manage');
  const id = intent === 'edit' ? activityIdParam(idParam) : null;
  const detail = useActivity(id, canManage && intent === 'edit', { alwaysRefetch: true });
  // The id the form was shown for. Once it is on screen it stays mounted: a later refetch (the app coming back to the front,
  // a reconnect, a change notice, an earlier write being answered) or going offline and online again must not take it away
  // and put the server's values over what the person typed.
  const [shownFor, setShownFor] = useState<number | null>(null);

  const title = intent === 'create' ? 'New activity' : 'Edit activity';
  const frame = (children: React.ReactNode) => (
    <Screen testID="activity-form-screen" navBar={<NavBar title={title} leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}>
      {!online ? <OfflineBanner testID="activity-form-offline" status="offline" pendingCount={pending} /> : null}
      {children}
    </Screen>
  );

  if (!canManage || (intent === 'edit' && isForbiddenError(detail.error))) {
    return frame(<ForbiddenState testID="activity-form-forbidden" />);
  }
  if (intent === 'edit') {
    if (id === null || (detail.isError && isNotFoundError(detail.error))) {
      return frame(
        <EmptyState
          testID="activity-form-not-found"
          title="We can't find that activity"
          message="It may have been deleted."
          icon="sparkle"
          tone="sand"
          action={{ label: 'Back to activities', onPress: () => go(ACTIVITY_HOME) }}
        />,
      );
    }
    if (!detail.data) {
      if (detail.isError) {
        return frame(
          <ErrorState
            testID="activity-form-error"
            title="Couldn't load this activity"
            error={detail.error as ErrorLike}
            onRetry={() => void detail.refetch()}
            retrying={detail.isRefetching}
          />,
        );
      }
      if (detail.fetchStatus === 'paused') {
        return frame(
          <ErrorState testID="activity-form-error" title="Couldn't load this activity" error={{ code: 'network' }} onRetry={() => void detail.refetch()} />,
        );
      }
      return frame(<SkeletonRow testID="activity-form-skeleton" count={5} leading="none" lines={1} card />);
    }
    // A save sends the whole form, so a copy kept on the phone that is older than another manager's change would quietly put
    // the old values back. Online, the form therefore waits for the read that opened with it (and starts from the copy it has
    // when that read fails); offline it starts from the copy it has, which is what lets an edit be queued with no connection.
    // This is decided once, when the form first opens for this id (`shownFor`).
    const fresh = detail.isSuccess && detail.isFetchedAfterMount && !detail.isFetching;
    if (shownFor !== id && online && !fresh && !detail.isError) {
      return frame(<SkeletonRow testID="activity-form-skeleton" count={5} leading="none" lines={1} card />);
    }
    // Remembered while rendering (React's "adjust state during render"), so the very next render, which a refetch can start
    // at once, already keeps the form.
    if (shownFor !== id) setShownFor(id);
  }

  const requested = firstOf(date);
  const startDay = requested !== undefined && isValidYmd(requested) ? requested : todayYmd();
  // The form starts from the activity as the screen first had it, and keeps that baseline while the person types: a refresh
  // that arrives meanwhile (a change notice) must not overwrite what was typed.
  return <ActivityForm intent={intent} activity={detail.data} startDay={startDay} />;
}

interface ActivityFormProps {
  intent: 'create' | 'edit';
  activity: ReturnType<typeof useActivity>['data'];
  startDay: string;
}

function ActivityForm({ intent, activity, startDay }: ActivityFormProps) {
  const { space } = useTheme();
  const client = useBindActivityClient();
  const goBack = useGoBack();
  const me = useMe();

  const defaults = useMemo<ActivityFormValues>(
    () => (activity ? activityToFormValues(activity) : emptyFormValues(startDay)),
    // The form starts from what it was given once; a later change of the activity does not overwrite what is being typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const several = useMemo(() => (activity ? spansSeveralDays(activity) : false), [activity]);
  // A timed activity that ends on the next day at midnight is one day, but the form cannot hold that end.
  const endDropped = useMemo(() => (activity && !several ? formDropsEnd(activity) : false), [activity, several]);

  const form = useForm<ActivityFormValues>({
    resolver: zodResolver(activityFormSchema),
    defaultValues: defaults,
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });
  const { control, handleSubmit, formState } = form;
  const allDay = useWatch({ control, name: 'is_all_day' });
  const startTime = useWatch({ control, name: 'start_time' });
  // Once the write is saved the form is on its way out; a second press during the closing animation must not send it again.
  const [saved, setSaved] = useState(false);
  const sent = useRef(false);

  const { submit, busy } = useSubmit(
    async (values: ActivityFormValues) => {
      if (sent.current) return;
      const body = buildBody(values);
      const person = me?.user ? { id: me.user.id, staff_id: me.user.staff_id, name: me.user.name } : null;
      const entry =
        intent === 'create'
          ? await requestCreate({ client, body, person })
          : activity
            ? await requestUpdate({ client, activity, body })
            : null;
      // The phone could not save it: the helper has said so; the form stays open to try again.
      if (entry === null) return;
      sent.current = true;
      setSaved(true);
      goBack();
    },
    { form },
  );

  const errorOf = (name: keyof ActivityFormValues) => {
    const error = formState.errors[name];
    return typeof error?.message === 'string' ? error.message : undefined;
  };

  return (
    <FormScreen
      testID="activity-form"
      title={intent === 'create' ? 'New activity' : 'Edit activity'}
      dirty={formState.isDirty && !saved}
      onClose={goBack}
      submitLabel={intent === 'create' ? 'Add activity' : 'Save changes'}
      submitting={busy || saved}
      onSubmit={handleSubmit(submit)}
    >
      <Group>
        {several ? (
          <View style={{ marginBottom: space.md }}>
            <Banner
              testID="activity-several-days"
              tone="warn"
              title="This activity runs over more than one day"
              message="Saving it here makes it a single day. To move it to other days, use Move to..."
            />
          </View>
        ) : null}
        {endDropped ? (
          <View style={{ marginBottom: space.md }}>
            <Banner
              testID="activity-end-dropped"
              tone="warn"
              title="This activity ends at midnight"
              message="The form holds one day, so saving it here removes the end time. Choose an end time before saving to keep one."
            />
          </View>
        ) : null}

        <Section title="Details" variant="small">
          <Card padded>
            <Controller
              control={control}
              name="title"
              render={({ field }) => (
                <Field
                  ref={field.ref}
                  testID="activity-title"
                  label="Title"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('title')}
                  maxLength={TITLE_MAX + 20}
                  autoCapitalize="sentences"
                  autoComplete="off"
                  textContentType="none"
                />
              )}
            />
            <Controller
              control={control}
              name="location"
              render={({ field }) => (
                <Field
                  ref={field.ref}
                  testID="activity-location"
                  label="Where (optional)"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('location')}
                  maxLength={LOCATION_MAX + 20}
                  autoCapitalize="sentences"
                  autoComplete="off"
                  textContentType="none"
                />
              )}
            />
          </Card>
        </Section>

        <Section title="When" variant="small">
          <Card padded>
            <Controller
              control={control}
              name="date"
              render={({ field }) => (
                <DateField
                  ref={field.ref}
                  testID="activity-date"
                  label="Day"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('date')}
                />
              )}
            />
          </Card>
          <Card style={{ marginTop: space.md }}>
            <Controller
              control={control}
              name="is_all_day"
              render={({ field }) => (
                <Row
                  testID="activity-all-day-row"
                  title="All day"
                  subtitle="No start or end time"
                  icon="cal"
                  chevron={false}
                  trailing={<Switch testID="activity-all-day" accessibilityLabel="All day" value={field.value} onChange={field.onChange} />}
                />
              )}
            />
          </Card>
          {allDay ? null : (
            <Card padded style={{ marginTop: space.md }}>
              <Controller
                control={control}
                name="start_time"
                render={({ field }) => (
                  <TimeField
                    ref={field.ref}
                    testID="activity-start-time"
                    label="Starts"
                    placeholder={DEFAULT_START_TIME}
                    hint={`Starts at ${DEFAULT_START_TIME} when left empty`}
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    error={errorOf('start_time')}
                    clearable
                  />
                )}
              />
              <Controller
                control={control}
                name="end_time"
                render={({ field }) => (
                  <TimeField
                    ref={field.ref}
                    testID="activity-end-time"
                    label="Ends (optional)"
                    placeholder="No end time"
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    error={errorOf('end_time')}
                    minTime={startTime === '' ? DEFAULT_START_TIME : startTime}
                    clearable
                  />
                )}
              />
            </Card>
          )}
        </Section>

        <Section title="More" variant="small">
          <Card padded>
            <Controller
              control={control}
              name="description"
              render={({ field }) => (
                <TextArea
                  ref={field.ref}
                  testID="activity-description-input"
                  label="Notes (optional)"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('description')}
                  minHeight={space.hit * 2}
                />
              )}
            />
          </Card>
          <Card style={{ marginTop: space.md }}>
            <Controller
              control={control}
              name="track_attendance"
              render={({ field }) => (
                <Row
                  testID="activity-track-row"
                  title="Track attendance"
                  subtitle="Mark who came, once it has started"
                  icon="calcheck"
                  chevron={false}
                  trailing={
                    <Switch testID="activity-track" accessibilityLabel="Track attendance" value={field.value} onChange={field.onChange} />
                  }
                />
              )}
            />
          </Card>
        </Section>
      </Group>
    </FormScreen>
  );
}
