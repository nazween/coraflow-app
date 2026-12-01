import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch } from 'react-hook-form';

import { DateTimeField, todayYmd } from '@/features/datetime';
import { FormScreen, applyFieldErrors, useSubmit } from '@/features/workflow';
import { DOCUMENT_TYPES, formatBytes, pickDocument, type PickedFile } from '@/lib/files';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import {
  Button,
  Card,
  ChipGroup,
  EmptyState,
  ErrorState,
  Field,
  ForbiddenState,
  GlassButton,
  Group,
  NavBar,
  OfflineBanner,
  Row,
  Screen,
  Section,
  Segmented,
  SkeletonRow,
  Stepper,
  Switch,
  Text,
  confirm,
  toast,
  useTheme,
  type ErrorLike,
  type SegmentOption,
} from '@/ui';

import { useTrip } from '../../hooks';
import { TRIP_HOME, tripRoute, useGoBack } from '../../navigation';
import type { TripDetail } from '../../types';
import { DepartmentPicker } from '../components/DepartmentPicker';
import { ImportSummarySheet } from '../components/ImportSummarySheet';
import {
  CREATED_SENTENCE,
  DELETED_SENTENCE,
  EXISTED_SENTENCE,
  QUEUED_SENTENCE,
  UPDATED_SENTENCE,
  manageSentence,
  summaryLine,
} from '../format';
import { useDepartmentChoices } from '../hooks';
import { MANAGE_ROUTE, useReplace } from '../navigation';
import { sendCreate, sendDelete, sendUpdate, useBindManageClient, waitForEntry, type EntryOutcome } from '../outbox';
import {
  CSV_MAX_BYTES,
  CSV_MAX_LINES,
  FORM_FIELDS,
  PLACES_MAX,
  PLACES_MIN,
  buildCreateBody,
  buildUpdateBody,
  emptyFormValues,
  makeTripFormSchema,
  parseCreateResult,
  tripToFormValues,
} from '../schemas';
import { EDIT_STATUSES, type ImportSummary, type NotifyChannel, type Rejection, type TripFormValues, type Visibility } from '../types';

export interface TripFormScreenProps {
  /** The `[id]` of the route: the trip to edit. Leave it out for a new trip. */
  id?: string | string[] | undefined;
  /** Says which of the two this is, because a route with no `[id]` and one whose `[id]` is not a number look alike. */
  intent?: 'create' | 'edit';
}

const VISIBILITY_OPTIONS: SegmentOption[] = [
  { value: 'Private', label: 'Private' },
  { value: 'Public', label: 'Public' },
];

export const PRIVATE_LINE = 'Private: no announcement and no feed card. You add the people yourself.';
export const PUBLIC_LINE = 'Public: everyone is told, it shows in the feed and anyone can join.';

const STATUS_OPTIONS: SegmentOption[] = EDIT_STATUSES.map((status) => ({ value: status, label: status }));

const CHANNEL_OPTIONS = [
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'email', label: 'Email' },
  { value: 'both', label: 'Both' },
] as const;

export const STATUS_LINES: Record<(typeof EDIT_STATUSES)[number], string> = {
  Open: 'Open: people can join while there are places.',
  Closed: 'Closed: nobody new can join. People already on it stay.',
  Cancelled: 'Cancelled: the trip is not going ahead.',
};

function firstOf(param: string | string[] | undefined): string | undefined {
  return Array.isArray(param) ? param[0] : param;
}

function statusOf(error: unknown): number {
  return typeof error === 'object' && error !== null ? ((error as ErrorLike).status ?? 0) : 0;
}

/**
 * `/m/trip/new` and `/m/trip/[id]/edit` (TRIP-07, TRIP-08, TRIP-09): the trip form.
 *
 * A new trip needs `trip.create`; an edit needs the trip's own right to manage it (`can.manage`: its creator, an HR head of
 * department, an Admin). The fields: the name, when it leaves and returns (the return not before the departure), the place, how
 * many places there are, whether it is Private or Public (with a line each), and "A trip for one department". A new trip also has
 * "Tell staff" (WhatsApp, Email or Both) and an optional file of staff IDs; an edit has the status (Open, Closed, Cancelled) and
 * "Delete trip".
 *
 * The write goes through the outbox. While the phone is online the form waits for the server's answer, because it has to show
 * "That trip already exists. No duplicate was created.", the summary of the people file and any message under a field; without a
 * connection the write waits on the phone and the form closes.
 */
export function TripFormScreen({ id: idParam, intent: given }: TripFormScreenProps) {
  const intent = given ?? (idParam === undefined ? 'create' : 'edit');
  const goBack = useGoBack(TRIP_HOME);
  const go = useReplace();
  const canCreate = useCan('trip.create');
  const online = useIsOnline();
  const id = intent === 'edit' ? (firstOf(idParam) ?? '') : '';
  const query = useTrip(intent === 'edit' ? id : 'new');

  const title = intent === 'create' ? 'New trip' : 'Edit trip';
  const frame = (children: React.ReactNode) => (
    <Screen testID="trip-form-screen" navBar={<NavBar title={title} leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}>
      {!online ? (
        <Group>
          <OfflineBanner testID="trip-form-offline" status="offline" />
        </Group>
      ) : null}
      <Group>{children}</Group>
    </Screen>
  );

  if (intent === 'create') {
    if (!canCreate) return frame(<ForbiddenState testID="trip-form-forbidden" />);
    return <TripForm intent="create" />;
  }

  const trip = query.trip;
  if (!trip) {
    if (query.invalid || (query.isError && statusOf(query.error) === 404)) {
      return frame(
        <EmptyState
          testID="trip-form-not-found"
          title="We can't find that trip"
          message="It may have been removed."
          icon="map"
          tone="sand"
          action={{ label: 'Back to trips', onPress: () => go(MANAGE_ROUTE) }}
        />,
      );
    }
    if (query.isError && statusOf(query.error) === 403) return frame(<ForbiddenState testID="trip-form-forbidden" />);
    if (query.isError) {
      return frame(
        <ErrorState
          testID="trip-form-error"
          title="Couldn't load this trip"
          error={query.error as ErrorLike}
          onRetry={() => void query.refetch()}
          retrying={query.isRefetching}
        />,
      );
    }
    if (query.fetchStatus === 'paused') {
      return frame(<ErrorState testID="trip-form-error" title="Couldn't load this trip" error={{ code: 'network' }} onRetry={() => void query.refetch()} />);
    }
    return frame(<SkeletonRow testID="trip-form-skeleton" count={5} leading="none" lines={1} card />);
  }
  if (!trip.can.manage) return frame(<ForbiddenState testID="trip-form-forbidden" />);
  return <TripForm intent="edit" trip={trip} />;
}

interface TripFormProps {
  intent: 'create' | 'edit';
  trip?: TripDetail;
}

function TripForm({ intent, trip }: TripFormProps) {
  const { space } = useTheme();
  const client = useBindManageClient();
  const goBack = useGoBack(TRIP_HOME);
  const replace = useReplace();
  const online = useIsOnline();
  const { own } = useDepartmentChoices();

  // The form starts from the trip as it was first shown, and keeps that baseline while the person types: a refresh that arrives
  // meanwhile (a change notice) must not overwrite what was typed, and the changed fields are worked out against it.
  const initial = useMemo<TripFormValues>(
    () => (trip ? tripToFormValues(trip) : emptyFormValues()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const schema = useMemo(
    () => makeTripFormSchema(trip ? { minPlaces: trip.participants_count, currentPlaces: trip.max_participants } : {}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const form = useForm<TripFormValues>({
    resolver: zodResolver(schema),
    defaultValues: initial,
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });
  const { control, handleSubmit, formState, setValue, getValues } = form;
  const departure = useWatch({ control, name: 'departure_at' });
  const visibility = useWatch({ control, name: 'visibility' });
  const forDepartment = useWatch({ control, name: 'for_department' });
  const notify = useWatch({ control, name: 'notify' });
  const status = useWatch({ control, name: 'status' });

  const [csv, setCsv] = useState<PickedFile | null>(null);
  const [summary, setSummary] = useState<{ summary: ImportSummary; openId: number | null } | null>(null);
  // Once the write is saved the form is on its way out; a second press during the closing animation must not send it again.
  const [leaving, setLeaving] = useState(false);
  const sent = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const errorOf = (name: keyof TripFormValues) => {
    const error = formState.errors[name];
    return typeof error?.message === 'string' ? error.message : undefined;
  };

  /** A refusal of the server: a message under the field it names, or the sentence as a toast. */
  const showRefusal = (rejection: Rejection) => {
    const placed = applyFieldErrors(form, { fields: rejection.fields }, { only: FORM_FIELDS });
    if (!placed) toast({ message: manageSentence(rejection), tone: 'danger' });
  };

  const pickCsv = async () => {
    try {
      const picked = await pickDocument({ types: DOCUMENT_TYPES.csv, maxBytes: CSV_MAX_BYTES, tooLargeMessage: 'That file is too large. The limit is 2 MB.' });
      if (picked.canceled) return;
      setCsv(picked);
    } catch (error) {
      toast({ message: error instanceof Error && error.message ? error.message : "We couldn't open that file. Try again.", tone: 'danger' });
    }
  };

  /**
   * The person left while the form waited for the server: say what it answered, as the outbox handler does when nobody waits. A slow
   * answer (`queued`) is left to the handler, which speaks when it comes.
   */
  const speak = (outcome: EntryOutcome | 'queued', kind: 'create' | 'edit') => {
    if (outcome === 'queued') return;
    if (outcome.kind === 'refused') {
      toast({ message: manageSentence(outcome.rejection), tone: 'danger' });
      return;
    }
    if (kind === 'edit') {
      toast({ message: UPDATED_SENTENCE });
      return;
    }
    const result = parseCreateResult(outcome.data);
    if (result.existed) toast({ message: EXISTED_SENTENCE, tone: 'info' });
    else toast({ message: result.import ? `${CREATED_SENTENCE} ${summaryLine(result.import)}` : CREATED_SENTENCE });
  };

  const finish = () => {
    setLeaving(true);
    goBack();
  };

  const create = async (values: TripFormValues) => {
    const entryId = await sendCreate(client, buildCreateBody(values), csv);
    if (entryId === null) return;
    sent.current = true;
    if (!online) {
      toast({ message: QUEUED_SENTENCE, tone: 'info' });
      finish();
      return;
    }
    const outcome = await waitForEntry(entryId);
    if (!mounted.current) {
      speak(outcome, 'create');
      return;
    }
    if (outcome === 'queued') {
      toast({ message: QUEUED_SENTENCE, tone: 'info' });
      finish();
      return;
    }
    if (outcome.kind === 'refused') {
      sent.current = false;
      showRefusal(outcome.rejection);
      return;
    }
    const result = parseCreateResult(outcome.data);
    const openId = result.trip?.id ?? null;
    setLeaving(true);
    if (result.existed) {
      toast({ message: EXISTED_SENTENCE, tone: 'info' });
      if (openId !== null) replace(tripRoute(openId));
      else goBack();
      return;
    }
    if (result.import) {
      // The summary first; Done opens the trip.
      setSummary({ summary: result.import, openId });
      return;
    }
    toast({ message: CREATED_SENTENCE });
    if (openId !== null) replace(tripRoute(openId));
    else goBack();
  };

  const edit = async (values: TripFormValues) => {
    if (!trip) return;
    const body = buildUpdateBody(values, initial);
    // Nothing changed: there is nothing to save.
    if (Object.keys(body).length === 0) {
      goBack();
      return;
    }
    const entryId = await sendUpdate(client, trip, body);
    if (entryId === null) return;
    sent.current = true;
    if (!online) {
      toast({ message: QUEUED_SENTENCE, tone: 'info' });
      finish();
      return;
    }
    const outcome = await waitForEntry(entryId);
    if (!mounted.current) {
      speak(outcome, 'edit');
      return;
    }
    if (outcome === 'queued') {
      toast({ message: QUEUED_SENTENCE, tone: 'info' });
      finish();
      return;
    }
    if (outcome.kind === 'refused') {
      sent.current = false;
      showRefusal(outcome.rejection);
      return;
    }
    toast({ message: UPDATED_SENTENCE });
    finish();
  };

  const { submit, busy } = useSubmit(
    async (values: TripFormValues) => {
      if (sent.current) return;
      if (intent === 'create') await create(values);
      else await edit(values);
    },
    { form, fieldOptions: { only: FORM_FIELDS } },
  );

  const remove = async () => {
    if (!trip) return;
    const sure = await confirm({
      title: 'Delete this trip?',
      message: 'The trip, its people and its guests are removed for good. This cannot be undone.',
      confirmLabel: 'Delete trip',
      cancelLabel: 'Keep trip',
      destructive: true,
    });
    if (!sure) return;
    const entryId = await sendDelete(client, trip);
    if (entryId === null) return;
    sent.current = true;
    setLeaving(true);
    toast({ message: online ? DELETED_SENTENCE : QUEUED_SENTENCE, tone: online ? 'success' : 'info' });
    replace(MANAGE_ROUTE);
  };

  const returnMin = departure !== '' ? departure : intent === 'create' ? todayYmd() : undefined;

  return (
    <>
      <FormScreen
        testID="trip-form"
        title={intent === 'create' ? 'New trip' : 'Edit trip'}
        dirty={(formState.isDirty || csv !== null) && !leaving}
        onClose={goBack}
        submitLabel={intent === 'create' ? 'Create trip' : 'Save changes'}
        submitting={busy || leaving}
        onSubmit={handleSubmit(submit)}
      >
        <Group>
          {!online ? (
            <View style={{ marginBottom: space.md }}>
              <OfflineBanner testID="trip-form-offline" status="offline" />
            </View>
          ) : null}

          <Section title="Trip" variant="small">
            <Card padded>
              <Controller
                control={control}
                name="name"
                render={({ field }) => (
                  <Field
                    ref={field.ref}
                    testID="trip-name"
                    label="Name"
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    error={errorOf('name')}
                    autoCapitalize="sentences"
                    autoComplete="off"
                    textContentType="none"
                    returnKeyType="next"
                  />
                )}
              />
              <Controller
                control={control}
                name="location"
                render={({ field }) => (
                  <Field
                    ref={field.ref}
                    testID="trip-location"
                    label="Where"
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    error={errorOf('location')}
                    autoCapitalize="sentences"
                    autoComplete="off"
                    textContentType="none"
                    returnKeyType="done"
                  />
                )}
              />
            </Card>
          </Section>

          <Section title="When" variant="small">
            <Card padded>
              <Controller
                control={control}
                name="departure_at"
                render={({ field }) => (
                  <DateTimeField
                    ref={field.ref}
                    testID="trip-departure"
                    label="Leaves"
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    error={errorOf('departure_at')}
                    minDate={intent === 'create' ? todayYmd() : undefined}
                  />
                )}
              />
              <Controller
                control={control}
                name="return_at"
                render={({ field }) => (
                  <DateTimeField
                    ref={field.ref}
                    testID="trip-return"
                    label="Returns"
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    error={errorOf('return_at')}
                    minDate={returnMin}
                  />
                )}
              />
            </Card>
          </Section>

          <Section title="Places" variant="small">
            <Card padded>
              <Controller
                control={control}
                name="max_participants"
                render={({ field }) => (
                  <View style={{ gap: space.sm }}>
                    <Stepper
                      testID="trip-places"
                      label="place"
                      value={field.value}
                      onChange={field.onChange}
                      min={PLACES_MIN}
                      max={PLACES_MAX}
                    />
                    <Text role="caption" tone="muted">
                      {intent === 'edit' && trip
                        ? `Staff and guests share the places. ${trip.participants_count} taken so far.`
                        : 'Staff and guests share the places.'}
                    </Text>
                    {errorOf('max_participants') ? (
                      <Text role="caption" tone="danger" testID="trip-places-error" accessibilityLiveRegion="polite">
                        {errorOf('max_participants')}
                      </Text>
                    ) : null}
                  </View>
                )}
              />
            </Card>
          </Section>

          <Section title="Who can see it" variant="small">
            <Card padded>
              <Controller
                control={control}
                name="visibility"
                render={({ field }) => (
                  <View style={{ gap: space.md }}>
                    <Segmented
                      testID="trip-visibility"
                      accessibilityLabel="Who can see the trip"
                      options={VISIBILITY_OPTIONS}
                      value={field.value}
                      onChange={(next) => field.onChange(next as Visibility)}
                    />
                    <View style={{ gap: space.xs }}>
                      <Text role="caption" tone="muted" testID="trip-visibility-private">
                        {PRIVATE_LINE}
                      </Text>
                      <Text role="caption" tone="muted" testID="trip-visibility-public">
                        {PUBLIC_LINE}
                      </Text>
                    </View>
                  </View>
                )}
              />
            </Card>
          </Section>

          {intent === 'create' ? (
            <Section title="Department" variant="small">
              <Card>
                <Controller
                  control={control}
                  name="for_department"
                  render={({ field }) => (
                    <Row
                      testID="trip-department-row"
                      icon="building"
                      iconTone="sky"
                      title="A trip for one department"
                      subtitle="Only people in that department are told about it."
                      chevron={false}
                      trailing={
                        <Switch
                          testID="trip-for-department"
                          accessibilityLabel="A trip for one department"
                          value={field.value}
                          onChange={(next) => {
                            field.onChange(next);
                            // The person's own department is the likeliest choice: start from it.
                            if (next && getValues('department').trim() === '' && own !== null) setValue('department', own, { shouldDirty: true });
                          }}
                        />
                      }
                    />
                  )}
                />
              </Card>
              {forDepartment ? (
                <Card padded style={{ marginTop: space.md }}>
                  <Controller
                    control={control}
                    name="department"
                    render={({ field }) => (
                      <DepartmentPicker value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={errorOf('department')} />
                    )}
                  />
                </Card>
              ) : null}
            </Section>
          ) : trip?.department ? (
            <Section title="Department" variant="small">
              <Card padded>
                <Text role="subhead" testID="trip-department-readonly">{`This trip is for the ${trip.department} department. It cannot be changed here.`}</Text>
              </Card>
            </Section>
          ) : null}

          {intent === 'create' ? (
            <>
              <Section title="Tell staff" variant="small">
                <Card>
                  <Controller
                    control={control}
                    name="notify"
                    render={({ field }) => (
                      <Row
                        testID="trip-notify-row"
                        icon="bell"
                        iconTone="sand"
                        title="Tell staff"
                        subtitle="Send an announcement when the trip is created."
                        chevron={false}
                        trailing={<Switch testID="trip-notify" accessibilityLabel="Tell staff" value={field.value} onChange={field.onChange} />}
                      />
                    )}
                  />
                </Card>
                {notify ? (
                  <Card padded style={{ marginTop: space.md }}>
                    <Controller
                      control={control}
                      name="notify_channel"
                      render={({ field }) => (
                        <View style={{ gap: space.sm }}>
                          <Text role="caption" tone="muted">
                            Send it by
                          </Text>
                          <ChipGroup
                            testID="trip-notify-channel"
                            accessibilityLabel="How to tell staff"
                            options={CHANNEL_OPTIONS}
                            value={field.value}
                            onChange={(next) => field.onChange(next as NotifyChannel)}
                          />
                          {visibility === 'Private' && !forDepartment ? (
                            <Text role="caption" tone="muted" testID="trip-notify-private-hint">
                              A private trip with no department sends no announcement. People are told one by one when you add them.
                            </Text>
                          ) : null}
                        </View>
                      )}
                    />
                  </Card>
                ) : null}
              </Section>

              <Section title="People" variant="small">
                <Card padded>
                  <View style={{ gap: space.sm }}>
                    <Text role="callout">Add people from a file (optional)</Text>
                    <Text role="caption" tone="muted">
                      {`A CSV or text file with a staff ID in the first column. The first ${CSV_MAX_LINES} lines are read.`}
                    </Text>
                    {csv ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                        <View style={{ flex: 1 }}>
                          <Text role="subhead" numberOfLines={1} testID="trip-csv-name">
                            {csv.name}
                          </Text>
                          {csv.size > 0 ? (
                            <Text role="caption" tone="muted">
                              {formatBytes(csv.size)}
                            </Text>
                          ) : null}
                        </View>
                        <GlassButton testID="trip-csv-remove" label="Remove" accessibilityLabel={`Remove ${csv.name}`} onPress={() => setCsv(null)} />
                      </View>
                    ) : (
                      <Button testID="trip-csv-choose" variant="secondary" size="sm" label="Choose a file" icon="clip" onPress={() => void pickCsv()} />
                    )}
                  </View>
                </Card>
              </Section>
            </>
          ) : (
            <Section title="Status" variant="small">
              <Card padded>
                <Controller
                  control={control}
                  name="status"
                  render={({ field }) => (
                    <View style={{ gap: space.md }}>
                      <Segmented
                        testID="trip-status"
                        accessibilityLabel="Trip status"
                        options={STATUS_OPTIONS}
                        value={field.value}
                        onChange={(next) => field.onChange(next as TripFormValues['status'])}
                      />
                      <Text role="caption" tone="muted" testID="trip-status-line">
                        {STATUS_LINES[status]}
                      </Text>
                    </View>
                  )}
                />
              </Card>
            </Section>
          )}

          {intent === 'edit' ? (
            <Section title="Danger zone" variant="small">
              <Card>
                <Row
                  testID="trip-delete"
                  icon="alert"
                  iconTone="fill"
                  title="Delete trip"
                  subtitle="Removes the trip, its people and its guests for good."
                  destructive
                  accessibilityLabel="Delete trip"
                  onPress={() => void remove()}
                />
              </Card>
            </Section>
          ) : null}
        </Group>
      </FormScreen>

      <ImportSummarySheet
        visible={summary !== null}
        title="Trip created"
        summary={summary?.summary ?? null}
        onClose={() => {
          const open = summary?.openId ?? null;
          setSummary(null);
          if (open !== null) replace(tripRoute(open));
          else goBack();
        }}
      />
    </>
  );
}
