/**
 * Create or edit a programme (task C-APP-AUD-06). "Service excellence" is stored as Service.
 * Deleting a programme deletes its sessions. Online only.
 */
import React, { useEffect, useRef } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { useSubmit } from '@/features/workflow';
import { CheckRow, ChipGroup, Field, Sheet, Text, TextArea, type SheetProps } from '@/ui';

import { saveProgram } from '../api';
import { programCategoryLabel } from '../format';
import { finishWrite, PROGRAM_DELETE, useKeptKey, useOnlineWrite, useRecordDelete } from '../hooks';
import { PROGRAM_CATEGORIES, PROGRAM_FIELDS, programFormSchema, programPayload, type Program, type ProgramCategory, type ProgramFormValues } from '../schemas';
import { DeleteButton, FieldError, FormBody, SaveButton } from './parts';

export interface ProgramFormSheetProps {
  visible: boolean;
  program: Program | null;
  canWrite: boolean;
  onClose: () => void;
  opener?: SheetProps['opener'];
  testID?: string;
}

const CATEGORY_OPTIONS = PROGRAM_CATEGORIES.map((value) => ({ value, label: programCategoryLabel(value) }));

function isCategory(value: string): value is ProgramCategory {
  return (PROGRAM_CATEGORIES as readonly string[]).includes(value);
}

function hoursText(value: number | null): string {
  return value === null ? '' : String(value);
}

function starting(program: Program | null): ProgramFormValues {
  if (!program) return { name: '', category: 'Safety', duration_hours: '', description: '', is_mandatory: false };
  return {
    name: program.name,
    category: program.category,
    duration_hours: hoursText(program.duration_hours),
    description: program.description ?? '',
    is_mandatory: program.is_mandatory,
  };
}

export function ProgramFormSheet({ visible, program, canWrite, onClose, opener, testID = 'audit-program-form' }: ProgramFormSheetProps) {
  const client = useQueryClient();
  const onlineWrite = useOnlineWrite();
  const kept = useKeptKey();
  const remove = useRecordDelete(PROGRAM_DELETE);
  const deleteRef = useRef<View>(null);
  const form = useForm<ProgramFormValues>({ resolver: zodResolver(programFormSchema), defaultValues: starting(program) });
  const latest = useRef(program);
  const recordId = program?.id ?? 0;

  useEffect(() => {
    latest.current = program;
  }, [program]);
  const categoryError = form.formState.errors.category?.message;
  const mandatoryError = form.formState.errors.is_mandatory?.message;

  useEffect(() => {
    if (!visible) return;
    form.reset(starting(latest.current));
  }, [visible, recordId, form]);

  const { submit, busy } = useSubmit<[ProgramFormValues], number | null, ProgramFormValues>(
    async (values) => {
      const id = latest.current?.id;
      const payload = programPayload(values, id);
      return finishWrite(onlineWrite, kept, client, 'training', payload, (key) => saveProgram(values, id, key), 'Programme saved');
    },
    { form, fieldOptions: { only: PROGRAM_FIELDS } },
  );

  const onSave = form.handleSubmit(async (values) => {
    const saved = await submit(values);
    if (saved === null || saved === undefined) return;
    onClose();
  });

  const onDelete = async () => {
    if (program === null) return;
    const deleted = await remove(program.id, deleteRef);
    if (deleted) onClose();
  };

  const title = program ? (canWrite ? 'Edit programme' : 'Programme') : 'New programme';

  return (
    <Sheet visible={visible} onClose={onClose} title={title} detents={['large']} opener={opener}>
      <FormBody testID={`${testID}-body`}>
        <Controller
          control={form.control}
          name="name"
          render={({ field, fieldState }) => (
            <Field ref={field.ref} testID={`${testID}-name`} label="Name" placeholder="Pool safety" value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} disabled={!canWrite} />
          )}
        />
        <Text role="caption" tone="muted">
          Category
        </Text>
        <Controller
          control={form.control}
          name="category"
          render={({ field }) => (
            <ChipGroup
              testID={`${testID}-category`}
              accessibilityLabel="Category"
              options={CATEGORY_OPTIONS}
              value={field.value}
              disabled={!canWrite}
              onChange={(value) => {
                if (isCategory(value)) field.onChange(value);
              }}
            />
          )}
        />
        <FieldError message={categoryError} testID={`${testID}-category-error`} />
        <Controller
          control={form.control}
          name="duration_hours"
          render={({ field, fieldState }) => (
            <Field
              ref={field.ref}
              testID={`${testID}-hours`}
              label="Duration in hours"
              placeholder="2"
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              error={fieldState.error?.message}
              keyboardType="decimal-pad"
              disabled={!canWrite}
            />
          )}
        />
        <Controller
          control={form.control}
          name="description"
          render={({ field, fieldState }) => (
            <TextArea ref={field.ref} testID={`${testID}-description`} label="Description" value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} minHeight={80} disabled={!canWrite} />
          )}
        />
        <Controller
          control={form.control}
          name="is_mandatory"
          render={({ field }) => <CheckRow testID={`${testID}-mandatory`} label="Mandatory for all team members" value={field.value} onChange={field.onChange} disabled={!canWrite} />}
        />
        <FieldError message={mandatoryError} testID={`${testID}-mandatory-error`} />
        {canWrite ? <SaveButton label="Save" working={busy} onPress={() => void onSave()} testID={`${testID}-save`} /> : null}
        {canWrite && program !== null ? (
          <View ref={deleteRef} collapsable={false}>
            <DeleteButton label="Delete programme" testID={`${testID}-delete`} onPress={() => void onDelete()} />
          </View>
        ) : null}
        {!canWrite ? (
          <Text role="caption" tone="muted">
            You can look at this. You need permission to change it.
          </Text>
        ) : null}
      </FormBody>
    </Sheet>
  );
}
