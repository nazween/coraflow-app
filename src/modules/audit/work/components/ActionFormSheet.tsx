/**
 * Create or edit a corrective action (task C-APP-AUD-03, acceptance 2): a sheet at the large detent with the fields of the website's
 * form. Needs `audit.actions` (the caller decides whether to offer it) and is online only.
 *
 * The form says what an assignee gets, because the server then does something that leaves the phone: `save_action` with an assignee
 * creates or updates a portal task and sends that person its push and WhatsApp message (the website's `syncActionToTask`).
 *
 * The form takes no photo. An upload with type `action_photo` only stores a file: the portal has no write that ties it to an action
 * (nothing writes the photo table of an action), so the file could be shown by no page of the app or the website and never removed.
 * The picker comes back when the portal has that write (`uploadWorkPhoto` keeps the type).
 *
 * The form lives in this component, which stays mounted while the sheet is closed: the people picker is a sheet of its own, and the kit
 * keeps one sheet open at a time, so the form steps aside while the picker is open and comes back as it was.
 */
import React, { useEffect, useRef, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { useQueryClient } from '@tanstack/react-query';

import { DateField } from '@/features/opskit';
import { useSubmit } from '@/features/workflow';
import { Field, Sheet, Text, TextArea, toast, type SheetProps } from '@/ui';

import { AuditPersonPicker } from '../../core/pickers';
import type { ActionSummary } from '../../schemas';
import { saveAction } from '../api';
import { OFFLINE, refreshAfter, useKeptKey, useOnlineWrite } from '../hooks';
import { TITLE_MAX, actionFormSchema, actionPayload, type ActionDetail, type ActionEditTarget, type ActionFormValues } from '../schemas';
import { AssigneeRows, FormBody, PRIORITY_CHIPS, SaveButton, defaultDueDate } from './FormParts';
import { FilterChips } from './WorkRow';

/** The inputs a 422's field messages can go under. */
const FIELDS = ['title', 'description', 'due_date'] as const;

export const ASSIGNEE_NOTE = 'The assignee gets a task and a notification.';

export interface ActionFormSheetProps {
  visible: boolean;
  /** The action being edited, or null to create one. */
  action: ActionDetail | ActionSummary | null;
  onClose: () => void;
  /** The server saved it. */
  onSaved?: (id: number) => void;
  opener?: SheetProps['opener'];
  testID?: string;
}

type ActionRecord = ActionDetail | ActionSummary | null;

function startingValues(action: ActionRecord): ActionFormValues {
  if (action) {
    return { title: action.title, description: action.description ?? '', priority: action.priority, due_date: action.due_date ?? '', assigned_to: action.assigned_to };
  }
  return { title: '', description: '', priority: 'medium', due_date: defaultDueDate(), assigned_to: null };
}

/** What an edit must send unchanged: the id, the status, the inspection and the question. */
function editTargetOf(action: ActionRecord): ActionEditTarget | undefined {
  return action ? { id: action.id, status: action.status, inspection_id: action.inspection_id, answer_id: action.answer_id } : undefined;
}

export function ActionFormSheet({ visible, action, onClose, onSaved, opener, testID = 'audit-action-form' }: ActionFormSheetProps) {
  const client = useQueryClient();
  const onlineWrite = useOnlineWrite();
  const { keyed, forget } = useKeptKey();
  const [picking, setPicking] = useState(false);
  const [assigneeName, setAssigneeName] = useState<string | null>(action?.assigned_name ?? null);

  const form = useForm<ActionFormValues>({ resolver: zodResolver(actionFormSchema), defaultValues: startingValues(action) });

  // The record as of the last render, read when the sheet opens and when it saves. The page it belongs to reads the record again while
  // the form may be open (a notice, a refresh): that must not start the form over. Only the opening does that.
  const latest = useRef(action);
  useEffect(() => {
    latest.current = action;
  }, [action]);

  useEffect(() => {
    if (!visible) return;
    form.reset(startingValues(latest.current));
    setAssigneeName(latest.current?.assigned_name ?? null);
    setPicking(false);
  }, [visible, form]);

  const { submit, busy } = useSubmit<[ActionFormValues], number | null, ActionFormValues>(
    async (values) => {
      // The record as it is now: an edit sends the status the server last told.
      const current = editTargetOf(latest.current);
      const payload = actionPayload(values, current);
      // Offline the guard says "Needs a connection" and this answers null: nothing else is shown and the form stays open.
      const id = await onlineWrite(() => keyed(payload, (key) => saveAction(values, current, key)));
      if (id === OFFLINE) return null;
      // Saved: the same fields sent again from the list are a new action, under a new key.
      forget(payload);
      void refreshAfter(client, 'action', id, 'updated');
      toast({ message: current ? 'Action saved' : 'Action created', tone: 'success' });
      return id;
    },
    { form, fieldOptions: { only: FIELDS } },
  );

  const editing = action !== null;

  const save = form.handleSubmit(async (values) => {
    const id = await submit(values);
    if (id === null || id === undefined) return;
    onSaved?.(id);
    onClose();
  });

  return (
    <>
      <Sheet visible={visible && !picking} onClose={onClose} title={editing ? 'Edit action' : 'New action'} subtitle="What needs to be done, by whom and by when." detents={['large']} opener={opener}>
        <FormBody testID={`${testID}-body`}>
          <Controller
            control={form.control}
            name="title"
            render={({ field, fieldState }) => (
              <Field
                ref={field.ref}
                testID={`${testID}-title`}
                label="Title"
                placeholder="What needs to be done?"
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                error={fieldState.error?.message}
                maxLength={TITLE_MAX}
              />
            )}
          />
          <Controller
            control={form.control}
            name="description"
            render={({ field, fieldState }) => (
              <TextArea ref={field.ref} testID={`${testID}-description`} label="Description" placeholder="Add details..." value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} minHeight={80} />
            )}
          />
          <Text role="caption" tone="muted">
            Priority
          </Text>
          <Controller
            control={form.control}
            name="priority"
            render={({ field }) => <FilterChips options={PRIORITY_CHIPS} value={field.value} onChange={field.onChange} accessibilityLabel="Priority" testID={`${testID}-priority`} />}
          />
          <Controller
            control={form.control}
            name="due_date"
            render={({ field, fieldState }) => (
              <DateField testID={`${testID}-due`} label="Due date" value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} clearable />
            )}
          />
          <Controller
            control={form.control}
            name="assigned_to"
            render={({ field }) => (
              <AssigneeRows
                name={assigneeName}
                note={ASSIGNEE_NOTE}
                testID={`${testID}-assignee`}
                onPick={() => setPicking(true)}
                onClear={() => {
                  field.onChange(null);
                  setAssigneeName(null);
                }}
              />
            )}
          />
          <SaveButton label={editing ? 'Save changes' : 'Create action'} loadingLabel="Saving..." working={busy} onPress={() => void save()} testID={`${testID}-save`} />
        </FormBody>
      </Sheet>
      <AuditPersonPicker
        testID={`${testID}-picker`}
        visible={visible && picking}
        title="Assign to"
        subtitle="This person gets a task and a notification."
        onPick={(person) => {
          form.setValue('assigned_to', person.id, { shouldDirty: true });
          setAssigneeName(person.name);
          setPicking(false);
        }}
        onClose={() => setPicking(false)}
      />
    </>
  );
}
