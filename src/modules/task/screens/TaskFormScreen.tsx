import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, type UseFormReturn } from 'react-hook-form';

import { todayYmd } from '@/features/datetime';
import { FormScreen, StaffPicker, applyFieldErrors, useSubmit, type Person } from '@/features/workflow';
import { useIsSharedDevice } from '@/lib/auth';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import type { OutboxEntry } from '@/lib/outbox';
import { Banner, EmptyState, ErrorState, ForbiddenState, Group, SkeletonRow, toast, type ErrorLike } from '@/ui';

import { changedFields, searchAssignees } from '../api';
import { StateFrame } from '../components/StateFrame';
import { TaskFields } from '../components/TaskFields';
import { HUB_ROUTE, isForbiddenError, isNotFoundError, taskRoute, useGoBack, useRefusedEntry, useTask } from '../hooks';
import { dismissEntry, sendCreate, sendUpdate, useBindTaskClient } from '../outbox';
import { rejectionOf } from '../rejections';
import { FIELD_NAMES, makeTaskFormSchema, type TaskFormValues } from '../schemas';
import { normalizePriority } from '../status';
import type { CreateBody, TaskDetail } from '../types';

export interface TaskFormScreenProps {
  /** Edit this task (the route `/m/task/[id]/edit`). Without it the screen is "New task". */
  taskId?: number | null;
  /** The id of a refused outbox entry: the form reopens with its values and the server's sentence (`/new?retry=<id>`). */
  retryId?: string;
}

export const EDIT_OFFLINE_MESSAGE = "You're offline and this task isn't saved on this phone yet. You can change it when you are back online.";
export const EDIT_OFFLINE_SHARED_MESSAGE =
  "You're offline. This phone is shared, so nothing is kept on it. You can change the task when you are back online.";

function emptyValues(): TaskFormValues {
  return { title: '', assign_to: '', start_date: todayYmd(), due_date: '', priority: 'Normal', notes: '' };
}

/**
 * The form of a task (TASK-03, TASK-06):
 *  - **new**: the title (up to 120 characters), who it is for (a single-person picker fed by `tasks/assignees`, with a "Heads of
 *    department only" switch that adds `only=hod`; the person can be oneself), the start and due days (the due day is never
 *    before the start day), the priority and the notes. "Create task" saves the task on the phone (the outbox) and goes back: the
 *    list shows it as a "Sending" row at once.
 *  - **edit**: the same form for one task, for the person who gave it out. Only what changed is sent.
 *  - **retry**: the values of a task the server refused, with its sentence (and a 422's messages under the fields).
 * A write is never sent from here: it goes to the outbox, so it also works with no connection.
 */
export function TaskFormScreen({ taskId = null, retryId }: TaskFormScreenProps) {
  useBindTaskClient();
  const canCreate = useCan('task.create');
  const canAccess = useCan('task.access');
  const goBack = useGoBack(taskId ? taskRoute(taskId) : HUB_ROUTE);

  if (taskId !== null ? !canAccess : !canCreate) {
    return (
      <StateFrame title="Task" onBack={goBack} testID="task-form-forbidden-screen">
        <ForbiddenState testID="task-form-forbidden" />
      </StateFrame>
    );
  }
  return taskId !== null ? <EditLoader taskId={taskId} onClose={goBack} /> : <NewLoader retryId={retryId} onClose={goBack} />;
}

// ---------------------------------------------------------------------------------------------------------
// Loading: which form is it?
// ---------------------------------------------------------------------------------------------------------

function Loading({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <StateFrame title={title} onBack={onClose} testID="task-form-loading">
      <SkeletonRow testID="task-form-skeleton" count={4} leading="none" lines={2} card />
    </StateFrame>
  );
}

function EditLoader({ taskId, onClose }: { taskId: number; onClose: () => void }) {
  const query = useTask(taskId);
  const found = query.data?.data;
  const online = useIsOnline();
  const shared = useIsSharedDevice();
  // The task itself is not on the phone (nothing, or only the row a list knew) and it cannot be read now: a skeleton would never end.
  const offline = (!online || query.fetchStatus === 'paused') && !query.isError;
  const offlineState = (
    <StateFrame title="Edit task" onBack={onClose} testID="task-form-offline-screen">
      <EmptyState
        testID="task-form-offline"
        icon="cloud-off"
        tone="fill"
        title="No connection"
        message={shared ? EDIT_OFFLINE_SHARED_MESSAGE : EDIT_OFFLINE_MESSAGE}
      />
    </StateFrame>
  );

  if (query.isError && isForbiddenError(query.error)) {
    return (
      <StateFrame title="Edit task" onBack={onClose} testID="task-form-error-screen">
        <ForbiddenState testID="task-form-forbidden" />
      </StateFrame>
    );
  }
  if (query.isError && isNotFoundError(query.error)) {
    return (
      <StateFrame title="Edit task" onBack={onClose} testID="task-form-error-screen">
        <EmptyState testID="task-form-missing" icon="tasks" title="We couldn't find that task" message="It may have been deleted." />
      </StateFrame>
    );
  }
  if (found === undefined) {
    if (query.isError) {
      return (
        <StateFrame title="Edit task" onBack={onClose} testID="task-form-error-screen">
          <ErrorState testID="task-form-error" error={query.error as ErrorLike} onRetry={() => void query.refetch()} retrying={query.isRefetching} />
        </StateFrame>
      );
    }
    return offline ? offlineState : <Loading title="Edit task" onClose={onClose} />;
  }
  // The row the list knew has no notes: wait for the task itself, or saving would look as if the notes were empty.
  if (query.isPlaceholderData) return offline ? offlineState : <Loading title="Edit task" onClose={onClose} />;

  if (!found.can.edit) {
    return (
      <StateFrame title="Edit task" onBack={onClose} testID="task-form-locked-screen">
        <EmptyState
          testID="task-form-locked"
          icon="tasks"
          title="This task can't be changed by you"
          message="Only the person who gave the task out can change it."
          action={{ label: 'Back to the task', onPress: onClose }}
        />
      </StateFrame>
    );
  }
  return <TaskFormBody key={`edit-${found.id}`} mode="edit" task={found} onClose={onClose} />;
}

function NewLoader({ retryId, onClose }: { retryId?: string; onClose: () => void }) {
  const refused = useRefusedEntry(retryId);
  // A refused request is read once from the outbox; the form must not start before the outbox has been read, or it would open empty.
  const [opening, setOpening] = useState<OutboxEntry | null | undefined>(undefined);
  if (opening === undefined && (retryId === undefined || refused.loaded)) setOpening(refused.entry);

  if (opening === undefined) return <Loading title="New task" onClose={onClose} />;
  if (opening !== null) return <TaskFormBody key="retry" mode="retry" entry={opening} onClose={onClose} />;
  return <TaskFormBody key="new" mode="new" onClose={onClose} />;
}

// ---------------------------------------------------------------------------------------------------------
// The form
// ---------------------------------------------------------------------------------------------------------

interface BodyProps {
  mode: 'new' | 'edit' | 'retry';
  /** The task being edited. */
  task?: TaskDetail;
  /** The refused request whose values the form shows again. */
  entry?: OutboxEntry;
  onClose: () => void;
}

function valuesOfEntry(entry: OutboxEntry): TaskFormValues {
  const body = (typeof entry.body === 'object' && entry.body !== null ? entry.body : {}) as Partial<CreateBody>;
  return {
    title: body.title ?? '',
    assign_to: body.assign_to ?? '',
    start_date: body.start_date ?? '',
    due_date: body.due_date ?? '',
    priority: normalizePriority(body.priority),
    notes: body.notes ?? '',
  };
}

function valuesOfTask(task: TaskDetail): TaskFormValues {
  return {
    title: task.title,
    assign_to: task.assigned_to.staff_id,
    start_date: task.start_date ?? '',
    due_date: task.due_date ?? '',
    priority: task.priority,
    notes: task.notes ?? '',
  };
}

function TaskFormBody({ mode, task, entry, onClose }: BodyProps) {
  const client = useBindTaskClient();
  const editing = mode === 'edit' && task !== undefined;
  const refusal = useMemo(() => (entry ? rejectionOf(entry) : null), [entry]);
  const initial = useMemo<TaskFormValues>(() => {
    if (editing) return valuesOfTask(task);
    if (entry) return valuesOfEntry(entry);
    return emptyValues();
  }, [editing, task, entry]);

  const [assignee, setAssignee] = useState<Person | null>(() => {
    if (editing) return task.assigned_to;
    return initial.assign_to ? { id: null, staff_id: initial.assign_to, name: initial.assign_to } : null;
  });
  const [picking, setPicking] = useState(false);
  const [hodOnly, setHodOnly] = useState(false);
  const assigneeRef = useRef<View>(null);

  const schema = useMemo(() => makeTaskFormSchema(), []);
  const formApi: UseFormReturn<TaskFormValues> = useForm<TaskFormValues>({ resolver: zodResolver(schema), defaultValues: initial });

  // The messages a 422 left for the fields go under the inputs, once, when the form reopens with the refused values.
  const placed = useRef(false);
  useEffect(() => {
    if (placed.current || !refusal || Object.keys(refusal.fields).length === 0) return;
    placed.current = true;
    applyFieldErrors(formApi, { fields: refusal.fields }, { only: FIELD_NAMES });
  }, [formApi, refusal]);

  const search = useCallback((query: string, signal: AbortSignal) => searchAssignees(hodOnly, query, signal), [hodOnly]);

  const { submit, busy } = useSubmit(
    async (values: TaskFormValues) => {
      if (editing) {
        const changes = changedFields(valuesOfTask(task), values);
        if (Object.keys(changes).length === 0) {
          onClose();
          return;
        }
        if (await sendUpdate(client, task, changes)) {
          toast({ message: 'Saved. Sending your change.' });
          onClose();
        }
        return;
      }
      const id = await sendCreate(client, values);
      if (id === null) return;
      // The refused request this form came from is replaced by the new one.
      if (entry) await dismissEntry(entry.id);
      toast({ message: 'Saved. Sending your task.' });
      onClose();
    },
    { form: formApi, fieldOptions: { only: FIELD_NAMES } },
  );

  const pick = (person: Person) => {
    setAssignee(person);
    formApi.setValue('assign_to', person.staff_id, { shouldDirty: true });
    formApi.clearErrors('assign_to');
  };

  const title = editing ? 'Edit task' : 'New task';
  const assigneeChanged = (assignee?.staff_id ?? '') !== initial.assign_to;

  return (
    <>
      <FormScreen
        testID="task-form"
        title={title}
        dirty={formApi.formState.isDirty || assigneeChanged}
        onClose={onClose}
        submitLabel={editing ? 'Save changes' : 'Create task'}
        submitting={busy}
        onSubmit={formApi.handleSubmit(submit)}
        footnote={editing ? undefined : 'The person is told as soon as the task reaches the portal.'}
      >
        {refusal ? (
          <Group>
            <Banner testID="task-refused-banner" tone="danger" title="This task wasn't sent" message={refusal.message} />
          </Group>
        ) : null}

        <TaskFields
          control={formApi.control}
          setValue={formApi.setValue}
          getValues={formApi.getValues}
          clearErrors={formApi.clearErrors}
          assigneeName={assignee ? assignee.name || assignee.staff_id : null}
          onPickAssignee={() => setPicking(true)}
          hodOnly={hodOnly}
          onHodOnlyChange={setHodOnly}
          assigneeRef={assigneeRef}
          disabled={busy}
        />
      </FormScreen>

      <StaffPicker
        testID="task-assign-picker"
        visible={picking}
        onClose={() => setPicking(false)}
        opener={assigneeRef}
        mode="single"
        selected={assignee ? [assignee] : []}
        onPick={pick}
        search={search}
        title="Who is it for?"
        subtitle={hodOnly ? 'Heads of department' : 'You can pick yourself'}
      />
    </>
  );
}

/** The screen of the route /m/task/[id]/edit: a task id that is not a number is a missing task, never a new form. */
export function EditTaskScreen({ id }: { id: number | null }) {
  const goBack = useGoBack(HUB_ROUTE);
  if (id === null) {
    return (
      <StateFrame title="Edit task" onBack={goBack} testID="task-form-missing-screen">
        <EmptyState testID="task-form-missing" icon="tasks" title="We couldn't find that task" message="It may have been deleted." />
      </StateFrame>
    );
  }
  return <TaskFormScreen taskId={id} />;
}
