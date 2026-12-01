import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';

import { todayYmd } from '@/features/datetime';
import { FormScreen, ParticipantList, StaffPicker, applyFieldErrors, useSubmit, type Person } from '@/features/workflow';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import type { OutboxEntry } from '@/lib/outbox';
import { Banner, Card, ForbiddenState, GlassButton, Group, Row, Section, SkeletonRow, Text, toast, useTheme } from '@/ui';

import { searchColleagues } from '../api';
import { FIELD_NAMES, PassFields } from '../components/PassFields';
import { ResultSheet } from '../components/ResultSheet';
import { StateFrame } from '../components/StateFrame';
import { HUB_ROUTE, fallbackForm, useGoBack, usePassFormData, useRefusedEntry } from '../hooks';
import { dismissEntry, sendOnBehalf, useBindExitPassClient, watchOnBehalf, type OnBehalfOutcome } from '../outbox';
import { rejectionOf } from '../rejections';
import { ON_BEHALF_MAX, makePassFormSchema, peopleProblem, type PassFormValues } from '../schemas';
import type { OnBehalfBody, OnBehalfResult, PassForm } from '../types';

/** How long the screen waits for the server's answer before it lets the request go on by itself. */
export const ON_BEHALF_WAIT_MS = 20_000;
export const QUEUED_MESSAGE = 'Saved on this phone. It will be sent when you are back online.';

export interface OnBehalfScreenProps {
  /** The id of a refused request: the form reopens with its people and values (`/on-behalf?retry=<id>`). */
  retryId?: string;
}

function waitForAnswer(entryId: string, ms: number): Promise<OnBehalfOutcome | 'queued'> {
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = watchOnBehalf(entryId, (outcome) => {
      if (timer) clearTimeout(timer);
      resolve(outcome);
    });
    timer = setTimeout(() => {
      stop();
      resolve('queued');
    }, ms);
  });
}

/**
 * A pass for several people at once (EXP-04): the people (up to 30, from the colleagues the server allows) and the same form as a
 * single pass. The request goes to the outbox like any write; while the phone is online the screen waits for the answer and shows
 * it in a result sheet ("2 passes created. 1 skipped: already has a pass waiting."), because the server decides each person on
 * their own. Without a connection the request waits on the phone, and its result arrives as a toast when it has been sent.
 */
export function OnBehalfScreen({ retryId }: OnBehalfScreenProps) {
  useBindExitPassClient();
  const allowed = useCan('exit_pass.create_for_others');
  const goBack = useGoBack(HUB_ROUTE);
  const { form } = usePassFormData(false);
  const refused = useRefusedEntry(retryId);

  if (!allowed) {
    return (
      <StateFrame title="Request for other people" onBack={goBack} testID="exit-pass-on-behalf-forbidden-screen">
        <ForbiddenState testID="exit-pass-on-behalf-forbidden" />
      </StateFrame>
    );
  }
  if (retryId !== undefined && !refused.loaded) {
    return (
      <StateFrame title="Request for other people" onBack={goBack} testID="exit-pass-on-behalf-loading">
        <SkeletonRow count={3} leading="none" lines={2} card />
      </StateFrame>
    );
  }
  return <OnBehalfForm form={form ?? fallbackForm(true)} entry={refused.entry ?? undefined} onClose={goBack} />;
}

function peopleOfEntry(entry: OutboxEntry | undefined): Person[] {
  const body = (typeof entry?.body === 'object' && entry.body !== null ? entry.body : {}) as Partial<OnBehalfBody>;
  return Array.isArray(body.staff_ids) ? body.staff_ids.map((id) => ({ id: null, staff_id: id, name: id })) : [];
}

function OnBehalfForm({ form, entry, onClose }: { form: PassForm; entry?: OutboxEntry; onClose: () => void }) {
  const client = useBindExitPassClient();
  const { space } = useTheme();
  const online = useIsOnline();
  const today = form.today || todayYmd();
  const refusal = useMemo(() => (entry ? rejectionOf(entry) : null), [entry]);
  const initialPeople = useMemo(() => peopleOfEntry(entry), [entry]);
  const initialValues = useMemo<PassFormValues>(() => {
    const body = (typeof entry?.body === 'object' && entry.body !== null ? entry.body : {}) as Partial<OnBehalfBody>;
    return {
      departure_date: body.departure_date ?? '',
      return_date: body.return_date ?? '',
      destination: body.destination ?? '',
      transfer_mode: body.transfer_mode ?? '',
      leave_type: body.leave_type ?? '',
    };
  }, [entry]);

  const [people, setPeople] = useState<Person[]>(initialPeople);
  const [peopleError, setPeopleError] = useState<string | null>(refusal?.fields.staff_ids?.[0] ?? null);
  const [picking, setPicking] = useState(false);
  const [refusedNow, setRefusedNow] = useState<string | null>(null);
  const [result, setResult] = useState<{ result: OnBehalfResult; names: Map<string, string> } | null>(null);
  const pickerRef = useRef<View>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const schema = useMemo(() => makePassFormSchema({ today }), [today]);
  const formApi = useForm<PassFormValues>({ resolver: zodResolver(schema), defaultValues: initialValues });

  const placed = useRef(false);
  useEffect(() => {
    if (placed.current || !refusal || Object.keys(refusal.fields).length === 0) return;
    placed.current = true;
    applyFieldErrors(formApi, { fields: refusal.fields }, { only: FIELD_NAMES });
  }, [formApi, refusal]);

  const { submit, busy } = useSubmit(
    async (values: PassFormValues) => {
      const problem = peopleProblem(people.length);
      setPeopleError(problem);
      if (problem) return;
      setRefusedNow(null);

      const id = await sendOnBehalf(client, people.map((person) => person.staff_id), values);
      if (id === null) return;
      if (entry) await dismissEntry(entry.id);
      if (!online) {
        toast({ message: QUEUED_MESSAGE });
        onClose();
        return;
      }
      const outcome = await waitForAnswer(id, ON_BEHALF_WAIT_MS);
      if (!mounted.current) return;
      if (outcome === 'queued') {
        toast({ message: QUEUED_MESSAGE });
        onClose();
        return;
      }
      if (outcome.kind === 'done') {
        setResult({ result: outcome.result, names: new Map(people.map((person) => [person.staff_id.toLowerCase(), person.name])) });
        return;
      }
      // The server refused the whole request: say why here, and forget the entry (the screen already shows it).
      await dismissEntry(id);
      setRefusedNow(outcome.rejection.message);
      if (outcome.rejection.fields.staff_ids?.[0]) setPeopleError(outcome.rejection.fields.staff_ids[0]);
      applyFieldErrors(formApi, { fields: outcome.rejection.fields }, { only: FIELD_NAMES });
    },
    { form: formApi, fieldOptions: { only: FIELD_NAMES } },
  );

  const remove = (person: Person) => setPeople((current) => current.filter((candidate) => candidate.staff_id !== person.staff_id));
  const count = people.length;

  return (
    <>
      <FormScreen
        testID="exit-pass-on-behalf"
        title="Request for other people"
        dirty={formApi.formState.isDirty || people.map((person) => person.staff_id).join() !== initialPeople.map((person) => person.staff_id).join()}
        onClose={onClose}
        submitLabel="Send for approval"
        submitting={busy}
        onSubmit={formApi.handleSubmit(submit, () => setPeopleError(peopleProblem(people.length)))}
        footnote="You approve as head of department, so each pass goes straight to Human Resources."
      >
        {refusal && !refusedNow ? (
          <Group>
            <Banner testID="exit-pass-refused-banner" tone="danger" title="This request wasn't sent" message={refusal.message} />
          </Group>
        ) : null}
        {refusedNow ? (
          <Group>
            <Banner testID="exit-pass-on-behalf-refused" tone="danger" title="This request wasn't sent" message={refusedNow} />
          </Group>
        ) : null}

        <Group>
          <Section title="Who is it for?" aside={`Up to ${ON_BEHALF_MAX}`}>
            <Card>
              <Row
                ref={pickerRef}
                testID="exit-pass-choose-people"
                icon="people"
                iconTone="sky"
                title={count === 0 ? 'Choose people' : 'Change the people'}
                value={count === 0 ? undefined : count === 1 ? '1 person' : `${count} people`}
                accessibilityHint="Opens the list of people you can ask for"
                onPress={() => setPicking(true)}
              />
            </Card>
            {peopleError ? (
              <Text role="caption" tone="danger" accessibilityLiveRegion="polite" testID="exit-pass-people-error" style={{ marginTop: space.sm }}>
                {peopleError}
              </Text>
            ) : null}
          </Section>
        </Group>
        {count > 0 ? (
          <View style={{ marginBottom: space.xxl }}>
            <ParticipantList
              testID="exit-pass-people"
              people={people}
              renderTrailing={(person) => (
                <GlassButton testID={`exit-pass-remove-${person.staff_id}`} icon="x" accessibilityLabel={`Remove ${person.name}`} onPress={() => remove(person)} />
              )}
            />
          </View>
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

      <StaffPicker
        testID="exit-pass-people-picker"
        visible={picking}
        onClose={() => setPicking(false)}
        opener={pickerRef}
        mode="multi"
        max={ON_BEHALF_MAX}
        selected={people}
        onDone={(chosen) => {
          setPeople(chosen);
          setPeopleError(peopleProblem(chosen.length));
        }}
        search={searchColleagues}
        title="Who is it for?"
        subtitle="People you can ask for"
      />

      <ResultSheet visible={result !== null} result={result?.result ?? null} names={result?.names ?? new Map()} onDone={onClose} />
    </>
  );
}
