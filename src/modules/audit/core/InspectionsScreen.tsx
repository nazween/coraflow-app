import React, { useMemo, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { CursorList } from '@/features/workflow';
import { useCaps } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { useOutbox } from '@/lib/outbox';
import { useApiQuery } from '@/lib/query';
import { Chip, ForbiddenState, GlassButton, NavBar, OfflineBanner, Screen, Segmented, useTheme, type SheetProps } from '@/ui';

import { AUDIT_MODULE, type AuditMeta } from '../api';
import { auditKeys } from '../keys';
import { useBindAuditClient } from '../outbox';
import { INSPECTION_STATUSES, type InspectionStatus, type InspectionSummary, type TemplateSummary } from '../schemas';
import { InspectionRow } from './components/InspectionRow';
import { StateFrame } from './components/StateFrame';
import { fetchInspectionsPage, fetchTemplates, type InspectionFilters } from './data';
import { useDeleteInspection, useGoBack, useOpen } from './hooks';
import { NewInspectionSheet } from './NewInspectionSheet';
import { AUDIT_HOME, inspectionRoute } from './routes';

export const STATUS_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'completed', label: 'Completed' },
] as const;

export const ALL_TEMPLATES = 'all';

const EMPTY = { title: 'No inspections yet', message: 'Start your first inspection to see results here.', icon: 'clip' } as const;
const NO_MATCH = { title: 'No inspections match', message: 'Try a different status or template.', icon: 'search' } as const;

function isStatus(value: unknown): value is InspectionStatus {
  return typeof value === 'string' && (INSPECTION_STATUSES as readonly string[]).includes(value);
}

export interface InspectionsScreenProps {
  /** The status to open on (`/m/audit/inspections?status=completed`). Default all. */
  status?: string;
  /** The template name to open on (`?template=Snagging`). Default all. */
  template?: string;
}

/**
 * The inspections list (`/m/audit/inspections`, AUD-16): newest first, paged with `limit` and `offset`, with a status filter and a
 * template filter. A row shows the title, who and where, the day, a status pill (In progress sky, Completed teal) and the score; it opens
 * the runner for an inspection in progress and the report for a completed one. A person with `audit.inspections` can start a new one from
 * the bar; a person with `audit.all` also sees Delete on every row (a destructive confirm, online only).
 */
export function InspectionsScreen({ status: initialStatus, template: initialTemplate }: InspectionsScreenProps) {
  useBindAuditClient();
  const { space } = useTheme();
  const goBack = useGoBack(AUDIT_HOME);
  const open = useOpen();
  const online = useIsOnline();
  const caps = useCaps();
  const access = caps.can('audit.access');
  const canStart = caps.can('audit.inspections');
  const canDelete = caps.can('audit.all');
  const { pending } = useOutbox(AUDIT_MODULE);
  const deleteInspection = useDeleteInspection();

  const [status, setStatus] = useState<'all' | InspectionStatus>(isStatus(initialStatus) ? initialStatus : 'all');
  const [templateName, setTemplateName] = useState<string>(initialTemplate && initialTemplate.trim() !== '' ? initialTemplate : ALL_TEMPLATES);
  const [sheet, setSheet] = useState<{ visible: boolean; opener?: SheetProps['opener'] }>({ visible: false });
  // The bar's own button, so a screen reader's focus goes back to it when the sheet closes.
  const newRef = useRef<View>(null);

  const templates = useApiQuery<TemplateSummary[], AuditMeta, TemplateSummary[]>(auditKeys.templates(), ({ signal }) => fetchTemplates(false, signal), {
    enabled: access,
    select: (page) => page.data,
  });

  // The template chips: every template, in the order the server sends them (newest edit first), and the one the screen opened on when
  // it is not among them (a link names a template by its name).
  const names = useMemo(() => {
    const seen = new Set<string>();
    const all: string[] = [];
    for (const template of templates.data ?? []) {
      if (!seen.has(template.name)) {
        seen.add(template.name);
        all.push(template.name);
      }
    }
    if (templateName !== ALL_TEMPLATES && !seen.has(templateName)) all.unshift(templateName);
    return all;
  }, [templates.data, templateName]);

  const filters = useMemo<InspectionFilters>(
    () => ({ status: status === 'all' ? undefined : status, template_name: templateName === ALL_TEMPLATES ? undefined : templateName }),
    [status, templateName],
  );
  const filtered = filters.status !== undefined || filters.template_name !== undefined;

  if (!access) {
    return (
      <StateFrame title="Inspections" onBack={goBack} testID="audit-inspections-forbidden-screen">
        <ForbiddenState testID="audit-inspections-forbidden" />
      </StateFrame>
    );
  }

  const openInspection = (inspection: InspectionSummary) => open(inspectionRoute(inspection));

  const header = (
    <View style={{ gap: space.md, paddingBottom: space.md }}>
      {!online ? <OfflineBanner testID="audit-offline" status="offline" pendingCount={pending} /> : null}
      <Segmented
        testID="audit-inspections-status"
        accessibilityLabel="Status"
        options={STATUS_OPTIONS}
        value={status}
        onChange={(value) => setStatus(value as 'all' | InspectionStatus)}
      />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space.sm, paddingVertical: 2 }} testID="audit-inspections-templates">
        <Chip testID="audit-template-all" label="All templates" selected={templateName === ALL_TEMPLATES} selectionRole="radio" onPress={() => setTemplateName(ALL_TEMPLATES)} />
        {names.map((name) => (
          <Chip key={name} testID={`audit-template-${name}`} label={name} selected={templateName === name} selectionRole="radio" onPress={() => setTemplateName(name)} />
        ))}
      </ScrollView>
    </View>
  );

  return (
    <>
      <Screen
        testID="audit-inspections"
        scroll="list"
        navBar={
          <NavBar
            testID="audit-inspections-nav"
            title="Inspections"
            largeTitle
            leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
            trailing={
              canStart ? (
                <GlassButton ref={newRef} icon="plus" accessibilityLabel="New inspection" testID="audit-inspections-new" onPress={() => setSheet({ visible: true, opener: newRef })} />
              ) : undefined
            }
          />
        }
      >
        {/* The rows carry the kit's rounded square of a row icon, so the skeleton shows that and not the kit's default circle of a person. */}
        <CursorList<InspectionSummary>
          testID="audit-inspections-list"
          queryKey={auditKeys.inspections(filters)}
          fetchPage={(cursor, signal) => fetchInspectionsPage(filters, cursor, signal)}
          renderItem={({ item }) => (
            <InspectionRow inspection={item} onOpen={openInspection} onDelete={canDelete ? (row, opener) => void deleteInspection(row.id, opener) : undefined} />
          )}
          keyExtractor={(inspection) => String(inspection.id)}
          skeletonLeading="square"
          empty={filtered ? NO_MATCH : { ...EMPTY, message: canStart ? 'Tap New inspection at the top to start one.' : 'Inspections that are started show up here.' }}
          errorTitle="Couldn't load the inspections"
          header={header}
        />
      </Screen>
      <NewInspectionSheet visible={sheet.visible} opener={sheet.opener} onClose={() => setSheet({ visible: false })} />
    </>
  );
}
