import React from 'react';
import { View } from 'react-native';

import { DateField } from '@/features/datetime';
import { Button, Card, ChipGroup, LinkButton, Row, Sheet, Text, useTheme } from '@/ui';

import { STATUS_INFO } from '../status';
import { PRIORITIES, STATUSES, type Priority, type TaskScope, type TaskStatus } from '../types';

/** What the lists are narrowed by besides the search text. An empty field is "any". */
export interface FilterDraft {
  status?: TaskStatus;
  priority?: Priority;
  /** A staff ID; only "By me" offers it. */
  assignee?: string;
  /** "YYYY-MM-DD". */
  due_from?: string;
  due_to?: string;
}

/** How many of the filters that apply to this list are set. */
export function filterCount(filters: FilterDraft, scope: TaskScope): number {
  const values = [filters.status, filters.priority, filters.due_from, filters.due_to, scope === 'by_me' ? filters.assignee : undefined];
  return values.filter((value) => value !== undefined && value !== '').length;
}

/** The statuses a list can be narrowed to: History holds only closed tasks, so only those make sense there. */
export function statusChoices(scope: TaskScope): TaskStatus[] {
  return scope === 'history' ? STATUSES.filter((status) => STATUS_INFO[status].closed) : [...STATUSES];
}

const ANY = { value: '', label: 'Any' } as const;

const PRIORITY_OPTIONS = [ANY, ...PRIORITIES.map((priority) => ({ value: priority as string, label: priority }))];

export interface FilterSheetProps {
  visible: boolean;
  scope: TaskScope;
  /** What the sheet shows. The screen keeps it, so it survives the trip to the people picker and back. */
  draft: FilterDraft;
  /** The name of the chosen assignee ("By me" only). */
  assigneeName?: string;
  onChange: (draft: FilterDraft) => void;
  /** The "Assigned to" row was pressed: the screen closes this sheet, opens the people picker and comes back. */
  onPickAssignee: () => void;
  /** "Show tasks" was pressed. The screen applies the draft and closes the sheet. */
  onApply: () => void;
  /** "Clear all" was pressed. */
  onClear: () => void;
  onClose: () => void;
}

function Body({ scope, draft, assigneeName, onChange, onPickAssignee, onApply, onClear }: Omit<FilterSheetProps, 'visible' | 'onClose'>) {
  const { space } = useTheme();
  const set = (change: Partial<FilterDraft>) => onChange({ ...draft, ...change });
  const statusOptions = [ANY, ...statusChoices(scope).map((status) => ({ value: status as string, label: STATUS_INFO[status].label }))];

  return (
    <View style={{ gap: space.lg, paddingBottom: space.md }}>
      <View style={{ gap: space.sm }}>
        <Text role="subhead" tone="muted">
          Status
        </Text>
        <ChipGroup
          testID="task-filter-status"
          accessibilityLabel="Status"
          options={statusOptions}
          value={draft.status ?? ''}
          onChange={(next) => set({ status: next === '' ? undefined : (next as TaskStatus) })}
        />
      </View>
      <View style={{ gap: space.sm }}>
        <Text role="subhead" tone="muted">
          Priority
        </Text>
        <ChipGroup
          testID="task-filter-priority"
          accessibilityLabel="Priority"
          options={PRIORITY_OPTIONS}
          value={draft.priority ?? ''}
          onChange={(next) => set({ priority: next === '' ? undefined : (next as Priority) })}
        />
      </View>
      {scope === 'by_me' ? (
        <View style={{ gap: space.sm }}>
          <Text role="subhead" tone="muted">
            Given to
          </Text>
          <Card>
            <Row
              testID="task-filter-assignee"
              icon="people"
              iconTone="sky"
              title="Assigned to"
              value={draft.assignee ? (assigneeName ?? draft.assignee) : 'Anyone'}
              accessibilityHint="Choose a person to show only their tasks"
              onPress={onPickAssignee}
            />
          </Card>
          {draft.assignee ? (
            <LinkButton
              testID="task-filter-assignee-clear"
              label="Show every person"
              size="sm"
              style={{ alignSelf: 'flex-start' }}
              onPress={() => set({ assignee: undefined })}
            />
          ) : null}
        </View>
      ) : null}
      <View style={{ gap: space.xs }}>
        <Text role="subhead" tone="muted">
          Due between
        </Text>
        <DateField
          testID="task-filter-from"
          label="From"
          placeholder="Any day"
          clearable
          value={draft.due_from ?? ''}
          onChange={(next) => {
            // The server wants To on or after From (a 422 otherwise), so a To that From has passed moves with it.
            const from = next === '' ? undefined : next;
            const to = from !== undefined && draft.due_to !== undefined && draft.due_to < from ? from : draft.due_to;
            onChange({ ...draft, due_from: from, due_to: to });
          }}
        />
        <DateField
          testID="task-filter-to"
          label="To"
          placeholder="Any day"
          clearable
          minDate={draft.due_from || undefined}
          value={draft.due_to ?? ''}
          onChange={(next) => set({ due_to: next === '' ? undefined : next })}
        />
      </View>
      <Button testID="task-filter-apply" label="Show tasks" block onPress={onApply} />
      <LinkButton testID="task-filter-clear" label="Clear all" style={{ alignSelf: 'center' }} onPress={onClear} />
    </View>
  );
}

/** The filter sheet of the task lists: status, priority, the two due days and, on "By me", the person. It applies only on "Show tasks". */
export function FilterSheet({ visible, onClose, ...body }: FilterSheetProps) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Filter tasks" detents={['large']}>
      <Body {...body} />
    </Sheet>
  );
}
