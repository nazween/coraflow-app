/**
 * Schedule or edit a training session (task C-APP-AUD-06). There is no delete for a session.
 * The date is sent as the website's datetime-local text. A 422 on scheduled_date is shown on the date field.
 * Online only. The programme list is its own step of this sheet.
 */
import React, { useEffect, useRef, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useQueryClient } from '@tanstack/react-query';

import { DateField, TimeField } from '@/features/opskit';
import { useSubmit } from '@/features/workflow';
import { useApiQuery } from '@/lib/query';
import { Button, ErrorState, Field, Row, Sheet, SkeletonRow, Text, TextArea, type ErrorLike, type SheetProps } from '@/ui';

import type { AuditMeta } from '../../api';
import { auditKeys } from '../../keys';
import { saveSession, fetchPrograms } from '../api';
import { splitSessionWhen } from '../format';
import { finishWrite, useKeptKey, useOnlineWrite } from '../hooks';
import { SESSION_FIELDS, sessionFormSchema, sessionPayload, type Program, type Session, type SessionFormValues } from '../schemas';
import { ChoiceList, FieldError, FormBody, SaveButton } from './parts';

export interface SessionFormSheetProps {
  visible: boolean;
  session: Session | null;
  canWrite: boolean;
  onClose: () => void;
  opener?: SheetProps['opener'];
  testID?: string;
}

function starting(session: Session | null): SessionFormValues {
  const when = splitSessionWhen(session?.scheduled_date ?? null);
  if (!session) return { program_id: null, instructor: '', scheduled_day: '', scheduled_time: '09:00', location: '', notes: '' };
  return {
    program_id: session.program_id,
    instructor: session.instructor ?? '',
    scheduled_day: when.day,
    scheduled_time: when.time,
    location: session.location ?? '',
    notes: session.notes ?? '',
  };
}

export function SessionFormSheet({ visible, session, canWrite, onClose, opener, testID = 'audit-session-form' }: SessionFormSheetProps) {
  const client = useQueryClient();
  const onlineWrite = useOnlineWrite();
  const kept = useKeptKey();
  const [step, setStep] = useState<'form' | 'program'>('form');
  const [programName, setProgramName] = useState<string | null>(session?.program_name ?? null);

  const programs = useApiQuery<Program[], AuditMeta, Program[]>(auditKeys.training('programs'), ({ signal }) => fetchPrograms(signal), {
    select: (page) => page.data,
    enabled: visible,
  });

  const form = useForm<SessionFormValues>({ resolver: zodResolver(sessionFormSchema), defaultValues: starting(session) });
  const latest = useRef(session);
  const recordId = session?.id ?? 0;

  useEffect(() => {
    latest.current = session;
  }, [session]);

  useEffect(() => {
    if (!visible) return;
    form.reset(starting(latest.current));
    setProgramName(latest.current?.program_name ?? null);
    setStep('form');
  }, [visible, recordId, form]);

  const programId = useWatch({ control: form.control, name: 'program_id' });
  const programError = form.formState.errors.program_id?.message;

  const { submit, busy } = useSubmit<[SessionFormValues], number | null, SessionFormValues>(
    async (values) => {
      const id = latest.current?.id;
      const payload = sessionPayload(values, id);
      return finishWrite(onlineWrite, kept, client, 'training', payload, (key) => saveSession(values, id, key), 'Session saved');
    },
    { form, fieldOptions: { only: SESSION_FIELDS, map: { scheduled_date: 'scheduled_day' } } },
  );

  const onSave = form.handleSubmit(async (values) => {
    const saved = await submit(values);
    if (saved === null || saved === undefined) return;
    onClose();
  });

  let body: React.ReactNode;
  if (step === 'program') {
    body = (
      <FormBody testID={`${testID}-programs-step`}>
        <Button variant="secondary" label="Back" icon="chev-l" onPress={() => setStep('form')} testID={`${testID}-back`} />
        {programs.isError && programs.data === undefined ? (
          <ErrorState testID={`${testID}-programs-error`} title="Couldn't load the programmes" error={programs.error as ErrorLike} onRetry={() => void programs.refetch()} retrying={programs.isRefetching} />
        ) : programs.data === undefined ? (
          <SkeletonRow testID={`${testID}-programs-loading`} count={4} card />
        ) : (
          <ChoiceList
            choices={programs.data.map((item) => ({ id: item.id, label: item.name }))}
            chosen={programId}
            onChoose={(choice) => {
              if (choice.id === null) return;
              form.setValue('program_id', choice.id, { shouldDirty: true, shouldValidate: true });
              setProgramName(choice.label);
              setStep('form');
            }}
            searchPlaceholder="Search programmes"
            accessibilityLabel="Programme"
            testID={`${testID}-programs`}
          />
        )}
      </FormBody>
    );
  } else {
    body = (
      <FormBody testID={`${testID}-body`}>
        <Row
          testID={`${testID}-program`}
          icon="book"
          title="Programme"
          value={programName ?? 'Choose a programme'}
          accessibilityLabel={`Programme, ${programName ?? 'Choose a programme'}`}
          accessibilityHint={canWrite ? 'Choose the programme' : undefined}
          onPress={canWrite ? () => setStep('program') : undefined}
        />
        <FieldError message={programError} testID={`${testID}-program-error`} />
        <Controller
          control={form.control}
          name="instructor"
          render={({ field, fieldState }) => (
            <Field ref={field.ref} testID={`${testID}-trainer`} label="Trainer" placeholder="Trainer's name" value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} disabled={!canWrite} />
          )}
        />
        <Controller
          control={form.control}
          name="scheduled_day"
          render={({ field, fieldState }) => (
            <DateField ref={field.ref} testID={`${testID}-date`} label="Date" value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} clearable disabled={!canWrite} />
          )}
        />
        <Controller
          control={form.control}
          name="scheduled_time"
          render={({ field, fieldState }) => (
            <TimeField ref={field.ref} testID={`${testID}-time`} label="Time" value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} disabled={!canWrite} />
          )}
        />
        <Controller
          control={form.control}
          name="location"
          render={({ field, fieldState }) => (
            <Field ref={field.ref} testID={`${testID}-location`} label="Location" placeholder="Training room" value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} disabled={!canWrite} />
          )}
        />
        <Controller
          control={form.control}
          name="notes"
          render={({ field, fieldState }) => (
            <TextArea ref={field.ref} testID={`${testID}-notes`} label="Notes" value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} minHeight={80} disabled={!canWrite} />
          )}
        />
        {canWrite ? <SaveButton label="Save" working={busy} onPress={() => void onSave()} testID={`${testID}-save`} /> : (
          <Text role="caption" tone="muted">
            You can look at this. You need permission to change it.
          </Text>
        )}
      </FormBody>
    );
  }

  const title = step === 'program' ? 'Choose a programme' : session ? (canWrite ? 'Edit session' : 'Session') : 'New session';
  return (
    <Sheet visible={visible} onClose={onClose} title={title} detents={['large']} opener={opener}>
      {body}
    </Sheet>
  );
}
