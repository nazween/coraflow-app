import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, type UseFormReturn } from 'react-hook-form';
import { useRouter } from 'expo-router';

import { todayYmd } from '@/features/datetime';
import { StaffPicker, applyFieldErrors, useSubmit, FormScreen, type Person } from '@/features/workflow';
import { useCan } from '@/lib/modules';
import type { OutboxEntry } from '@/lib/outbox';
import { Banner, Card, EmptyState, ErrorState, ForbiddenState, Group, LinkButton, Row, SkeletonRow, toast, useTheme, type ErrorLike } from '@/ui';

import { changedFields, searchColleagues } from '../api';
import { FIELD_NAMES, PassFields } from '../components/PassFields';
import { StateFrame } from '../components/StateFrame';
import { HUB_ROUTE, fallbackForm, isForbiddenError, isNotFoundError, useGoBack, usePass, usePassFormData, useRefusedEntry } from '../hooks';
import { dismissEntry, sendCreate, sendUpdate, useBindExitPassClient } from '../outbox';
import { rejectionOf } from '../rejections';
import { makePassFormSchema, type PassFormValues } from '../schemas';
import type { CreateBody, ExitPass, PassForm } from '../types';

export const OPEN_PASS_BANNER = 'You already have a pass waiting for your HOD. You can change it here.';

export interface PassFormScreenProps {
  /** Edit this pass (the route `/m/exit_pass/[id]/edit`). Without it the screen is "New pass". */
  passId?: number | null;
  /** The id of a refused outbox entry: the form reopens with its values and the server's sentence (`/new?retry=<id>`). */
  retryId?: string;
}

/**
 * The form of an exit pass (EXP-02, EXP-03, EXP-15):
 *  - **new**: departure and return days, destination, transfer and leave type, and with `exit_pass.create_for_others` a "For" row
 *    that opens a single-person picker. "Send for approval" saves the request on the phone (the outbox) and goes back: the hub
 *    shows it as a "Sending" row at once.
 *  - **open pass**: when the server says the person already has a pass waiting for the HOD, the form opens that pass for editing
 *    with a banner, as the website does, instead of making a second one.
 *  - **edit**: the same form for one pass (`/[id]/edit`), while it waits for the HOD.
 *  - **retry**: the values of a request the server refused, with its sentence (and a 422's messages under the fields).
 * A write is never sent from here: it goes to the outbox, so it also works with no connection.
 */
export function PassFormScreen({ passId = null, retryId }: PassFormScreenProps) {
  useBindExitPassClient();
  const canCreate = useCan('exit_pass.create');
  const goBack = useGoBack(passId ? `${HUB_ROUTE}/${passId}` : HUB_ROUTE);

  if (!canCreate) {
    return (
      <StateFrame title="Exit pass" onBack={goBack} testID="exit-pass-form-forbidden-screen">
        <ForbiddenState testID="exit-pass-form-forbidden" />
      </StateFrame>
    );
  }
  return passId !== null ? <EditLoader passId={passId} onClose={goBack} /> : <NewLoader retryId={retryId} onClose={goBack} />;
}

// ---------------------------------------------------------------------------------------------------------
// Loading: which form is it?
// ---------------------------------------------------------------------------------------------------------

function Loading({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <StateFrame title={title} onBack={onClose} testID="exit-pass-form-loading">
      <SkeletonRow testID="exit-pass-form-skeleton" count={4} leading="none" lines={2} card />
    </StateFrame>
  );
}

function EditLoader({ passId, onClose }: { passId: number; onClose: () => void }) {
  const canForOthers = useCan('exit_pass.create_for_others');
  const pass = usePass(passId);
  const { form } = usePassFormData(false);

  if (pass.data === undefined) {
    if (pass.isError) {
      const forbidden = isForbiddenError(pass.error);
      const missing = isNotFoundError(pass.error);
      return (
        <StateFrame title="Edit exit pass" onBack={onClose} testID="exit-pass-form-error-screen">
          {forbidden ? (
            <ForbiddenState testID="exit-pass-form-forbidden" />
          ) : missing ? (
            <EmptyState testID="exit-pass-form-missing" icon="exit" title="We couldn't find that pass" message="It may have been withdrawn." />
          ) : (
            <ErrorState testID="exit-pass-form-error" error={pass.error as ErrorLike} onRetry={() => void pass.refetch()} retrying={pass.isRefetching} />
          )}
        </StateFrame>
      );
    }
    return <Loading title="Edit exit pass" onClose={onClose} />;
  }

  const found = pass.data.data;
  if (!found.can.edit) {
    return (
      <StateFrame title="Edit exit pass" onBack={onClose} testID="exit-pass-form-locked-screen">
        <EmptyState
          testID="exit-pass-form-locked"
          icon="clock"
          title="This pass can't be changed now"
          message="It can only be changed while it waits for your head of department."
          action={{ label: 'Back to the pass', onPress: onClose }}
        />
      </StateFrame>
    );
  }
  return <PassFormBody mode="edit" form={form ?? fallbackForm(canForOthers)} pass={found} onClose={onClose} />;
}

/** Which form a "New pass" opening shows. It is decided once, when the screen first has what it needs. */
type Opening = { mode: 'retry'; entry: OutboxEntry } | { mode: 'edit'; pass: ExitPass } | { mode: 'new' };

function NewLoader({ retryId, onClose }: { retryId?: string; onClose: () => void }) {
  const canForOthers = useCan('exit_pass.create_for_others');
  const { form, ready } = usePassFormData(true);
  const refused = useRefusedEntry(retryId);
  const canDecide = ready && (retryId === undefined || refused.loaded);
  const data = form ?? fallbackForm(canForOthers);

  // The choice between a new pass, the open pass and a refused request is made once per opening and kept. The form's answer can
  // come late or again (after the wait gives up, when the connection returns, after any exit pass notice), and switching then
  // would turn what the person typed into an edit of their own open pass, or an edit into a second new pass.
  const [opening, setOpening] = useState<Opening | null>(null);
  if (opening === null && canDecide) {
    setOpening(
      refused.entry
        ? { mode: 'retry', entry: refused.entry }
        : data.open_pass && data.open_pass.can.edit
          ? { mode: 'edit', pass: data.open_pass }
          : { mode: 'new' },
    );
  }

  if (opening === null) return <Loading title="New exit pass" onClose={onClose} />;
  if (opening.mode === 'retry') return <PassFormBody key="retry" mode="retry" form={data} entry={opening.entry} onClose={onClose} />;
  if (opening.mode === 'edit') {
    return <PassFormBody key={`edit-${opening.pass.id}`} mode="edit" opened form={data} pass={opening.pass} onClose={onClose} />;
  }
  return <PassFormBody key="new" mode="new" form={data} onClose={onClose} />;
}

// ---------------------------------------------------------------------------------------------------------
// The form
// ---------------------------------------------------------------------------------------------------------

interface BodyProps {
  mode: 'new' | 'edit' | 'retry';
  form: PassForm;
  /** The pass being edited. */
  pass?: ExitPass;
  /** True when the screen opened the person's open pass by itself (the banner says so). */
  opened?: boolean;
  /** The refused request whose values the form shows again. */
  entry?: OutboxEntry;
  onClose: () => void;
}

function valuesOfEntry(entry: OutboxEntry): { values: PassFormValues; forStaffId: string | null } {
  const body = (typeof entry.body === 'object' && entry.body !== null ? entry.body : {}) as Partial<CreateBody>;
  return {
    values: {
      departure_date: body.departure_date ?? '',
      return_date: body.return_date ?? '',
      destination: body.destination ?? '',
      transfer_mode: body.transfer_mode ?? '',
      leave_type: body.leave_type ?? '',
    },
    forStaffId: typeof body.for_staff_id === 'string' && body.for_staff_id !== '' ? body.for_staff_id : null,
  };
}

function PassFormBody({ mode, form, pass, opened = false, entry, onClose }: BodyProps) {
  const client = useBindExitPassClient();
  const router = useRouter();
  const canForOthers = useCan('exit_pass.create_for_others');
  const { space } = useTheme();
  const editing = mode === 'edit' && pass !== undefined;
  const refusal = useMemo(() => (entry ? rejectionOf(entry) : null), [entry]);
  const fromEntry = useMemo(() => (entry ? valuesOfEntry(entry) : null), [entry]);
  const today = form.today || todayYmd();

  const [forPerson, setForPerson] = useState<Person | null>(() =>
    fromEntry?.forStaffId ? { id: null, staff_id: fromEntry.forStaffId, name: fromEntry.forStaffId } : null,
  );
  const [picking, setPicking] = useState(false);
  const forRef = useRef<View>(null);

  const schema = useMemo(() => makePassFormSchema({ today, originalDeparture: pass?.departure_date }), [today, pass?.departure_date]);
  const formApi: UseFormReturn<PassFormValues> = useForm<PassFormValues>({
    resolver: zodResolver(schema),
    defaultValues: editing
      ? {
          departure_date: pass.departure_date,
          return_date: pass.return_date,
          destination: pass.destination,
          transfer_mode: pass.transfer_mode,
          leave_type: pass.leave_type,
        }
      : (fromEntry?.values ?? { departure_date: '', return_date: '', destination: '', transfer_mode: '', leave_type: '' }),
  });

  // The messages a 422 left for the fields go under the inputs, once, when the form reopens with the refused values.
  const placed = useRef(false);
  useEffect(() => {
    if (placed.current || !refusal || Object.keys(refusal.fields).length === 0) return;
    placed.current = true;
    applyFieldErrors(formApi, { fields: refusal.fields }, { only: FIELD_NAMES });
  }, [formApi, refusal]);
  const forError = refusal?.fields.for_staff_id?.[0];

  const { submit, busy } = useSubmit(
    async (values: PassFormValues) => {
      if (editing) {
        const changes = changedFields(pass, values);
        if (Object.keys(changes).length === 0) {
          onClose();
          return;
        }
        if (await sendUpdate(client, pass, changes)) {
          toast({ message: 'Saved. Sending your change.' });
          onClose();
        }
        return;
      }
      const id = await sendCreate(client, values, forPerson?.staff_id);
      if (id === null) return;
      // The refused request this form came from is replaced by the new one.
      if (entry) await dismissEntry(entry.id);
      toast({ message: 'Saved. Sending your request.' });
      onClose();
    },
    { form: formApi, fieldOptions: { only: FIELD_NAMES } },
  );

  const openPass = form.open_pass;
  const showFor = canForOthers && !editing;
  const title = editing ? 'Edit exit pass' : 'New exit pass';

  return (
    <>
      <FormScreen
        testID="exit-pass-form"
        title={title}
        dirty={formApi.formState.isDirty || (forPerson?.staff_id ?? null) !== (fromEntry?.forStaffId ?? null)}
        onClose={onClose}
        submitLabel={editing ? 'Save changes' : 'Send for approval'}
        submitting={busy}
        onSubmit={formApi.handleSubmit(submit)}
        footnote={editing ? undefined : 'Your head of department approves first, then Human Resources.'}
      >
        {mode === 'edit' && opened ? (
          <Group>
            <Banner testID="exit-pass-open-pass-banner" tone="warn" icon="info" title={OPEN_PASS_BANNER} />
          </Group>
        ) : null}

        {refusal ? (
          <Group>
            <Banner
              testID="exit-pass-refused-banner"
              tone="danger"
              title="This pass wasn't sent"
              message={refusal.message}
              action={
                refusal.reason === 'open_pass_exists' && openPass
                  ? { label: 'Open the waiting pass', onPress: () => router.replace(`${HUB_ROUTE}/${openPass.id}/edit` as never) }
                  : undefined
              }
            />
          </Group>
        ) : null}

        {showFor ? (
          <Group>
            <Card>
              <Row
                ref={forRef}
                testID="exit-pass-for-row"
                icon="people"
                iconTone="sky"
                title="For"
                value={forPerson ? forPerson.name : 'Myself'}
                accessibilityHint="Choose someone else to make the pass for"
                onPress={() => setPicking(true)}
              />
            </Card>
            {forError ? (
              <Banner testID="exit-pass-for-error" tone="danger" title={forError} style={{ marginTop: space.sm }} />
            ) : null}
            {forPerson ? <LinkButton testID="exit-pass-for-me" label="Make it for me" size="sm" onPress={() => setForPerson(null)} /> : null}
          </Group>
        ) : null}

        <PassFields
          control={formApi.control}
          setValue={formApi.setValue}
          getValues={formApi.getValues}
          clearErrors={formApi.clearErrors}
          leaveTypes={form.leave_types}
          transferModes={form.transfer_modes}
          today={today}
          disabled={busy}
        />
      </FormScreen>

      {showFor ? (
        <StaffPicker
          testID="exit-pass-for-picker"
          visible={picking}
          onClose={() => setPicking(false)}
          opener={forRef}
          mode="single"
          selected={forPerson ? [forPerson] : []}
          onPick={setForPerson}
          search={searchColleagues}
          title="Who is it for?"
          subtitle="People you can ask for"
        />
      ) : null}
    </>
  );
}

/** The screen of the route /m/exit_pass/[id]/edit: a pass id that is not a number is a missing pass, never a new form. */
export function EditPassScreen({ id }: { id: number | null }) {
  const goBack = useGoBack(HUB_ROUTE);
  if (id === null) {
    return (
      <StateFrame title="Edit exit pass" onBack={goBack} testID="exit-pass-form-missing-screen">
        <EmptyState testID="exit-pass-form-missing" icon="exit" title="We couldn't find that pass" message="It may have been withdrawn." />
      </StateFrame>
    );
  }
  return <PassFormScreen passId={id} />;
}
