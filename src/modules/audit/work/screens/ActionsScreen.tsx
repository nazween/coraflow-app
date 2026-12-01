/**
 * The corrective actions list (`/m/audit/actions`, task C-APP-AUD-03, acceptance 1): newest first, with the website's status tabs
 * (All, Open, In progress, On hold, Overdue, Completed) and a priority filter, and a mark on every action whose due day is over.
 *
 * A row follows the Approvals phone of the mockup: a leading icon, the title, who it is assigned to and when it is due, the status as
 * a pill (an icon and a word), and under it the priority and "Overdue". A person with `audit.actions` gets the New action button;
 * everybody sees the list, which needs no permission.
 */
import React, { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { CursorList } from '@/features/workflow';
import { ForbiddenState, Screen, type SheetProps } from '@/ui';

import { StateFrame } from '../../core/components/StateFrame';
import { useGoBack, useOpen } from '../../core/hooks';
import { AUDIT_HOME } from '../../core/routes';
import { auditKeys } from '../../keys';
import type { ActionSummary } from '../../schemas';
import { fetchActions } from '../api';
import { ActionFormSheet } from '../components/ActionFormSheet';
import { ListBar, ListHeader } from '../components/ListParts';
import { FilterChips, WorkRow } from '../components/WorkRow';
import {
  ACTION_PRIORITY_FILTERS,
  ACTION_STATUS_FILTERS,
  OVERDUE_PILL,
  actionIsOverdue,
  actionStatusPill,
  assigneeText,
  dueText,
  priorityPill,
  type ActionFilters,
  type ActionPriorityFilter,
  type ActionStatusFilter,
} from '../format';
import { useWorkAccess } from '../hooks';
import { actionRoute } from '../routes';

const EMPTY = { title: 'No actions yet', icon: 'tasks' } as const;
const NO_MATCH = { title: 'No actions match', message: 'Try a different status or priority.', icon: 'search' } as const;

export function ActionRow({ action, onOpen }: { action: ActionSummary; onOpen: (action: ActionSummary) => void }) {
  const overdue = actionIsOverdue(action);
  return (
    <WorkRow
      testID={`audit-action-${action.id}`}
      icon="tasks"
      title={action.title}
      subtitle={`${assigneeText(action.assigned_name)} · ${dueText(action.due_date)}`}
      status={actionStatusPill(action.status)}
      badges={[priorityPill(action.priority), ...(overdue ? [OVERDUE_PILL] : [])]}
      onOpen={() => onOpen(action)}
      hint="Opens the action"
    />
  );
}

/**
 * The actions list. A real status goes to the server (`get_actions` takes `status`); Overdue and the priority are the phone's own, as on
 * the website's page, and the website pages nothing, so the list is one page.
 */
export function ActionsScreen() {
  const access = useWorkAccess();
  const goBack = useGoBack(AUDIT_HOME);
  const open = useOpen();
  const [status, setStatus] = useState<ActionStatusFilter>('all');
  const [priority, setPriority] = useState<ActionPriorityFilter>('all');
  const [sheet, setSheet] = useState<{ visible: boolean; opener?: SheetProps['opener'] }>({ visible: false });
  // The bar's own button, so a screen reader's focus goes back to it when the sheet closes.
  const newRef = useRef<View>(null);

  const filters = useMemo<ActionFilters>(() => ({ status, priority }), [status, priority]);
  const filtered = status !== 'all' || priority !== 'all';

  if (!access.access) {
    return (
      <StateFrame title="Actions" onBack={goBack} testID="audit-actions-forbidden-screen">
        <ForbiddenState testID="audit-actions-forbidden" />
      </StateFrame>
    );
  }

  return (
    <>
      <Screen
        testID="audit-actions"
        scroll="list"
        navBar={
          <ListBar
            testID="audit-actions"
            title="Actions"
            onBack={goBack}
            newLabel={access.actions ? 'New action' : undefined}
            newRef={newRef}
            onNew={access.actions ? () => setSheet({ visible: true, opener: newRef }) : undefined}
          />
        }
      >
        <CursorList<ActionSummary>
          testID="audit-actions-list"
          queryKey={auditKeys.actions(filters)}
          fetchPage={(cursor, signal) => fetchActions(filters, signal)}
          renderItem={({ item }) => <ActionRow action={item} onOpen={(action) => open(actionRoute(action.id))} />}
          keyExtractor={(action) => String(action.id)}
          skeletonLeading="square"
          empty={filtered ? NO_MATCH : { ...EMPTY, message: access.actions ? 'Tap New action at the top to create one.' : 'They appear here when a question of an inspection is flagged.' }}
          errorTitle="Couldn't load the actions"
          header={
            <ListHeader testID="audit-actions-filters">
              <FilterChips options={ACTION_STATUS_FILTERS} value={status} onChange={setStatus} accessibilityLabel="Status" testID="audit-actions-status" />
              <FilterChips options={ACTION_PRIORITY_FILTERS} value={priority} onChange={setPriority} accessibilityLabel="Priority" testID="audit-actions-priority" />
            </ListHeader>
          }
        />
      </Screen>
      <ActionFormSheet visible={sheet.visible} action={null} opener={sheet.opener} onClose={() => setSheet({ visible: false })} />
    </>
  );
}
