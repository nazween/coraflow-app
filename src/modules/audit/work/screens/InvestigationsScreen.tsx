/**
 * The investigations list (`/m/audit/investigations`, task C-APP-AUD-03, acceptance 5): newest first, with the website's four states as
 * filter chips that also count them (Open, In progress, Under review, Closed), which is what the website's four cards above its table do.
 *
 * The server takes no filter for investigations (`get_investigations` reads them all), so the list is read once, under the core's key,
 * and the status is filtered on the phone. A row shows the title, the issue it looks into and who leads it, the status as a pill (an
 * icon and a word), and under it the severity and the root cause category. A person with `audit.investigations` gets the New
 * investigation button; everybody sees the list, which needs no permission.
 */
import React, { useRef, useState } from 'react';
import { View } from 'react-native';

import { CursorList } from '@/features/workflow';
import { STALE_TIME_MS, useApiQuery } from '@/lib/query';
import { useQueryClient } from '@tanstack/react-query';
import { ForbiddenState, Screen, type SheetProps } from '@/ui';

import type { AuditMeta } from '../../api';
import { StateFrame } from '../../core/components/StateFrame';
import { useGoBack, useOpen } from '../../core/hooks';
import { AUDIT_HOME } from '../../core/routes';
import { auditKeys } from '../../keys';
import { fetchInvestigations } from '../api';
import { InvestigationFormSheet } from '../components/InvestigationFormSheet';
import { ListBar, ListHeader } from '../components/ListParts';
import { FilterChips, WorkRow } from '../components/WorkRow';
import { INVESTIGATION_STATUS_FILTERS, filterInvestigations, investigationCounts, investigationStatusPill, severityPill, type InvestigationStatusFilter } from '../format';
import { useWorkAccess } from '../hooks';
import { workKeys } from '../keys';
import { investigationRoute } from '../routes';
import type { Investigation } from '../schemas';

const EMPTY = { title: 'No investigations yet', icon: 'search' } as const;
const NO_MATCH = { title: 'No investigations match', message: 'Try another status.', icon: 'search' } as const;

export function InvestigationRow({ row, onOpen }: { row: Investigation; onOpen: (row: Investigation) => void }) {
  const subtitle = [row.issue_title, row.lead_name ? `Lead ${row.lead_name}` : null].filter((part): part is string => typeof part === 'string' && part !== '').join(' · ');
  return (
    <WorkRow
      testID={`audit-investigation-${row.id}`}
      icon="search"
      title={row.title}
      subtitle={subtitle}
      status={investigationStatusPill(row.status)}
      badges={[severityPill(row.severity), ...(row.root_cause_category ? [{ tone: 'lagoon' as const, icon: 'search' as const, label: row.root_cause_category }] : [])]}
      onOpen={() => onOpen(row)}
      hint="Opens the investigation"
    />
  );
}

export function InvestigationsScreen() {
  const client = useQueryClient();
  const access = useWorkAccess();
  const goBack = useGoBack(AUDIT_HOME);
  const open = useOpen();
  const [status, setStatus] = useState<InvestigationStatusFilter>('all');
  const [sheet, setSheet] = useState<{ visible: boolean; opener?: SheetProps['opener'] }>({ visible: false });
  // The bar's own button, so a screen reader's focus goes back to it when the sheet closes.
  const newRef = useRef<View>(null);

  // The whole list, once: the counts of the chips come from it, and the rows below are filtered from the same cached answer.
  const all = useApiQuery<Investigation[], AuditMeta, Investigation[]>(auditKeys.investigations(), ({ signal }) => fetchInvestigations(signal), {
    enabled: access.access,
    select: (page) => page.data,
  });

  if (!access.access) {
    return (
      <StateFrame title="Investigations" onBack={goBack} testID="audit-investigations-forbidden-screen">
        <ForbiddenState testID="audit-investigations-forbidden" />
      </StateFrame>
    );
  }

  return (
    <>
      <Screen
        testID="audit-investigations"
        scroll="list"
        navBar={
          <ListBar
            testID="audit-investigations"
            title="Investigations"
            onBack={goBack}
            newLabel={access.investigations ? 'New investigation' : undefined}
            newRef={newRef}
            onNew={access.investigations ? () => setSheet({ visible: true, opener: newRef }) : undefined}
          />
        }
      >
        <CursorList<Investigation>
          testID="audit-investigations-list"
          queryKey={workKeys.investigationsBy(status)}
          fetchPage={async (cursor, signal) => {
            // One page, because the server pages nothing. The answer is the one the whole list is read under, so opening the screen is
            // one request, and a change notice makes both read again (the second read joins the one in flight).
            //
            // The first read of a chip takes the shared answer while it is fresh, so a chip switch costs no request. A read of a chip
            // that already holds rows is a refresh (a pull, or a notice), and that one always asks the server: with the stale time,
            // fetchQuery would hand back the cached answer for 30 seconds and a pull to refresh would show the same rows.
            void cursor;
            const refreshing = client.getQueryData(workKeys.investigationsBy(status)) !== undefined;
            const page = await client.fetchQuery({
              queryKey: auditKeys.investigations(),
              queryFn: () => fetchInvestigations(signal),
              staleTime: refreshing ? 0 : STALE_TIME_MS,
            });
            return { data: filterInvestigations(page.data, status), meta: { next_cursor: null, has_more: false } };
          }}
          renderItem={({ item }) => <InvestigationRow row={item} onOpen={(row) => open(investigationRoute(row.id))} />}
          keyExtractor={(row) => String(row.id)}
          skeletonLeading="square"
          empty={status !== 'all' ? NO_MATCH : { ...EMPTY, message: access.investigations ? 'Tap New investigation at the top to start one.' : 'Investigations that are started appear here.' }}
          errorTitle="Couldn't load the investigations"
          header={
            <ListHeader testID="audit-investigations-filters">
              <FilterChips
                options={INVESTIGATION_STATUS_FILTERS}
                value={status}
                onChange={setStatus}
                accessibilityLabel="Status"
                counts={all.data ? investigationCounts(all.data) : undefined}
                testID="audit-investigations-status"
              />
            </ListHeader>
          }
        />
      </Screen>
      <InvestigationFormSheet visible={sheet.visible} investigation={null} opener={sheet.opener} onClose={() => setSheet({ visible: false })} />
    </>
  );
}
