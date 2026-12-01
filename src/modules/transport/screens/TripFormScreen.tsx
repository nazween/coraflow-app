import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';

import { todayYmd } from '@/features/datetime';
import { DateField, TimeField, currentMonth, isMonthKey, monthBounds } from '@/features/opskit';
import { isApiError } from '@/lib/api';
import { useOutbox } from '@/lib/outbox';
import { useCan } from '@/lib/modules';
import { requireOnline, useIsOnline } from '@/lib/net';
import { invalidateForNotice } from '@/lib/query';
import {
  ACTION_BAR_BOTTOM,
  Banner,
  Button,
  Card,
  ChipGroup,
  EmptyState,
  ErrorState,
  Field,
  FloatingActionBar,
  ForbiddenState,
  NavBar,
  OfflineBanner,
  Row,
  Screen,
  Section,
  SkeletonRow,
  Text,
  TextArea,
  confirm,
  haptic,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { TRANSPORT_MODULE, deleteTrip, updateTrip } from '../api';
import { FormScroll } from '../components/FormScroll';
import { dollars, hours, price } from '../format';
import {
  dayOf,
  failureSentence,
  findCachedTrip,
  firstParam,
  idOf,
  isForbiddenError,
  isMonthLockedError,
  monthOf,
  useGoBack,
  useTransportMonth,
  useTransportSettings,
} from '../hooks';
import { afterWriteKeys } from '../keys';
import {
  dropTrip,
  forgetEntry,
  mergeTripAnswer,
  queueTrip,
  queuedTripById,
  useBindTransportClient,
  valuesOfQueuedTrip,
  type QueuedTrip,
} from '../outbox';
import {
  changedTripFields,
  emptyTripFormValues,
  tripBody,
  tripEditSchemaOf,
  tripFormSchema,
  tripFormValuesOf,
  type NewTripBody,
  type TransportMonth,
  type Trip,
  type TripFormValues,
} from '../schemas';

export interface TripFormScreenProps {
  /** The `[id]` of the route: the trip to edit. Leave it out for a new trip. */
  id?: string | string[] | undefined;
  /** The `?month=YYYY-MM` of the route: the month the trip belongs to (there is no read of one trip). */
  month?: string | string[] | undefined;
  /** The `?date=YYYY-MM-DD` of the route: the day a new trip is on. Today when it is missing or is not a day. */
  date?: string | string[] | undefined;
  /** The `?from=<outbox entry>` of the route: a trip the server refused, to fix and send again. */
  from?: string | string[] | undefined;
}

type Intent = 'create' | 'edit' | 'fix';

/** The floating bar is a 54 pt button in 8 pt of glass. */
const ACTION_BAR_HEIGHT = 70;

const OFFLINE: ErrorLike = { code: 'network' };

const TITLE: Record<Intent, string> = { create: 'New trip', edit: 'Edit trip', fix: 'Fix this trip' };
const SUBMIT: Record<Intent, string> = { create: 'Save trip', edit: 'Save changes', fix: 'Send again' };

/** What the form may complain about under one of its fields, after the server's own answer. */
const FORM_FIELDS: ReadonlySet<string> = new Set(['date', 'departure', 'arrival', 'route', 'fuel_liters', 'rpm', 'guests', 'staff', 'department', 'remarks']);

const styles = StyleSheet.create({
  factsNote: { marginTop: -14 },
});

/**
 * `/m/transport/trip/new` and `/m/transport/trip/[id]` (TRN-03 and TRN-04): the trip form. The route, the date, the departure and
 * the arrival (the three the server requires, marked under their fields before anything is queued), the fuel, the RPM, the guests,
 * the staff, the department (chips from the settings) and the remarks.
 *
 * A new trip is logged at the jetty where the signal drops, so it is saved on the phone and sent by the outbox (`trip.create`):
 * at once with a connection, as soon as the phone is back online without one. An edit is online only and sends only what changed.
 * A trip that the server refused can be opened with `from`, fixed and sent again. In a locked month an edit is read only.
 */
export function TripFormScreen({ id: idParam, month: monthParam, date: dateParam, from: fromParam }: TripFormScreenProps) {
  const client = useBindTransportClient();
  const goBack = useGoBack();
  const { space } = useTheme();
  const canUse = useCan('transport.access');
  const id = idOf(idParam);
  const fixId = firstParam(fromParam);
  const outbox = useOutbox(TRANSPORT_MODULE);
  const fix = useMemo(() => (fixId === undefined ? null : queuedTripById(outbox.entries, fixId)), [outbox.entries, fixId]);
  const intent: Intent = fixId !== undefined ? 'fix' : id !== null ? 'edit' : 'create';

  const today = todayYmd();
  const hinted = monthOf(monthParam);
  const newDay = dayOf(dateParam) ?? fix?.body.date ?? today;
  // The month the form looks at: the one it was told about, else the one a month the phone has read holds the trip in, else the
  // running month (for an edit) or the month of the day a new trip starts on.
  const cached = useMemo(() => (intent === 'edit' && id !== null ? findCachedTrip(client, id) : null), [client, intent, id]);
  const lookIn = intent === 'edit' ? hinted ?? cached?.month ?? currentMonth() : hinted ?? (intent === 'fix' ? fix?.body.date.slice(0, 7) : newDay.slice(0, 7)) ?? today.slice(0, 7);
  const monthQuery = useTransportMonth(lookIn, canUse);

  // Once the trip is found it is kept for the life of the screen: saving or deleting changes the cache, and the form must not turn
  // into "not found" while it closes.
  const [held, setHeld] = useState<Trip | null>(null);
  const found = intent === 'edit' && id !== null ? (monthQuery.data?.trips.find((trip) => trip.id === id) ?? null) : null;
  if (found && held?.id !== found.id) setHeld(found);
  const trip = intent === 'edit' ? (held?.id === id ? held : found) : null;

  // The departments of the settings are the chips of the form, for a new trip and for an edit alike.
  const settingsQuery = useTransportSettings(canUse);
  const bounds = monthQuery.data && isMonthKey(monthQuery.data.month) ? monthBounds(monthQuery.data.month) : null;
  const locked = monthQuery.data?.locked === true;

  const nav = (onBack: () => void) => <NavBar testID="transport-trip-nav" title={TITLE[intent]} leading={{ icon: 'chev-l', label: 'Back', onPress: onBack }} />;

  if (!canUse) {
    return (
      <Screen testID="transport-trip-screen" navBar={nav(goBack)}>
        <ForbiddenState testID="transport-trip-forbidden" />
      </Screen>
    );
  }

  if (intent === 'edit' && !trip) {
    const error = monthQuery.error;
    if (monthQuery.isError && isForbiddenError(error)) {
      return (
        <Screen testID="transport-trip-screen" navBar={nav(goBack)}>
          <ForbiddenState testID="transport-trip-forbidden" />
        </Screen>
      );
    }
    if (monthQuery.isError || !monthQuery.isPending || monthQuery.fetchStatus === 'paused') {
      if (monthQuery.data) {
        // The month was read and does not hold the trip: it is gone.
        return (
          <Screen testID="transport-trip-screen" navBar={nav(goBack)}>
            <EmptyState
              testID="transport-trip-not-found"
              icon="boat"
              tone="sand"
              title="We can't find that trip"
              message="It may have been deleted, or it belongs to another month."
              action={{ label: 'Back to the log', onPress: goBack }}
            />
          </Screen>
        );
      }
      return (
        <Screen testID="transport-trip-screen" navBar={nav(goBack)}>
          <OfflineBanner testID="transport-trip-offline" status="offline" />
          <ErrorState
            testID="transport-trip-error"
            title="Couldn't load this trip"
            error={(monthQuery.isError ? error : OFFLINE) as ErrorLike}
            onRetry={() => void monthQuery.refetch()}
            retrying={monthQuery.isRefetching}
          />
        </Screen>
      );
    }
    return (
      <Screen testID="transport-trip-screen" navBar={nav(goBack)}>
        <SkeletonRow testID="transport-trip-skeleton" count={5} leading="none" lines={2} card style={{ marginHorizontal: space.gutter, marginTop: space.md }} />
      </Screen>
    );
  }

  const defaults: TripFormValues =
    intent === 'edit' && trip ? tripFormValuesOf(trip) : intent === 'fix' && fix ? valuesOfQueuedTrip(fix.body) : emptyTripFormValues(isMonthKey(lookIn) && newDay.slice(0, 7) !== lookIn ? `${lookIn}-01` : newDay);

  return (
    <TripForm
      // A new form for each trip and each fix, so what was typed never leaks from one to the next.
      key={`${intent}-${trip?.id ?? fix?.entry.id ?? 'new'}`}
      intent={intent}
      trip={trip}
      fix={fix}
      locked={locked}
      defaults={defaults}
      today={today}
      minDate={intent === 'edit' ? bounds?.start : undefined}
      maxDate={intent === 'edit' ? bounds?.end : undefined}
      departments={settingsQuery.data?.departments}
      refetchMonth={() => monthQuery.refetch()}
    />
  );
}

interface TripFormProps {
  intent: Intent;
  trip: Trip | null;
  fix: QueuedTrip | null;
  /** The month is locked: an edit is read only, and a new trip cannot be added. */
  locked: boolean;
  /** Reads the month again: the banner of a locked month offers it, for when the month was unlocked elsewhere. */
  refetchMonth: () => Promise<{ data?: TransportMonth | undefined }>;
  defaults: TripFormValues;
  today: string;
  minDate?: string;
  maxDate?: string;
  /** The departments of the settings, for the chips. Undefined while they load or when they could not be read. */
  departments: string[] | undefined;
}

function TripForm({ intent, trip, fix, locked, refetchMonth, defaults, today, minDate, maxDate, departments }: TripFormProps) {
  const client = useBindTransportClient();
  const goBack = useGoBack();
  const online = useIsOnline();
  const outbox = useOutbox();
  const { space } = useTheme();

  // An edit lets a time the website left blank stay blank (it is not sent); a new trip needs the date and both times.
  const schema = useMemo(() => (intent === 'edit' && trip ? tripEditSchemaOf(trip) : tripFormSchema), [intent, trip]);
  const form = useForm<TripFormValues>({ resolver: zodResolver(schema), defaultValues: defaults, mode: 'onSubmit', reValidateMode: 'onChange' });
  const { control, handleSubmit, formState, setError } = form;
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null);
  // Set before anything is awaited, so a second press while the first is still running starts nothing.
  const working = useRef(false);
  const asking = useRef(false);
  // The trip is stored on the phone, or saved: the screen is on its way out, and a press during the closing animation saves nothing.
  const [done, setDone] = useState(false);
  // The month was locked elsewhere while the form was open, and the server said so.
  const [lockedNow, setLockedNow] = useState<string | null>(null);
  const readOnly = intent === 'edit' && (locked || lockedNow !== null);
  const [checking, setChecking] = useState(false);
  const dirty = formState.isDirty;

  /** Reads the month again. When the server says it is open now, the form opens with it. */
  const checkMonth = async (): Promise<void> => {
    if (checking) return;
    setChecking(true);
    try {
      const result = await refetchMonth();
      if (result.data?.locked === false) setLockedNow(null);
    } catch {
      // The month could not be read again. The banner stays, as it should while nobody knows better.
    } finally {
      setChecking(false);
    }
  };

  const say = (error: unknown): void => {
    void haptic('error');
    toast({ message: failureSentence(error), tone: 'danger' });
  };

  /** A 422 of the server goes under the fields it names; anything else is said. Answers whether something was said. */
  const refuse = (error: unknown): void => {
    if (isMonthLockedError(error)) {
      setLockedNow(failureSentence(error));
      void haptic('error');
      return;
    }
    if (isApiError(error) && error.fields) {
      let placed = false;
      for (const [name, messages] of Object.entries(error.fields)) {
        if (FORM_FIELDS.has(name) && messages[0]) {
          setError(name as keyof TripFormValues, { type: 'server', message: messages[0] });
          placed = true;
        }
      }
      if (placed) {
        void haptic('error');
        return;
      }
    }
    say(error);
  };

  /** An edit: sends only what changed, online, and puts the server's answer into the month. */
  const saveEdit = async (values: TripFormValues): Promise<void> => {
    if (!trip || !requireOnline(() => undefined, { toast })) return;
    const patch = changedTripFields(trip, values, departments);
    if (Object.keys(patch).length === 0) {
      toast({ message: 'Nothing to save.', tone: 'info' });
      setDone(true);
      goBack();
      return;
    }
    try {
      const answer = await updateTrip(trip.id, patch);
      mergeTripAnswer(client, answer.data);
      void invalidateForNotice(client, afterWriteKeys());
      void haptic('success');
      toast({ message: 'Trip updated', tone: 'success' });
      setDone(true);
      goBack();
    } catch (error) {
      refuse(error);
    }
  };

  /** Checks what was typed, then queues the trip on the phone (a new one, or one that was refused and is fixed) or saves the edit. */
  const save = handleSubmit(async (values) => {
    if (intent === 'edit') {
      await saveEdit(values);
      return;
    }
    const entryId = await queueTrip(client, tripBody(values, departments));
    // The phone could not save it: the toast has said so; the form stays open to try again.
    if (entryId === null) return;
    // The trip that was refused is replaced by this one.
    if (fix) await forgetEntry(fix.entry.id);
    if (!online) toast({ message: "Saved on this phone. It sends when you're back online.", tone: 'info', icon: 'cloud-off' });
    else void haptic('success');
    setDone(true);
    goBack();
  });

  /** One press of Save: a second press while the first is still running, or once the trip is stored, starts nothing. */
  const pressSave = (): void => {
    if (working.current || done) return;
    working.current = true;
    setBusy('save');
    void save().finally(() => {
      working.current = false;
      setBusy(null);
    });
  };

  const remove = async (): Promise<void> => {
    // Once the trip is deleted the screen is on its way out: a second tap during the closing animation asks nothing and sends nothing.
    if (!trip || done || working.current || !requireOnline(() => undefined, { toast })) return;
    const yes = await confirm({
      title: 'Delete this trip?',
      message: 'It comes off the log for everyone and its litres go back on the tank. This cannot be undone.',
      confirmLabel: 'Delete',
      cancelLabel: 'Keep the trip',
      destructive: true,
    });
    if (!yes || working.current) return;
    working.current = true;
    setBusy('delete');
    try {
      await deleteTrip(trip.id);
      dropTrip(client, trip);
      void invalidateForNotice(client, afterWriteKeys());
      void haptic('success');
      toast({ message: 'Trip deleted', tone: 'success' });
      setDone(true);
      goBack();
    } catch (error) {
      refuse(error);
    } finally {
      working.current = false;
      setBusy(null);
    }
  };

  /** Closes at once for a clean form, or after the person agrees to throw their changes away. */
  const requestClose = useCallback(async () => {
    if (working.current) return;
    if (!dirty) {
      goBack();
      return;
    }
    if (asking.current) return;
    asking.current = true;
    try {
      const leave = await confirm({
        title: intent === 'edit' ? 'Discard your changes?' : 'Discard this trip?',
        message: 'What you entered will be lost.',
        confirmLabel: 'Discard',
        cancelLabel: 'Keep editing',
        destructive: true,
      });
      if (leave) goBack();
    } finally {
      asking.current = false;
    }
  }, [dirty, goBack, intent]);

  // The Android back button asks the same question when there is something to lose.
  useEffect(() => {
    if (!dirty && !busy) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!busy) void requestClose();
      return true;
    });
    return () => subscription.remove();
  }, [dirty, busy, requestClose]);

  const errorOf = (name: keyof TripFormValues) => {
    const error = formState.errors[name];
    return typeof error?.message === 'string' ? error.message : undefined;
  };

  // A department the trip already has, which is no longer on the list, stays selectable so the form shows what is stored.
  const department = formState.defaultValues?.department ?? '';
  const options = useMemo(() => {
    const names = departments ?? [];
    const extra = department !== '' && !names.includes(department) ? [department] : [];
    return [{ value: '', label: 'No department' }, ...[...names, ...extra].map((name) => ({ value: name, label: name }))];
  }, [departments, department]);

  const submitDisabled = (intent === 'edit' && !online) || (intent !== 'edit' && locked);
  const footnote =
    intent === 'edit'
      ? !online
        ? 'Changes to a trip need a connection.'
        : undefined
      : !online
        ? "You're offline. The trip is saved on this phone and sends when you're back online."
        : undefined;

  return (
    <Screen
      testID="transport-trip-screen"
      navBar={<NavBar testID="transport-trip-nav" title={TITLE[intent]} leading={{ icon: 'chev-l', label: 'Back', onPress: () => void requestClose() }} />}
      // The form scrolls by itself, so the action bar and the footnote below it float over the bottom of the screen.
      scroll="list"
      bottomInset={readOnly ? 0 : ACTION_BAR_BOTTOM + ACTION_BAR_HEIGHT + space.lg}
    >
      <FormScroll testID="transport-trip-scroll" paddingHorizontal={space.gutter} paddingTop={space.sm} gap={space.md}>
        {!online ? <OfflineBanner testID="transport-trip-offline" status="offline" pendingCount={outbox.pending} /> : null}

        {readOnly || (intent !== 'edit' && locked) ? (
          <Banner
            testID="transport-trip-locked"
            tone="warn"
            icon="lock"
            title="Month locked"
            message={
              lockedNow ??
              (intent === 'edit' ? "This month is read only, so this trip can't be changed or deleted." : "This month is locked, so a trip can't be added to it.")
            }
            action={{ label: 'Check again', onPress: () => void checkMonth(), loading: checking }}
          />
        ) : null}

        <Section title="The run" variant="small">
          <Card padded>
            <Controller
              control={control}
              name="route"
              render={({ field }) => (
                <Field
                  ref={field.ref}
                  testID="transport-trip-route"
                  label="Route"
                  placeholder="For example, resort to airport"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('route')}
                  disabled={readOnly}
                  maxLength={MAX_NAME_PLUS}
                  autoCapitalize="sentences"
                  autoComplete="off"
                  textContentType="none"
                  returnKeyType="next"
                />
              )}
            />
            <Controller
              control={control}
              name="date"
              render={({ field }) => (
                <DateField
                  ref={field.ref}
                  testID="transport-trip-date"
                  label="Date"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('date')}
                  disabled={readOnly}
                  clearable
                  minDate={minDate}
                  maxDate={maxDate}
                  today={today}
                />
              )}
            />
            <Controller
              control={control}
              name="departure"
              render={({ field }) => (
                <TimeField
                  ref={field.ref}
                  testID="transport-trip-departure"
                  label="Departure"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('departure')}
                  disabled={readOnly}
                  minuteStep={1}
                />
              )}
            />
            <Controller
              control={control}
              name="arrival"
              render={({ field }) => (
                <TimeField
                  ref={field.ref}
                  testID="transport-trip-arrival"
                  label="Arrival"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('arrival')}
                  disabled={readOnly}
                  minuteStep={1}
                />
              )}
            />
          </Card>
        </Section>

        <Section title="Fuel and people" variant="small">
          <Card padded>
            <Controller
              control={control}
              name="fuel_liters"
              render={({ field }) => (
                <Field
                  ref={field.ref}
                  testID="transport-trip-fuel"
                  label="Fuel used (L)"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('fuel_liters')}
                  disabled={readOnly}
                  keyboardType="decimal-pad"
                  autoComplete="off"
                  textContentType="none"
                  returnKeyType="next"
                />
              )}
            />
            <Controller
              control={control}
              name="rpm"
              render={({ field }) => (
                <Field
                  ref={field.ref}
                  testID="transport-trip-rpm"
                  label="RPM"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('rpm')}
                  disabled={readOnly}
                  keyboardType="number-pad"
                  autoComplete="off"
                  textContentType="none"
                  returnKeyType="next"
                />
              )}
            />
            <Controller
              control={control}
              name="guests"
              render={({ field }) => (
                <Field
                  ref={field.ref}
                  testID="transport-trip-guests"
                  label="Guests"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('guests')}
                  disabled={readOnly}
                  keyboardType="number-pad"
                  autoComplete="off"
                  textContentType="none"
                  returnKeyType="next"
                />
              )}
            />
            <Controller
              control={control}
              name="staff"
              render={({ field }) => (
                <Field
                  ref={field.ref}
                  testID="transport-trip-staff"
                  label="Staff on board"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('staff')}
                  disabled={readOnly}
                  keyboardType="number-pad"
                  autoComplete="off"
                  textContentType="none"
                  returnKeyType="done"
                />
              )}
            />
          </Card>
        </Section>

        <Section title="Department" variant="small">
          {departments ? (
            <Card padded>
              <Controller
                control={control}
                name="department"
                render={({ field }) => (
                  <ChipGroup testID="transport-trip-departments" accessibilityLabel="Department" options={options} value={field.value} onChange={field.onChange} disabled={readOnly} />
                )}
              />
            </Card>
          ) : (
            <Card padded>
              <Controller
                control={control}
                name="department"
                render={({ field }) => (
                  <Field
                    ref={field.ref}
                    testID="transport-trip-department-text"
                    label="Department"
                    hint="The department list didn't load. Type the department, or leave it empty."
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    error={errorOf('department')}
                    disabled={readOnly}
                    autoCapitalize="characters"
                    maxLength={MAX_NAME_PLUS}
                    autoComplete="off"
                    textContentType="none"
                    returnKeyType="done"
                  />
                )}
              />
            </Card>
          )}
        </Section>

        <Section title="Remarks" variant="small">
          <Card padded>
            <Controller
              control={control}
              name="remarks"
              render={({ field }) => (
                <TextArea
                  ref={field.ref}
                  testID="transport-trip-remarks"
                  label="Remarks"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('remarks')}
                  disabled={readOnly}
                  maxLength={MAX_REMARKS_PLUS}
                />
              )}
            />
          </Card>
        </Section>

        {trip ? (
          <Section title="Worked out by the server" variant="small">
            <Card testID="transport-trip-facts">
              <Row title="Engine hours" value={trip.engine_hours > 0 ? hours(trip.engine_hours) : '–'} />
              <Row title="Price per litre" value={price(trip.fuel_cost_per_liter)} />
              <Row title="Fuel cost" value={trip.fuel_cost > 0 ? dollars(trip.fuel_cost) : '–'} />
            </Card>
            <Text role="caption" tone="muted" style={styles.factsNote}>
              These follow the times and the litres. They change when the trip is saved.
            </Text>
          </Section>
        ) : null}

        {intent === 'edit' && !readOnly ? (
          <Button testID="transport-trip-delete" label="Delete trip" variant="danger" icon="x-circle" block onPress={() => void remove()} />
        ) : null}
      </FormScroll>

      {readOnly ? null : (
        <FloatingActionBar
          testID="transport-trip-bar"
          secondary={{ label: 'Cancel', onPress: () => void requestClose(), disabled: busy !== null }}
          primary={{ label: SUBMIT[intent], icon: 'check', onPress: pressSave, loading: busy === 'save', loadingLabel: 'Saving', disabled: submitDisabled }}
        />
      )}
      {footnote && !readOnly ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: ACTION_BAR_BOTTOM + ACTION_BAR_HEIGHT, paddingHorizontal: space.gutter }}>
          <Text role="caption" tone="muted" style={{ textAlign: 'center' }}>
            {footnote}
          </Text>
        </View>
      ) : null}
    </Screen>
  );
}

/** A little over the server's limit, so the rule can be explained instead of the text being cut off. */
const MAX_NAME_PLUS = 255 + 20;
const MAX_REMARKS_PLUS = 500 + 20;

export type { NewTripBody };
