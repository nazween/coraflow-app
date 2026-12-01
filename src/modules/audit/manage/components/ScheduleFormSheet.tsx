/**
 * Create or edit a schedule (task C-APP-AUD-06). The fields match the website form.
 * Online only. Sunday is day 0 and is sent as 0. A new schedule sends is_active 1.
 * The people picker is its own sheet, so this one steps aside while that picker is open.
 */
import React, { useEffect, useRef, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { TimeField } from '@/features/opskit';
import { useSubmit } from '@/features/workflow';
import { useApiQuery } from '@/lib/query';
import { Button, CheckRow, ChipGroup, ErrorState, Field, Row, Sheet, SkeletonRow, Stepper, Text, type ErrorLike, type SheetProps } from '@/ui';

import type { AuditMeta } from '../../api';
import { fetchLocations, fetchTemplates } from '../../core/data';
import { AuditPersonPicker } from '../../core/pickers';
import { auditKeys } from '../../keys';
import type { AuditLocation, TemplateSummary } from '../../schemas';
import { saveSchedule } from '../api';
import { clock, WEEKDAYS } from '../format';
import { finishWrite, SCHEDULE_DELETE, useKeptKey, useOnlineWrite, useRecordDelete } from '../hooks';
import { FREQUENCIES, SCHEDULE_FIELDS, scheduleFormSchema, schedulePayload, type Frequency, type Schedule, type ScheduleFormValues } from '../schemas';
import { ChoiceList, DeleteButton, FieldError, FormBody, SaveButton } from './parts';

export interface ScheduleFormSheetProps {
  visible: boolean;
  schedule: Schedule | null;
  canWrite: boolean;
  onClose: () => void;
  opener?: SheetProps['opener'];
  testID?: string;
}

const FREQUENCY_OPTIONS = [
  { value: 'daily', label: 'Daily', icon: 'clock' as const },
  { value: 'weekly', label: 'Weekly', icon: 'cal' as const },
  { value: 'monthly', label: 'Monthly', icon: 'calcheck' as const },
];

const WEEKDAY_OPTIONS = WEEKDAYS.map((day) => ({ value: String(day.value), label: day.label }));

function isFrequency(value: string): value is Frequency {
  return (FREQUENCIES as readonly string[]).includes(value);
}

function clamp(value: number | null, fallback: number, min: number, max: number): number {
  if (value === null || !Number.isInteger(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function starting(schedule: Schedule | null): ScheduleFormValues {
  if (!schedule) {
    return {
      template_id: null,
      title: '',
      frequency: 'daily',
      time_of_day: '09:00',
      day_of_week: 1,
      day_of_month: 1,
      assigned_to: null,
      location_id: null,
      is_active: true,
    };
  }
  return {
    template_id: schedule.template_id,
    title: schedule.title,
    frequency: schedule.frequency,
    time_of_day: clock(schedule.time_of_day) || '09:00',
    day_of_week: clamp(schedule.day_of_week, 1, 0, 6),
    day_of_month: clamp(schedule.day_of_month, 1, 1, 28),
    assigned_to: schedule.assigned_to,
    location_id: schedule.location_id,
    is_active: schedule.is_active,
  };
}

export function ScheduleFormSheet({ visible, schedule, canWrite, onClose, opener, testID = 'audit-schedule-form' }: ScheduleFormSheetProps) {
  const client = useQueryClient();
  const onlineWrite = useOnlineWrite();
  const kept = useKeptKey();
  const remove = useRecordDelete(SCHEDULE_DELETE);
  const deleteRef = useRef<View>(null);
  const [picking, setPicking] = useState(false);
  const [step, setStep] = useState<'form' | 'template' | 'location'>('form');
  const [templateName, setTemplateName] = useState<string | null>(schedule?.template_name ?? null);
  const [assigneeName, setAssigneeName] = useState<string | null>(schedule?.assigned_name ?? null);
  const [locationName, setLocationName] = useState<string | null>(schedule?.location_name ?? null);

  const templates = useApiQuery<TemplateSummary[], AuditMeta, TemplateSummary[]>(auditKeys.templates({ published_only: true }), ({ signal }) => fetchTemplates(true, signal), {
    select: (page) => page.data,
    enabled: visible,
  });
  const locations = useApiQuery<AuditLocation[], AuditMeta, AuditLocation[]>(auditKeys.locations(), ({ signal }) => fetchLocations(signal), {
    select: (page) => page.data,
    enabled: visible && step === 'location',
  });

  const form = useForm<ScheduleFormValues>({ resolver: zodResolver(scheduleFormSchema), defaultValues: starting(schedule) });
  const latest = useRef(schedule);
  const recordId = schedule?.id ?? 0;

  useEffect(() => {
    latest.current = schedule;
  }, [schedule]);

  useEffect(() => {
    if (!visible) return;
    const current = latest.current;
    form.reset(starting(current));
    setTemplateName(current?.template_name ?? null);
    setAssigneeName(current?.assigned_name ?? null);
    setLocationName(current?.location_name ?? null);
    setPicking(false);
    setStep('form');
  }, [visible, recordId, form]);

  const frequency = useWatch({ control: form.control, name: 'frequency' });
  const templateId = useWatch({ control: form.control, name: 'template_id' });
  const locationId = useWatch({ control: form.control, name: 'location_id' });
  const templateError = form.formState.errors.template_id?.message;
  const frequencyError = form.formState.errors.frequency?.message;
  const weekdayError = form.formState.errors.day_of_week?.message;
  const monthDayError = form.formState.errors.day_of_month?.message;
  const assigneeError = form.formState.errors.assigned_to?.message;
  const locationError = form.formState.errors.location_id?.message;
  const activeError = form.formState.errors.is_active?.message;
  const editing = schedule !== null;

  const { submit, busy } = useSubmit<[ScheduleFormValues], number | null, ScheduleFormValues>(
    async (values) => {
      const id = latest.current?.id;
      const payload = schedulePayload(values, id);
      return finishWrite(onlineWrite, kept, client, 'schedule', payload, (key) => saveSchedule(values, id, key), 'Schedule saved');
    },
    { form, fieldOptions: { only: SCHEDULE_FIELDS } },
  );

  const onSave = form.handleSubmit(async (values) => {
    const saved = await submit(values);
    if (saved === null || saved === undefined) return;
    onClose();
  });

  const onDelete = async () => {
    if (schedule === null) return;
    const deleted = await remove(schedule.id, deleteRef);
    if (deleted) onClose();
  };

  const published = (templates.data ?? []).filter((item) => item.is_published);
  let body: React.ReactNode;
  if (step === 'template') {
    body = (
      <FormBody testID={`${testID}-templates-step`}>
        <Button variant="secondary" label="Back" icon="chev-l" onPress={() => setStep('form')} testID={`${testID}-back`} />
        {templates.isError && templates.data === undefined ? (
          <ErrorState testID={`${testID}-templates-error`} title="Couldn't load the templates" error={templates.error as ErrorLike} onRetry={() => void templates.refetch()} retrying={templates.isRefetching} />
        ) : templates.data === undefined ? (
          <SkeletonRow testID={`${testID}-templates-loading`} count={4} card />
        ) : (
          <ChoiceList
            choices={published.map((item) => ({ id: item.id, label: item.name }))}
            chosen={templateId}
            onChoose={(choice) => {
              form.setValue('template_id', choice.id, { shouldDirty: true, shouldValidate: true });
              setTemplateName(choice.label);
              setStep('form');
            }}
            searchPlaceholder="Search templates"
            accessibilityLabel="Template"
            testID={`${testID}-templates`}
          />
        )}
      </FormBody>
    );
  } else if (step === 'location') {
    body = (
      <FormBody testID={`${testID}-locations-step`}>
        <Button variant="secondary" label="Back" icon="chev-l" onPress={() => setStep('form')} testID={`${testID}-back`} />
        {locations.isError && locations.data === undefined ? (
          <ErrorState testID={`${testID}-locations-error`} title="Couldn't load the places" error={locations.error as ErrorLike} onRetry={() => void locations.refetch()} retrying={locations.isRefetching} />
        ) : locations.data === undefined ? (
          <SkeletonRow testID={`${testID}-locations-loading`} count={4} card />
        ) : (
          <ChoiceList
            choices={[{ id: null, label: 'No location' }, ...locations.data.map((item) => ({ id: item.id, label: item.name }))]}
            chosen={locationId}
            onChoose={(choice) => {
              form.setValue('location_id', choice.id, { shouldDirty: true, shouldValidate: true });
              setLocationName(choice.id === null ? null : choice.label);
              setStep('form');
            }}
            searchPlaceholder="Search places"
            accessibilityLabel="Location"
            testID={`${testID}-locations`}
          />
        )}
      </FormBody>
    );
  } else {
    body = (
      <FormBody testID={`${testID}-body`}>
        <Row
          testID={`${testID}-template`}
          icon="book"
          title="Template"
          value={templateName ?? 'Choose a template'}
          accessibilityLabel={`Template, ${templateName ?? 'Choose a template'}`}
          accessibilityHint={canWrite ? 'Choose the inspection template' : undefined}
          onPress={canWrite ? () => setStep('template') : undefined}
        />
        <FieldError message={templateError} testID={`${testID}-template-error`} />
        <Controller
          control={form.control}
          name="title"
          render={({ field, fieldState }) => (
            <Field ref={field.ref} testID={`${testID}-title`} label="Title" placeholder="Morning walk" value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} disabled={!canWrite} />
          )}
        />
        <Text role="caption" tone="muted">
          Frequency
        </Text>
        <Controller
          control={form.control}
          name="frequency"
          render={({ field }) => (
            <ChipGroup
              testID={`${testID}-frequency`}
              accessibilityLabel="Frequency"
              options={FREQUENCY_OPTIONS}
              value={field.value}
              disabled={!canWrite}
              onChange={(value) => {
                if (isFrequency(value)) field.onChange(value);
              }}
            />
          )}
        />
        <FieldError message={frequencyError} testID={`${testID}-frequency-error`} />
        {frequency === 'weekly' ? (
          <>
            <Text role="caption" tone="muted">
              Day of the week
            </Text>
            <Controller
              control={form.control}
              name="day_of_week"
              render={({ field }) => (
                <ChipGroup
                  testID={`${testID}-weekday`}
                  accessibilityLabel="Day of the week"
                  options={WEEKDAY_OPTIONS}
                  value={String(field.value)}
                  disabled={!canWrite}
                  onChange={(value) => field.onChange(Number(value))}
                />
              )}
            />
          </>
        ) : null}
        <FieldError message={weekdayError} testID={`${testID}-weekday-error`} />
        {frequency === 'monthly' ? (
          <>
            <Text role="caption" tone="muted">
              Day of the month
            </Text>
            <Controller
              control={form.control}
              name="day_of_month"
              render={({ field }) => <Stepper testID={`${testID}-day`} label="Day of the month" value={field.value} onChange={field.onChange} min={1} max={28} disabled={!canWrite} />}
            />
          </>
        ) : null}
        <FieldError message={monthDayError} testID={`${testID}-day-error`} />
        <Controller
          control={form.control}
          name="time_of_day"
          render={({ field, fieldState }) => (
            <TimeField testID={`${testID}-time`} label="Time" value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} disabled={!canWrite} />
          )}
        />
        <Controller
          control={form.control}
          name="assigned_to"
          render={({ field }) => (
            <View style={{ gap: 8 }}>
              <Row
                testID={`${testID}-assignee`}
                icon="people"
                title="Assign to"
                value={assigneeName ?? 'Unassigned'}
                accessibilityLabel={`Assign to, ${assigneeName ?? 'Unassigned'}`}
                accessibilityHint={canWrite ? 'Opens the list of people' : undefined}
                onPress={canWrite ? () => setPicking(true) : undefined}
              />
              {canWrite && field.value !== null ? (
                <Row
                  testID={`${testID}-assignee-clear`}
                  icon="x"
                  title="Remove assignee"
                  onPress={() => {
                    field.onChange(null);
                    setAssigneeName(null);
                  }}
                />
              ) : null}
            </View>
          )}
        />
        <FieldError message={assigneeError} testID={`${testID}-assignee-error`} />
        <Row
          testID={`${testID}-location`}
          icon="pin"
          title="Location"
          value={locationName ?? 'No location'}
          accessibilityLabel={`Location, ${locationName ?? 'No location'}`}
          accessibilityHint={canWrite ? 'Choose a place' : undefined}
          onPress={canWrite ? () => setStep('location') : undefined}
        />
        <FieldError message={locationError} testID={`${testID}-location-error`} />
        <Controller
          control={form.control}
          name="is_active"
          render={({ field }) => (
            <CheckRow testID={`${testID}-active`} label="Active" description="A paused schedule stays on the list and does not run." value={field.value} onChange={field.onChange} disabled={!canWrite} />
          )}
        />
        <FieldError message={activeError} testID={`${testID}-active-error`} />
        {canWrite ? <SaveButton label="Save" working={busy} onPress={() => void onSave()} testID={`${testID}-save`} /> : null}
        {canWrite && editing ? (
          <View ref={deleteRef} collapsable={false}>
            <DeleteButton label="Delete schedule" testID={`${testID}-delete`} onPress={() => void onDelete()} />
          </View>
        ) : null}
        {!canWrite ? (
          <Text role="caption" tone="muted">
            You can look at this. You need permission to change it.
          </Text>
        ) : null}
      </FormBody>
    );
  }

  const title = step === 'template' ? 'Choose a template' : step === 'location' ? 'Choose a location' : editing ? (canWrite ? 'Edit schedule' : 'Schedule') : 'New schedule';

  return (
    <>
      <Sheet visible={visible && !picking} onClose={onClose} title={title} detents={['large']} opener={opener}>
        {body}
      </Sheet>
      <AuditPersonPicker
        testID={`${testID}-picker`}
        visible={visible && picking}
        source="users"
        title="Assign to"
        onPick={(person) => {
          if (person.id >= 1) form.setValue('assigned_to', person.id, { shouldDirty: true, shouldValidate: true });
          setAssigneeName(person.name);
          setPicking(false);
        }}
        onClose={() => setPicking(false)}
      />
    </>
  );
}
