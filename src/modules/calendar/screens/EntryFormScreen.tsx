import React, { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch } from 'react-hook-form';

import { DateTimeField, isValidYmd, todayYmd } from '@/features/datetime';
import { FormScreen, useSubmit } from '@/features/workflow';
import { useMe } from '@/lib/auth';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  ForbiddenState,
  Group,
  NavBar,
  OfflineBanner,
  Screen,
  Section,
  SkeletonRow,
  TextArea,
  confirm,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { ColorChips } from '../components/ColorChips';
import { CALENDAR_HOME, entryIdParam, isForbiddenError, useEntry, useGo, useGoBack, usePendingCount } from '../hooks';
import { requestCreate, requestDelete, requestUpdate, useBindCalendarClient } from '../outbox';
import { TEXT_MAX, buildBody, changedFields, emptyFormValues, endFollowingStart, entryFormSchemaFor, entryToFormValues } from '../schemas';
import type { CalendarEntry, EntryFormValues } from '../types';

export interface EntryFormScreenProps {
  /** The `[id]` of the route: the entry to edit. Leave it out for a new entry. */
  id?: string | string[] | undefined;
  /** The `?date=YYYY-MM-DD` of the route: the day a new entry is on. Today when it is missing or not a day. */
  date?: string | string[] | undefined;
  /** Says which of the two this is, because a route with no `[id]` and one whose `[id]` is not a number look alike. */
  intent?: 'create' | 'edit';
}

/** Under the form when the phone has no connection: a save waits on the phone. */
export const OFFLINE_FOOTNOTE = "You're offline. This will be sent when you're back online.";

function firstOf(param: string | string[] | undefined): string | undefined {
  return Array.isArray(param) ? param[0] : param;
}

/**
 * `/m/calendar/new` and `/m/calendar/[id]/edit` (CAL-03, CAL-04): the entry form. Only a person with `calendar.manage` gets it.
 * The title, the description and the place (each up to 255), when it starts and when it ends (the end not before the start),
 * and one of eight named colours. On an edit there is also Delete, which asks first.
 *
 * Saving does not wait for the server: the entry is changed on screen at once and the write goes through the outbox, so it also
 * works with no connection. An edit sends only the fields that were changed. If the server later refuses the write, the change
 * is taken back and a toast says why.
 */
export function EntryFormScreen({ id: idParam, date, intent: given }: EntryFormScreenProps) {
  const intent = given ?? (idParam === undefined ? 'create' : 'edit');
  const goBack = useGoBack();
  const online = useIsOnline();
  const pending = usePendingCount();
  const canManage = useCan('calendar.manage');
  const id = intent === 'edit' ? entryIdParam(idParam) : null;
  // Once the entry is found it is kept for the life of the screen. Saving or deleting changes the cache (a delete takes the
  // entry out of every month, an edit can move it to a month the phone has not read); the form must neither unmount then
  // nor send a read of the default range while it closes.
  const [held, setHeld] = useState<CalendarEntry | undefined>(undefined);
  const { entry: found, around } = useEntry(id, canManage && intent === 'edit' && held === undefined);
  if (held === undefined && found !== undefined) setHeld(found);
  const entry = held ?? found;

  const title = intent === 'create' ? 'New entry' : 'Edit entry';
  const frame = (children: React.ReactNode) => (
    <Screen testID="calendar-form-screen" navBar={<NavBar title={title} leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}>
      {!online ? <OfflineBanner testID="calendar-form-offline" status="offline" pendingCount={pending} /> : null}
      {children}
    </Screen>
  );
  const notFound = () => <NotFound />;

  if (!canManage) return frame(<ForbiddenState testID="calendar-form-forbidden" />);
  if (intent === 'edit') {
    if (id === null) return frame(notFound());
    if (!entry) {
      if (around.isError) {
        return frame(
          isForbiddenError(around.error) ? (
            <ForbiddenState testID="calendar-form-forbidden" />
          ) : (
            <ErrorState
              testID="calendar-form-error"
              title="Couldn't load this entry"
              error={around.error as ErrorLike}
              onRetry={() => void around.refetch()}
              retrying={around.isRefetching}
            />
          ),
        );
      }
      if (around.fetchStatus === 'paused') {
        return frame(
          <ErrorState testID="calendar-form-error" title="Couldn't load this entry" error={{ code: 'network' }} onRetry={() => void around.refetch()} />,
        );
      }
      // The default range was read and the entry is not in it, or there is nothing left to wait for: it is gone.
      if (around.isSuccess) return frame(notFound());
      return frame(<SkeletonRow testID="calendar-form-skeleton" count={5} leading="none" lines={1} card />);
    }
    if (!entry.can.manage) return frame(<ForbiddenState testID="calendar-form-forbidden" />);
  }

  const requested = firstOf(date);
  const startDay = requested !== undefined && isValidYmd(requested) ? requested : todayYmd();
  return <EntryForm intent={intent} entry={entry} startDay={startDay} />;
}

function NotFound() {
  const go = useGo();
  return (
    <EmptyState
      testID="calendar-form-not-found"
      title="We can't find that entry"
      message="It may have been deleted."
      icon="cal"
      tone="sand"
      action={{ label: 'Back to the calendar', onPress: () => go(CALENDAR_HOME) }}
    />
  );
}

interface EntryFormProps {
  intent: 'create' | 'edit';
  entry: CalendarEntry | undefined;
  startDay: string;
}

function EntryForm({ intent, entry, startDay }: EntryFormProps) {
  const { space } = useTheme();
  const client = useBindCalendarClient();
  const goBack = useGoBack();
  const me = useMe();
  const online = useIsOnline();

  // The form starts from the entry as the screen first had it and keeps that baseline while the person types: a refresh that
  // arrives meanwhile (a change notice) must not overwrite what was typed.
  const defaults = useMemo<EntryFormValues>(
    () => (entry ? entryToFormValues(entry) : emptyFormValues(startDay)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const [opened] = useState(entry);
  // An edit sends only what was changed, so a text the website left blank does not block a change to something else.
  const schema = useMemo(() => entryFormSchemaFor(opened), [opened]);

  const form = useForm<EntryFormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaults,
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });
  const { control, handleSubmit, formState, getValues, setValue } = form;
  const startsAt = useWatch({ control, name: 'starts_at' });
  // Once the write is saved the form is on its way out; a second press during the closing animation must not send it again.
  const [saved, setSaved] = useState(false);
  const sent = useRef(false);

  const { submit, busy } = useSubmit(
    async (values: EntryFormValues) => {
      if (sent.current) return;
      if (intent === 'create') {
        const entryId = await requestCreate({ client, body: buildBody(values), creatorName: me?.user?.name ?? null });
        // The phone could not save it: the helper has said so; the form stays open to try again.
        if (entryId === null) return;
      } else if (opened) {
        const patch = changedFields(opened, values);
        // Nothing was changed: there is nothing to send.
        if (Object.keys(patch).length > 0) {
          const entryId = await requestUpdate({ client, entry: opened, body: patch });
          if (entryId === null) return;
        }
      }
      sent.current = true;
      setSaved(true);
      goBack();
    },
    { form },
  );

  const remove = async () => {
    if (!opened || sent.current) return;
    const yes = await confirm({
      title: 'Delete this entry?',
      message: 'It is taken off the calendar for everyone. This cannot be undone.',
      confirmLabel: 'Delete entry',
      destructive: true,
    });
    if (!yes || sent.current) return;
    const entryId = await requestDelete({ client, entry: opened });
    if (entryId === null) return;
    sent.current = true;
    setSaved(true);
    toast({ message: 'Entry deleted', tone: 'success' });
    goBack();
  };

  const errorOf = (name: keyof EntryFormValues) => {
    const error = formState.errors[name];
    return typeof error?.message === 'string' ? error.message : undefined;
  };

  return (
    <FormScreen
      testID="calendar-form"
      title={intent === 'create' ? 'New entry' : 'Edit entry'}
      dirty={formState.isDirty && !saved}
      onClose={goBack}
      submitLabel={intent === 'create' ? 'Add entry' : 'Save changes'}
      submitting={busy || saved}
      onSubmit={handleSubmit(submit)}
      footnote={online ? undefined : OFFLINE_FOOTNOTE}
    >
      <Group>
        <Section title="Details" variant="small">
          <Card padded>
            <Controller
              control={control}
              name="title"
              render={({ field }) => (
                <Field
                  ref={field.ref}
                  testID="calendar-title"
                  label="Title"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('title')}
                  maxLength={TEXT_MAX + 20}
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
                  testID="calendar-location"
                  label="Where"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('location')}
                  maxLength={TEXT_MAX + 20}
                  autoCapitalize="sentences"
                  autoComplete="off"
                  textContentType="none"
                />
              )}
            />
            <Controller
              control={control}
              name="description"
              render={({ field }) => (
                <TextArea
                  ref={field.ref}
                  testID="calendar-description-input"
                  label="Description"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('description')}
                  minHeight={space.hit * 2}
                />
              )}
            />
          </Card>
        </Section>

        <Section title="When" variant="small">
          <Card padded>
            <Controller
              control={control}
              name="starts_at"
              render={({ field }) => (
                <DateTimeField
                  ref={field.ref}
                  testID="calendar-starts"
                  label="Starts"
                  value={field.value}
                  onChange={(next) => {
                    // Moving the start moves the end with it, so the end never ends up before the start.
                    const end = endFollowingStart(getValues('starts_at'), getValues('ends_at'), next);
                    field.onChange(next);
                    if (end !== getValues('ends_at')) setValue('ends_at', end, { shouldDirty: true, shouldValidate: formState.isSubmitted });
                  }}
                  onBlur={field.onBlur}
                  error={errorOf('starts_at')}
                />
              )}
            />
            <Controller
              control={control}
              name="ends_at"
              render={({ field }) => (
                <DateTimeField
                  ref={field.ref}
                  testID="calendar-ends"
                  label="Ends"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('ends_at')}
                  minDate={startsAt || undefined}
                />
              )}
            />
          </Card>
        </Section>

        <Section title="Colour" variant="small">
          <Card padded>
            <Controller
              control={control}
              name="color"
              render={({ field }) => <ColorChips testID="calendar-colors" value={field.value} onChange={field.onChange} />}
            />
          </Card>
        </Section>

        {intent === 'edit' ? (
          <View style={{ marginTop: space.md }}>
            <Button testID="calendar-delete" label="Delete" variant="danger" block disabled={busy || saved} onPress={() => void remove()} />
          </View>
        ) : null}
      </Group>
    </FormScreen>
  );
}
