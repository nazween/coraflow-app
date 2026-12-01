import React, { useCallback, useMemo, useState } from 'react';
import { View } from 'react-native';

import { CursorList, StaffPicker, type Person } from '@/features/workflow';
import { useMe } from '@/lib/auth';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { useOutbox } from '@/lib/outbox';
import { ForbiddenState, GlassButton, NavBar, OfflineBanner, Screen, SearchField, Segmented, useTheme } from '@/ui';

import { TASK_MODULE, fetchTasks, searchAssignees } from '../api';
import { FilterSheet, filterCount, statusChoices, type FilterDraft } from '../components/FilterSheet';
import { PendingRow } from '../components/PendingRow';
import { StateFrame } from '../components/StateFrame';
import { TaskRow } from '../components/TaskRow';
import {
  NEW_ROUTE,
  taskRoute,
  useCounts,
  useDebouncedValue,
  useGoBack,
  useOpen,
  usePendingCreates,
  type PendingItem,
} from '../hooks';
import { taskListKey } from '../keys';
import { dismissEntry, useBindTaskClient } from '../outbox';
import { forgetRejection, useRejectionVersion } from '../rejections';
import type { Task, TaskFilters, TaskScope } from '../types';

/** How long the person stops typing before the search runs. */
export const SEARCH_DEBOUNCE_MS = 300;

export const TAB_OPTIONS = [
  { value: 'to_me', label: 'To me' },
  { value: 'by_me', label: 'By me' },
  { value: 'history', label: 'History' },
] as const;

const EMPTY: Record<TaskScope, { title: string; message: string }> = {
  to_me: { title: 'Nothing to do', message: 'Tasks that people give you show up here.' },
  by_me: { title: "You haven't given out any open tasks", message: 'Tasks you give to other people show up here.' },
  history: { title: 'No finished tasks yet', message: 'Completed and cancelled tasks show up here.' },
};

const NO_MATCH = { title: 'No tasks match', message: 'Try a different search, or clear the filters.' };

function isScope(value: unknown): value is TaskScope {
  return value === 'to_me' || value === 'by_me' || value === 'history';
}

export interface TasksScreenProps {
  /** The tab to open on (`/m/task?tab=by_me`). Default "To me". */
  tab?: string;
}

type Sheet = 'none' | 'filters' | 'assignee';

/**
 * The task lists (TASK-01): "To me", "By me" and History under one segmented control, with the open counts on the first two. A
 * search field looks at the title, a filter sheet narrows by status, priority and the two due days ("By me" also by the person),
 * and every row has the title, the other person, a priority pill, the due day and an "Overdue" mark. The list pages by cursor. The
 * counts come from `GET /tasks/counts` and follow the notices (and the person's own taps, at once).
 *
 * A task that is on its way shows as a "Sending" row at the top of "By me", and one the server refused as a "Not sent" row that
 * reopens the form.
 */
export function TasksScreen({ tab: initialTab }: TasksScreenProps) {
  useBindTaskClient();
  const { space } = useTheme();
  const goBack = useGoBack('/(tabs)/home');
  const open = useOpen();
  const online = useIsOnline();
  const me = useMe();
  const access = useCan('task.access');
  const canCreate = useCan('task.create');
  const counts = useCounts(access);
  const { items: pending } = usePendingCreates();
  // Every write of the module still on the phone (creates, status changes, edits, deletes, comments), for the offline banner.
  const { pending: waiting } = useOutbox(TASK_MODULE);
  // The words of a refusal are recorded after the outbox has marked the entry; this brings the row up to date.
  useRejectionVersion();

  const [tab, setTab] = useState<TaskScope>(isScope(initialTab) ? initialTab : 'to_me');
  const [text, setText] = useState('');
  const q = useDebouncedValue(text.trim(), SEARCH_DEBOUNCE_MS);
  const [applied, setApplied] = useState<FilterDraft>({});
  const [draft, setDraft] = useState<FilterDraft>({});
  // The person goes with the filters they belong to: the draft's person while the sheet is open, the applied one for the list.
  // Closing the sheet without "Show tasks" throws the draft away, person and all.
  const [appliedAssignee, setAppliedAssignee] = useState<Person | null>(null);
  const [draftAssignee, setDraftAssignee] = useState<Person | null>(null);
  const [sheet, setSheet] = useState<Sheet>('none');

  const filters = useMemo<TaskFilters>(
    () => ({
      scope: tab,
      q: q === '' ? undefined : q,
      status: applied.status,
      priority: applied.priority,
      assignee: tab === 'by_me' ? applied.assignee : undefined,
      due_from: applied.due_from,
      due_to: applied.due_to,
    }),
    [tab, q, applied],
  );
  const active = filterCount(applied, tab);
  const filtered = active > 0 || q !== '';

  // The person shown in the sheet and preselected in the picker: only while the draft still names them.
  const draftPerson = draft.assignee !== undefined && draftAssignee?.staff_id === draft.assignee ? draftAssignee : null;

  const search = useCallback((query: string, signal: AbortSignal) => searchAssignees(false, query, signal), []);

  if (!access) {
    return (
      <StateFrame title="Tasks" onBack={goBack} testID="task-hub-forbidden-screen">
        <ForbiddenState testID="task-hub-forbidden" />
      </StateFrame>
    );
  }

  const selectTab = (next: string) => {
    if (!isScope(next)) return;
    setTab(next);
    // A status that the new list cannot hold (a pending task in History) is dropped; the person stays where they were otherwise.
    if (applied.status && !statusChoices(next).includes(applied.status)) setApplied((current) => ({ ...current, status: undefined }));
  };

  const openFilters = () => {
    setDraft(applied);
    setDraftAssignee(appliedAssignee);
    setSheet('filters');
  };
  const applyFilters = () => {
    setApplied(draft);
    setAppliedAssignee(draftPerson);
    setSheet('none');
  };
  const clearFilters = () => {
    setApplied({});
    setDraft({});
    setAppliedAssignee(null);
    setDraftAssignee(null);
    setSheet('none');
  };

  const reopen = (item: PendingItem) => open(`${NEW_ROUTE}?retry=${encodeURIComponent(item.entry.id)}`);
  const dismiss = (item: PendingItem) => {
    forgetRejection(item.entry.id);
    void dismissEntry(item.entry.id);
  };
  const showPending = tab === 'by_me' && !filtered && pending.length > 0;

  const header = (
    <View style={{ gap: space.md, paddingBottom: space.md }}>
      {!online ? <OfflineBanner testID="task-offline" status="offline" pendingCount={waiting} /> : null}
      <Segmented
        testID="task-tabs"
        accessibilityLabel="Show tasks"
        options={TAB_OPTIONS.map((option) => ({
          ...option,
          count: option.value === 'to_me' ? counts.data?.to_me_open : option.value === 'by_me' ? counts.data?.by_me_open : undefined,
        }))}
        value={tab}
        onChange={selectTab}
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <SearchField
          testID="task-search"
          value={text}
          onChange={setText}
          placeholder="Search tasks"
          accessibilityLabel="Search tasks by title"
          maxLength={100}
          style={{ flex: 1 }}
        />
        <GlassButton testID="task-filter" label={active > 0 ? `Filter (${active})` : 'Filter'} accessibilityHint="Narrow the list" onPress={openFilters} />
      </View>
      {showPending
        ? pending.map((item) => <PendingRow key={item.entry.id} item={item} online={online} onReopen={reopen} onDismiss={dismiss} />)
        : null}
    </View>
  );

  const renderItem = ({ item }: { item: Task }) => (
    <TaskRow task={item} scope={tab} meStaffId={me?.user.staff_id} onPress={(task) => open(taskRoute(task.id))} />
  );

  return (
    <>
      <Screen
        testID="task-hub"
        scroll="list"
        navBar={
          <NavBar
            testID="task-hub-nav"
            title="Tasks"
            largeTitle
            leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
            trailing={canCreate ? { icon: 'plus', label: 'New task', onPress: () => open(NEW_ROUTE) } : undefined}
          />
        }
      >
        <CursorList<Task>
          testID="task-list"
          queryKey={taskListKey(filters)}
          fetchPage={(cursor, signal) => fetchTasks(filters, cursor, signal)}
          renderItem={renderItem}
          keyExtractor={(task) => String(task.id)}
          empty={{ ...(filtered ? NO_MATCH : EMPTY[tab]), icon: 'tasks' }}
          errorTitle="Couldn't load your tasks"
          header={header}
        />
      </Screen>

      <FilterSheet
        visible={sheet === 'filters'}
        scope={tab}
        draft={draft}
        assigneeName={draftPerson?.name}
        onChange={setDraft}
        onPickAssignee={() => setSheet('assignee')}
        onApply={applyFilters}
        onClear={clearFilters}
        onClose={() => setSheet((current) => (current === 'filters' ? 'none' : current))}
      />
      {/* The filter sheet and the picker cannot be open together, so the picker hands back to the filters when it is done. */}
      <StaffPicker
        testID="task-filter-picker"
        visible={sheet === 'assignee'}
        onClose={() => setSheet((current) => (current === 'assignee' ? 'filters' : current))}
        mode="single"
        selected={draftPerson ? [draftPerson] : []}
        onPick={(person) => {
          setDraftAssignee(person);
          setDraft((current) => ({ ...current, assignee: person.staff_id }));
        }}
        search={search}
        title="Given to"
        subtitle="Show only this person's tasks"
      />
    </>
  );
}

