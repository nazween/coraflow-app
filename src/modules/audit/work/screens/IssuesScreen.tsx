/**
 * The issues list (`/m/audit/issues`, task C-APP-AUD-03, acceptance 4): critical first and then newest, as the server sorts them, with
 * the website's status tabs (All, Open, In progress, Resolved) and a filter by the website's six categories. Both go to the server
 * (`get_issues` takes `status` and `category`).
 *
 * A row shows the title, where it is, who reported it and when it is due, the status as a pill (an icon and a word), and under it the
 * category, the priority and "Overdue" when the due day is past. A person with `audit.issues` gets the Report issue button; everybody
 * sees the list, which needs no permission.
 */
import React, { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { CursorList } from '@/features/workflow';
import { ForbiddenState, Screen, Segmented, type SheetProps } from '@/ui';

import { StateFrame } from '../../core/components/StateFrame';
import { useGoBack, useOpen } from '../../core/hooks';
import { AUDIT_HOME } from '../../core/routes';
import type { IssueSummary } from '../../schemas';
import { fetchIssues, type IssueFilters } from '../api';
import { IssueFormSheet } from '../components/IssueFormSheet';
import { ListBar, ListHeader } from '../components/ListParts';
import { FilterChips, WorkRow } from '../components/WorkRow';
import {
  ISSUE_CATEGORY_FILTERS,
  ISSUE_STATUS_FILTERS,
  OVERDUE_PILL,
  dueText,
  isIssueOverdue,
  issueCategoryPill,
  issueStatusPill,
  priorityPill,
  type IssueCategoryFilter,
  type IssueStatusFilter,
} from '../format';
import { useWorkAccess } from '../hooks';
import { workKeys } from '../keys';
import { issueRoute } from '../routes';

const EMPTY = { title: 'No issues yet', icon: 'alert' } as const;
const NO_MATCH = { title: 'No issues match', message: 'Try a different status or category.', icon: 'search' } as const;

export function IssueRow({ issue, onOpen }: { issue: IssueSummary; onOpen: (issue: IssueSummary) => void }) {
  const subtitle = [issue.location_name, issue.reporter_name ? `Reported by ${issue.reporter_name}` : null, issue.due_date ? dueText(issue.due_date) : null]
    .filter((part): part is string => typeof part === 'string' && part !== '')
    .join(' · ');
  return (
    <WorkRow
      testID={`audit-issue-${issue.id}`}
      icon="alert"
      title={issue.title}
      subtitle={subtitle}
      status={issueStatusPill(issue.status)}
      badges={[issueCategoryPill(issue.category), priorityPill(issue.priority), ...(isIssueOverdue(issue) ? [OVERDUE_PILL] : [])]}
      onOpen={() => onOpen(issue)}
      hint="Opens the issue"
    />
  );
}

export function IssuesScreen() {
  const access = useWorkAccess();
  const goBack = useGoBack(AUDIT_HOME);
  const open = useOpen();
  const [status, setStatus] = useState<IssueStatusFilter>('all');
  const [category, setCategory] = useState<IssueCategoryFilter>('all');
  const [sheet, setSheet] = useState<{ visible: boolean; opener?: SheetProps['opener'] }>({ visible: false });
  // The bar's own button, so a screen reader's focus goes back to it when the sheet closes.
  const newRef = useRef<View>(null);

  const filters = useMemo<IssueFilters>(() => ({ status, category }), [status, category]);
  const filtered = status !== 'all' || category !== 'all';

  if (!access.access) {
    return (
      <StateFrame title="Issues" onBack={goBack} testID="audit-issues-forbidden-screen">
        <ForbiddenState testID="audit-issues-forbidden" />
      </StateFrame>
    );
  }

  return (
    <>
      <Screen
        testID="audit-issues"
        scroll="list"
        navBar={
          <ListBar
            testID="audit-issues"
            title="Issues"
            onBack={goBack}
            newLabel={access.issues ? 'Report issue' : undefined}
            newRef={newRef}
            onNew={access.issues ? () => setSheet({ visible: true, opener: newRef }) : undefined}
          />
        }
      >
        <CursorList<IssueSummary>
          testID="audit-issues-list"
          // The filters are part of the key also when they are "all" (see `workKeys.issueList`). The investigation form reads
          // every issue under `workKeys.issueChoices`, a different shape, and the two must not share a key.
          queryKey={workKeys.issueList(filters)}
          fetchPage={(cursor, signal) => fetchIssues(filters, signal)}
          renderItem={({ item }) => <IssueRow issue={item} onOpen={(issue) => open(issueRoute(issue.id))} />}
          keyExtractor={(issue) => String(issue.id)}
          skeletonLeading="square"
          empty={filtered ? NO_MATCH : { ...EMPTY, message: access.issues ? 'Tap Report issue at the top to add one.' : 'Issues that are reported appear here.' }}
          errorTitle="Couldn't load the issues"
          header={
            <ListHeader testID="audit-issues-filters">
              <Segmented testID="audit-issues-status" accessibilityLabel="Status" options={ISSUE_STATUS_FILTERS} value={status} onChange={(value) => setStatus(value as IssueStatusFilter)} />
              <FilterChips options={ISSUE_CATEGORY_FILTERS} value={category} onChange={setCategory} accessibilityLabel="Category" testID="audit-issues-category" />
            </ListHeader>
          }
        />
      </Screen>
      <IssueFormSheet visible={sheet.visible} issue={null} opener={sheet.opener} onClose={() => setSheet({ visible: false })} />
    </>
  );
}
