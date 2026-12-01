import React, { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch } from 'react-hook-form';

import { DateTimeField, todayYmd } from '@/features/datetime';
import { FormScreen, useSubmit } from '@/features/workflow';
import { useCan } from '@/lib/modules';
import { getNetMonitor, useIsOnline } from '@/lib/net';
import {
  Card,
  ChipGroup,
  EmptyState,
  ErrorState,
  Field,
  ForbiddenState,
  Group,
  Row,
  Section,
  Segmented,
  SkeletonRow,
  Stepper,
  Switch,
  Text,
  TextArea,
  confirm,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { StateFrame } from '../../components/StateFrame';
import { eventRoute, isForbiddenError, isNotFoundError, useEvent, useGoBack, useMyPerson } from '../../hooks';
import type { EventItem } from '../../types';
import { TeamBuilder } from '../components/TeamBuilder';
import { CHANNEL_OPTIONS, DELETE_MESSAGE, NOTIFY_OFFLINE_MESSAGE, broadcastSentence } from '../format';
import { staffSearch, useLeaveDeleted } from '../hooks';
import { MANAGE_ROUTE } from '../keys';
import { requestCreate, requestDelete, requestUpdate, useBindManageClient } from '../outbox';
import {
  DESCRIPTION_MAX,
  FIELD_NAMES,
  LOCATION_MAX,
  NAME_MAX,
  SERVER_FIELD_MAP,
  TYPE_MAX,
  buildCreateBody,
  buildUpdateBody,
  emptyFormValues,
  isEmptyBody,
  makeEventFormSchema,
  valuesOfEvent,
} from '../schemas';
import { PLAYERS_MAX, PLAYERS_MIN, TEAM_COUNT_MAX, TEAM_COUNT_MIN, placesSentence, resizeTeams } from '../teamPlan';
import type { EventFormValues, NotifyChannel, Visibility } from '../types';

export interface EventFormScreenProps {
  /** A new event, or a change to one. A route with no `[id]` and one whose `[id]` is not a number look alike, so the route says. */
  intent: 'create' | 'edit';
  /** The event id of the route, for an edit: null when the route's parameter is not a number. */
  id?: number | null;
}

/**
 * `/m/event/new` and `/m/event/[id]/edit` (EVT-10, EVT-11): the event form. A new event holds its name, type, description, when it
 * starts and ends, where, who can see it, and who it is for: everyone for themselves with a number of places, or teams (how many,
 * how many players each, who sets them, and a builder for the names, leaders and members). "Tell staff" announces it. The edit
 * form changes the name, type, description, times, place, places and visibility (the teams are final, as on the website) and has
 * Delete. Only a person with `event.create` gets it, and, to edit, only one who may manage this event.
 *
 * Saving does not wait for the server: a new event shows in the manage list at once and the write goes through the outbox, so it
 * also works with no connection. If the server later refuses it, the change is taken back and a toast says why.
 */
export function EventFormScreen({ intent, id = null }: EventFormScreenProps) {
  const editing = intent === 'edit';
  const allowed = useCan('event.create');
  const online = useIsOnline();
  const goBack = useGoBack(editing && id !== null ? eventRoute(id) : MANAGE_ROUTE);
  const query = useEvent(editing && allowed ? id : null);
  const title = editing ? 'Edit event' : 'New event';

  const frame = (children: React.ReactNode) => (
    <StateFrame title={title} onBack={goBack} testID="event-form-frame">
      {children}
    </StateFrame>
  );

  if (!allowed) return frame(<ForbiddenState testID="event-form-forbidden" />);
  if (!editing) return <EventForm intent="create" />;

  const missing = <EmptyState testID="event-form-missing" icon="ticket" title="We couldn't find that event" message="It may have been removed." />;
  if (id === null) return frame(missing);
  if (query.isError && isForbiddenError(query.error)) return frame(<ForbiddenState testID="event-form-forbidden" />);
  if (query.isError && isNotFoundError(query.error)) return frame(missing);

  const event = query.event;
  if (event === undefined) {
    if (!online || query.fetchStatus === 'paused') {
      return frame(
        <EmptyState
          testID="event-form-offline"
          icon="cloud-off"
          tone="fill"
          title="No connection"
          message="You're offline and this event isn't saved on this phone yet. It shows when you are back online."
        />,
      );
    }
    if (query.isError) {
      return frame(<ErrorState testID="event-form-error" error={query.error as ErrorLike} onRetry={() => void query.refetch()} retrying={query.isRefetching} />);
    }
    return frame(<SkeletonRow testID="event-form-skeleton" count={4} leading="none" lines={1} card />);
  }
  if (!event.can.manage) return frame(<ForbiddenState testID="event-form-forbidden" />);
  return <EventForm intent="edit" event={event} />;
}

interface EventFormProps {
  intent: 'create' | 'edit';
  /** The event being changed. */
  event?: EventItem;
}

function EventForm({ intent, event }: EventFormProps) {
  const editing = intent === 'edit';
  const { space } = useTheme();
  const client = useBindManageClient();
  const goBack = useGoBack(editing && event ? eventRoute(event.id) : MANAGE_ROUTE);
  const leaveDeleted = useLeaveDeleted();
  const person = useMyPerson();

  // The form starts from the event as the screen first had it, and keeps that baseline while the person types: a refresh that
  // arrives meanwhile (a change notice) must not overwrite what was typed, and a save sends only what differs from it.
  const initial = useMemo<EventFormValues>(
    () => (event ? valuesOfEvent(event) : emptyFormValues()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  // An event that has a place keeps one: the server refuses a blank location on a change.
  const locationRequired = editing && initial.location.trim() !== '';
  const schema = useMemo(
    () => makeEventFormSchema({ editing, floor: event?.participants_count ?? 0, locationRequired }),
    // The floor and the place rule are read once with the baseline.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const form = useForm<EventFormValues>({
    resolver: zodResolver(schema),
    defaultValues: initial,
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });
  const { control, handleSubmit, formState, setValue, getValues, setError, clearErrors } = form;
  const mode = useWatch({ control, name: 'mode' });
  const teamCount = useWatch({ control, name: 'team_count' });
  const playersPerTeam = useWatch({ control, name: 'players_per_team' });
  const joinMode = useWatch({ control, name: 'team_join_mode' });
  const startsAt = useWatch({ control, name: 'starts_at' });
  const visibility = useWatch({ control, name: 'visibility' });
  const notify = useWatch({ control, name: 'notify' });
  const channel = useWatch({ control, name: 'notify_channel' });

  // Once the write is saved the form is on its way out; a second press during the closing animation must not send it again.
  const [saved, setSaved] = useState(false);
  const sent = useRef(false);

  /** True, after saying so under "Tell staff" and in a toast, when the phone is offline. */
  const refuseOfflineNotify = (): boolean => {
    if (getNetMonitor().isOnline()) return false;
    setError('notify', { type: 'offline', message: NOTIFY_OFFLINE_MESSAGE });
    toast({ message: NOTIFY_OFFLINE_MESSAGE, tone: 'info' });
    return true;
  };

  const { submit, busy } = useSubmit(
    async (values: EventFormValues) => {
      if (sent.current) return;
      if (!editing) {
        if (values.notify) {
          // An announcement to every member of staff must not wait in the outbox and fire whenever the phone next connects:
          // refused offline, asked at the moment of the press and again after the question (the connection can go meanwhile).
          if (refuseOfflineNotify()) return;
          const yes = await confirm({
            title: 'Create and tell staff?',
            message: broadcastSentence(values.notify_channel),
            confirmLabel: 'Create and tell staff',
            cancelLabel: 'Not yet',
          });
          if (!yes) return;
          if (refuseOfflineNotify()) return;
        }
        const entry = await requestCreate({ client, body: buildCreateBody(values), person });
        // The phone could not save it: the helper has said so; the form stays open to try again.
        if (entry === null) return;
      } else if (event) {
        const body = buildUpdateBody(initial, values);
        if (!isEmptyBody(body)) {
          const entry = await requestUpdate({ client, event, body });
          if (entry === null) return;
        }
      }
      sent.current = true;
      setSaved(true);
      goBack();
    },
    { form, fieldOptions: { map: SERVER_FIELD_MAP, only: FIELD_NAMES } },
  );

  const remove = async () => {
    if (!event || sent.current) return;
    const yes = await confirm({
      title: `Delete ${event.name}?`,
      message: DELETE_MESSAGE,
      confirmLabel: 'Delete event',
      destructive: true,
    });
    if (!yes || sent.current) return;
    sent.current = true;
    setSaved(true);
    void requestDelete({ client, event });
    toast({ message: 'Event deleted', tone: 'success' });
    leaveDeleted();
  };

  const errorOf = (name: keyof EventFormValues) => {
    const error = formState.errors[name];
    return typeof error?.message === 'string' ? error.message : undefined;
  };

  const changeTeamCount = (count: number) => {
    setValue('team_count', count, { shouldDirty: true });
    setValue('teams', resizeTeams(getValues('teams'), count), { shouldDirty: true });
  };

  const today = todayYmd();
  const team = !editing && mode === 'team';
  const individual = !editing && mode === 'individual';

  return (
    <FormScreen
      testID="event-form"
      title={editing ? 'Edit event' : 'New event'}
      dirty={formState.isDirty && !saved}
      onClose={goBack}
      submitLabel={editing ? 'Save changes' : 'Create event'}
      submitting={busy || saved}
      onSubmit={handleSubmit(submit)}
    >
      <Group>
        <Section title="Details" variant="small">
          <Card padded>
            <Controller
              control={control}
              name="name"
              render={({ field }) => (
                <Field
                  ref={field.ref}
                  testID="event-name"
                  label="Name"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('name')}
                  maxLength={NAME_MAX + 20}
                  autoCapitalize="sentences"
                  autoComplete="off"
                  textContentType="none"
                />
              )}
            />
            <Controller
              control={control}
              name="type"
              render={({ field }) => (
                <Field
                  ref={field.ref}
                  testID="event-type"
                  label="Type (optional)"
                  hint="Sport, party, tournament"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('type')}
                  maxLength={TYPE_MAX + 20}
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
                  testID="event-description-input"
                  label="Description (optional)"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('description')}
                  maxLength={DESCRIPTION_MAX + 200}
                  minHeight={space.hit * 2}
                />
              )}
            />
          </Card>
        </Section>

        <Section title="When and where" variant="small">
          <Card padded>
            <Controller
              control={control}
              name="starts_at"
              render={({ field }) => (
                <DateTimeField
                  ref={field.ref}
                  testID="event-starts"
                  label="Starts"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('starts_at')}
                  minDate={editing ? undefined : today}
                />
              )}
            />
            <Controller
              control={control}
              name="ends_at"
              render={({ field }) => (
                <DateTimeField
                  ref={field.ref}
                  testID="event-ends"
                  label="Ends (optional)"
                  placeholder="No end time"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('ends_at')}
                  minDate={startsAt !== '' ? startsAt : editing ? undefined : today}
                  clearable
                />
              )}
            />
            <Controller
              control={control}
              name="location"
              render={({ field }) => (
                <Field
                  ref={field.ref}
                  testID="event-location"
                  label={locationRequired ? 'Where' : 'Where (optional)'}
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

        <Section title="Who can see it" variant="small">
          <Controller
            control={control}
            name="visibility"
            render={({ field }) => (
              <Segmented
                testID="event-visibility"
                accessibilityLabel="Who can see the event"
                options={[
                  { value: 'Private', label: 'Private' },
                  { value: 'Public', label: 'Public' },
                ]}
                value={field.value}
                onChange={(next) => field.onChange(next as Visibility)}
              />
            )}
          />
          <Text role="caption" tone="muted" style={{ marginTop: space.sm }} testID="event-visibility-hint">
            {visibility === 'Public' ? 'A public link is made that you can share.' : 'No public link is made.'}
          </Text>
        </Section>

        {!editing ? (
          <Section title="Who is it for" variant="small">
            <Controller
              control={control}
              name="mode"
              render={({ field }) => (
                <Segmented
                  testID="event-mode"
                  accessibilityLabel="Who the event is for"
                  options={[
                    { value: 'individual', label: 'Everyone for themselves' },
                    { value: 'team', label: 'Teams' },
                  ]}
                  value={field.value}
                  onChange={(next) => field.onChange(next)}
                />
              )}
            />
          </Section>
        ) : null}

        {individual || editing ? (
          <Section title="Places" variant="small">
            <Card padded>
              <Controller
                control={control}
                name="places"
                render={({ field }) => (
                  <Field
                    ref={field.ref}
                    testID="event-places"
                    label="Places"
                    hint={
                      editing && (event?.participants_count ?? 0) > 0
                        ? `Not fewer than the ${event?.participants_count} on it`
                        : 'How many people can join'
                    }
                    value={field.value}
                    onChange={(text) => field.onChange(text.replace(/\D/g, ''))}
                    onBlur={field.onBlur}
                    error={errorOf('places')}
                    keyboardType="number-pad"
                    maxLength={6}
                    autoComplete="off"
                    textContentType="none"
                  />
                )}
              />
            </Card>
            {editing && event?.mode === 'team' && event.team ? (
              <Text role="caption" tone="muted" style={{ marginTop: space.sm }} testID="event-team-note">
                {`${placesSentence(event.team.count, event.team.players_per_team)}. The teams can't be changed after the event is made.`}
              </Text>
            ) : null}
          </Section>
        ) : null}

        {team ? (
          <>
            <Section title="Teams" variant="small">
              <Card>
                <Row
                  testID="event-team-count-row"
                  icon="people"
                  title="Teams"
                  chevron={false}
                  trailing={
                    <Stepper
                      testID="event-team-count"
                      label="team"
                      value={teamCount}
                      min={TEAM_COUNT_MIN}
                      max={TEAM_COUNT_MAX}
                      onChange={changeTeamCount}
                    />
                  }
                />
                <Row
                  testID="event-players-row"
                  icon="me"
                  title="Players in each team"
                  chevron={false}
                  trailing={
                    <Stepper
                      testID="event-players"
                      label="player"
                      value={playersPerTeam}
                      min={PLAYERS_MIN}
                      max={PLAYERS_MAX}
                      onChange={(count) => setValue('players_per_team', count, { shouldDirty: true })}
                    />
                  }
                />
              </Card>
              <Text role="subhead" tone="lagoon" style={{ marginTop: space.sm }} accessibilityLiveRegion="polite" testID="event-total-places">
                {placesSentence(teamCount, playersPerTeam)}
              </Text>
              {errorOf('team_count') || errorOf('players_per_team') ? (
                <Text role="caption" tone="danger" testID="event-teams-count-error">
                  {errorOf('team_count') ?? errorOf('players_per_team')}
                </Text>
              ) : null}
            </Section>

            <Section title="Who sets the teams" variant="small">
              <Controller
                control={control}
                name="team_join_mode"
                render={({ field }) => (
                  <Segmented
                    testID="event-join-mode"
                    accessibilityLabel="Who sets the teams"
                    options={[
                      { value: 'prefill', label: 'I will set the teams' },
                      { value: 'join_later', label: 'People choose their team' },
                    ]}
                    value={field.value}
                    onChange={(next) => field.onChange(next)}
                  />
                )}
              />
            </Section>

            <Controller
              control={control}
              name="teams"
              render={({ field }) => (
                <TeamBuilder
                  teams={field.value}
                  onChange={field.onChange}
                  playersPerTeam={playersPerTeam}
                  joinMode={joinMode}
                  search={staffSearch}
                />
              )}
            />
            {errorOf('teams') ? (
              <Text role="caption" tone="danger" accessibilityLiveRegion="polite" testID="event-teams-error">
                {errorOf('teams')}
              </Text>
            ) : null}
          </>
        ) : null}

        {!editing ? (
          <Section title="Tell staff" variant="small">
            <Card>
              <Controller
                control={control}
                name="notify"
                render={({ field }) => (
                  <Row
                    testID="event-notify-row"
                    icon="bell"
                    title="Tell staff"
                    subtitle="Announce the event when it is made"
                    chevron={false}
                    trailing={
                      <Switch
                        testID="event-notify"
                        accessibilityLabel="Tell staff"
                        value={field.value}
                        onChange={(next) => {
                          clearErrors('notify');
                          field.onChange(next);
                        }}
                      />
                    }
                  />
                )}
              />
            </Card>
            {errorOf('notify') ? (
              <Text role="caption" tone="danger" accessibilityLiveRegion="polite" style={{ marginTop: space.sm }} testID="event-notify-error">
                {errorOf('notify')}
              </Text>
            ) : null}
            {notify ? (
              <View style={{ marginTop: space.md, gap: space.sm }}>
                <Controller
                  control={control}
                  name="notify_channel"
                  render={({ field }) => (
                    <ChipGroup
                      testID="event-channel"
                      accessibilityLabel="How to tell staff"
                      options={CHANNEL_OPTIONS}
                      value={field.value}
                      onChange={(next) => field.onChange(next as NotifyChannel)}
                    />
                  )}
                />
                <Text role="subhead" tone="muted" testID="event-channel-sentence">
                  {broadcastSentence(channel)}
                </Text>
              </View>
            ) : null}
          </Section>
        ) : null}

        {editing && event?.can.delete ? (
          <Section title="Delete" variant="small">
            <Card>
              <Row testID="event-delete" icon="x-circle" title="Delete event" destructive chevron={false} onPress={() => void remove()} />
            </Card>
          </Section>
        ) : null}
      </Group>
    </FormScreen>
  );
}
