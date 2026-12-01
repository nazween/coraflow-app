import React, { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';

import { useLiveQuery } from '@/features/opskit';
import { useCaps } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { useOutbox } from '@/lib/outbox';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  NavBar,
  type NavBarAction,
  OfflineBanner,
  Pill,
  Row,
  Screen,
  Section,
  Segmented,
  SkeletonRow,
  Text,
  Widget,
  WidgetGrid,
  useTheme,
  type ErrorLike,
  type SheetProps,
} from '@/ui';

import { AUDIT_MODULE, type AuditMeta } from '../api';
import { auditDateTime, zoneOf } from '../dates';
import { auditKeys } from '../keys';
import { useBindAuditClient } from '../outbox';
import type { Dashboard, InspectionSummary, UpcomingInspection } from '../schemas';
import { InspectionRow } from './components/InspectionRow';
import { StateFrame } from './components/StateFrame';
import { fetchDashboard, fetchUpcoming, UPCOMING_DAYS } from './data';
import { activityText, asOfText, dashboardTabs, sortUpcoming, upcomingIsLate, upcomingSubtitle, upcomingTitle } from './format';
import { isForbiddenError, useDeleteInspection, useGoBack, useOpen } from './hooks';
import { visibleSections } from './menu';
import { ACTIVITY_LOG_ROUTE, INSPECTIONS_ROUTE, SCHEDULES_ROUTE, SEARCH_ROUTE, inspectionRoute } from './routes';
import { NewInspectionSheet } from './NewInspectionSheet';

/** How many rows the dashboard shows of each list; the list's "See all ..." link opens the full one. */
export const RECENT_LIMIT = 5;
export const ACTIVITY_LIMIT = 5;

export interface AuditHomeScreenProps {
  /** The tab to open "Recent inspections" on: `all`, or a template family key. Default `all`. */
  tab?: string;
}

/**
 * The CoraAudit home (`/m/audit`, AUD-01, AUD-10, AUD-49): four count widgets (inspections this month, average score, open actions, active
 * templates), a Start button for a person who may record inspections, the recent inspections with a tab per template family the server
 * returns, the schedules that are due soon, the recent activity, and the menu of the other pages, listing only what the capabilities allow.
 *
 * Every list has its own loading, empty, error (Try again), offline (what is saved stays) and forbidden state.
 */
export function AuditHomeScreen({ tab: initialTab }: AuditHomeScreenProps) {
  useBindAuditClient();
  const { space } = useTheme();
  const goBack = useGoBack('/(tabs)/home');
  const open = useOpen();
  const online = useIsOnline();
  const caps = useCaps();
  const access = caps.can('audit.access');
  const canStart = caps.can('audit.inspections');
  const canDelete = caps.can('audit.all');
  const { pending } = useOutbox(AUDIT_MODULE);
  const deleteInspection = useDeleteInspection();

  const dashboardQuery = useLiveQuery<Dashboard, AuditMeta>(auditKeys.dashboard(), ({ signal }) => fetchDashboard(signal), { enabled: access });
  const upcomingQuery = useLiveQuery<UpcomingInspection[], AuditMeta>(auditKeys.upcoming(), ({ signal }) => fetchUpcoming(signal), { enabled: access });

  const [tab, setTab] = useState(initialTab ?? 'all');
  // Which button opened the New inspection sheet, so a screen reader's focus goes back to it when the sheet closes.
  const [sheet, setSheet] = useState<{ visible: boolean; templateId: number | null; opener?: SheetProps['opener'] }>({ visible: false, templateId: null });
  const startRef = useRef<View>(null);

  const dashboard = dashboardQuery.data?.data ?? null;
  const zone = zoneOf(dashboardQuery.data?.meta);
  const tabs = dashboard ? dashboardTabs(dashboard.recentInspections, dashboard.recentByTemplate) : [];
  const activeTab = tabs.find((candidate) => candidate.value === tab) ?? tabs[0];

  const refresh = useCallback(async () => {
    await Promise.all([dashboardQuery.refetch(), upcomingQuery.refetch()]);
  }, [dashboardQuery, upcomingQuery]);

  const forbidden = !access || (dashboardQuery.isError && isForbiddenError(dashboardQuery.error));
  if (forbidden) {
    return (
      <StateFrame title="CoraAudit" onBack={goBack} testID="audit-home-forbidden-screen">
        <ForbiddenState testID="audit-home-forbidden" />
      </StateFrame>
    );
  }

  const loading = dashboardQuery.data === undefined && !dashboardQuery.isError && dashboardQuery.fetchStatus !== 'paused';
  // Offline with nothing saved: the query waits for the connection, and a skeleton that never ends says nothing.
  const waiting = dashboardQuery.data === undefined && dashboardQuery.fetchStatus === 'paused';
  const failed = dashboardQuery.data === undefined && (dashboardQuery.isError || waiting);
  const widgetState = loading ? 'loading' : failed ? 'error' : 'ready';
  const retry = () => void dashboardQuery.refetch();
  const failure: ErrorLike = waiting ? { code: 'network' } : (dashboardQuery.error as ErrorLike);

  const openStart = (templateId: number | null = null, opener?: SheetProps['opener']) => setSheet({ visible: true, templateId, opener });
  const openInspection = (inspection: InspectionSummary) => open(inspectionRoute(inspection));
  const listAll = () => open(activeTab?.templateName ? `${INSPECTIONS_ROUTE}?template=${encodeURIComponent(activeTab.templateName)}` : INSPECTIONS_ROUTE);

  // One way to start an inspection on this screen, the button under the counts: the bar keeps only the search.
  const trailing: NavBarAction = { icon: 'search', label: 'Search CoraAudit', onPress: () => open(SEARCH_ROUTE), testID: 'audit-home-search' };

  // The web shows "--" for no average; the design's widgets show a zero as information, so the caption says what the dash means.
  const hasAverage = dashboard !== null && dashboard.avgScore > 0;
  // How fresh the numbers are, as the design's widget grid shows it ("as of 09:41"); the moment the answer was read, in Maldives time.
  const asOf = dashboard ? asOfText(dashboardQuery.dataUpdatedAt) : null;

  const widgets = (
    <WidgetGrid testID="audit-widgets">
      <Widget
        testID="audit-widget-inspections"
        icon="calcheck"
        label="Inspections this month"
        value={dashboard?.inspectionsThisMonth}
        state={widgetState}
        caption="started since the 1st"
        opens="Inspections"
        onPress={failed ? retry : () => open(INSPECTIONS_ROUTE)}
      />
      <Widget
        testID="audit-widget-score"
        icon="chart"
        label="Average score"
        value={dashboard && hasAverage ? dashboard.avgScore : dashboard ? '–' : undefined}
        formatValue={(value) => (Number.isInteger(value) ? String(value) : value.toFixed(1))}
        unit={dashboard && hasAverage ? '%' : undefined}
        // The spoken value and the caption are different words: a screen reader reads both, as one sentence.
        spokenValue={dashboard ? (hasAverage ? `${dashboard.avgScore} percent` : 'no average yet') : undefined}
        progress={dashboard && hasAverage ? Math.min(1, dashboard.avgScore / 100) : undefined}
        state={widgetState}
        caption={dashboard && !hasAverage ? 'no completed inspections yet' : 'completed this month'}
        onPress={failed ? retry : caps.can('audit.analytics') ? () => open('/m/audit/analytics') : undefined}
        opens={caps.can('audit.analytics') ? 'Analytics' : undefined}
      />
      <Widget
        testID="audit-widget-actions"
        icon="tasks"
        label="Open actions"
        value={dashboard?.openActions}
        attention={(dashboard?.openActions ?? 0) > 0}
        state={widgetState}
        caption="open or in progress"
        opens="Actions"
        onPress={failed ? retry : () => open('/m/audit/actions')}
      />
      <Widget
        testID="audit-widget-templates"
        icon="board"
        label="Active templates"
        value={dashboard?.activeTemplates}
        state={widgetState}
        caption="published"
        onPress={failed ? retry : caps.can('audit.templates') ? () => open('/m/audit/templates') : undefined}
        opens={caps.can('audit.templates') ? 'Templates' : undefined}
      />
    </WidgetGrid>
  );

  let recent: React.ReactNode;
  if (loading) {
    recent = <SkeletonRow testID="audit-recent-loading" count={3} leading="square" card />;
  } else if (failed) {
    recent = <ErrorState testID="audit-recent-error" title="Couldn't load the inspections" error={failure} onRetry={retry} retrying={dashboardQuery.isRefetching} />;
  } else if (activeTab) {
    const rows = activeTab.inspections.slice(0, RECENT_LIMIT);
    recent = (
      <View style={{ gap: space.md }}>
        {tabs.length > 1 ? (
          <Segmented
            testID="audit-recent-tabs"
            accessibilityLabel="Template"
            options={tabs.map((candidate) => ({ value: candidate.value, label: candidate.label, accessibilityLabel: candidate.accessibilityLabel }))}
            value={activeTab.value}
            onChange={setTab}
          />
        ) : null}
        {rows.length === 0 ? (
          <EmptyState
            testID="audit-recent-empty"
            icon="clip"
            tone="fill"
            title="No inspections yet"
            message={canStart ? 'Use New inspection above to start one.' : 'Inspections that are started show up here.'}
          />
        ) : (
          <View>
            {rows.map((inspection) => (
              <InspectionRow
                key={inspection.id}
                inspection={inspection}
                zone={zone}
                onOpen={openInspection}
                onDelete={canDelete ? (item, opener) => void deleteInspection(item.id, opener) : undefined}
              />
            ))}
          </View>
        )}
      </View>
    );
  }

  const upcomingRows = sortUpcoming(upcomingQuery.data?.data ?? [], zoneOf(upcomingQuery.data?.meta));
  const upcomingZone = zoneOf(upcomingQuery.data?.meta);
  let upcoming: React.ReactNode;
  if (upcomingQuery.data === undefined && !upcomingQuery.isError && upcomingQuery.fetchStatus !== 'paused') {
    upcoming = <SkeletonRow testID="audit-upcoming-loading" count={2} leading="square" card />;
  } else if (upcomingQuery.data === undefined) {
    upcoming = (
      <ErrorState
        testID="audit-upcoming-error"
        title="Couldn't load what is due"
        error={upcomingQuery.fetchStatus === 'paused' ? { code: 'network' } : (upcomingQuery.error as ErrorLike)}
        onRetry={() => void upcomingQuery.refetch()}
      />
    );
  } else if (upcomingRows.length === 0) {
    upcoming = (
      <Card padded>
        <Text testID="audit-upcoming-empty" role="subhead" tone="muted">
          {`Nothing is due in the next ${UPCOMING_DAYS} days.`}
        </Text>
      </Card>
    );
  } else {
    upcoming = (
      <Card>
        {upcomingRows.map((item) => {
          const late = upcomingIsLate(item, upcomingZone);
          return (
            <Row
              key={item.id}
              testID={`audit-upcoming-${item.id}`}
              icon="cal"
              iconTone={late ? 'sand' : 'sky'}
              title={upcomingTitle(item)}
              subtitle={upcomingSubtitle(item, upcomingZone)}
              trailing={late ? <Pill label="Overdue" icon="alert" tone="danger" /> : undefined}
              accessibilityHint={canStart && item.template_id !== null ? 'Starts this inspection' : 'Opens the schedules'}
              onPress={() => (canStart && item.template_id !== null ? openStart(item.template_id) : open(SCHEDULES_ROUTE))}
            />
          );
        })}
      </Card>
    );
  }

  const activity = (dashboard?.recentActivity ?? []).slice(0, ACTIVITY_LIMIT);
  let activityBlock: React.ReactNode;
  if (loading) {
    activityBlock = <SkeletonRow testID="audit-activity-loading" count={2} leading="square" lines={2} card />;
  } else if (failed) {
    activityBlock = null;
  } else if (activity.length === 0) {
    activityBlock = (
      <Card padded>
        <Text testID="audit-activity-empty" role="subhead" tone="muted">
          No activity yet.
        </Text>
      </Card>
    );
  } else {
    activityBlock = (
      <Card>
        {activity.map((row) => (
          <Row key={row.id} testID={`audit-activity-${row.id}`} icon="history" title={activityText(row)} subtitle={auditDateTime(row.created_at, zone) || undefined} />
        ))}
      </Card>
    );
  }

  const sections = visibleSections(caps.can);

  return (
    <>
      <Screen
        testID="audit-home"
        onRefresh={refresh}
        navBar={
          <NavBar
            testID="audit-home-nav"
            title="CoraAudit"
            largeTitle
            subtitle="Inspections and corrective actions"
            leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
            trailing={trailing}
          />
        }
      >
        {!online ? (
          <Group>
            <OfflineBanner testID="audit-offline" status="offline" pendingCount={pending} />
          </Group>
        ) : null}

        {/* The four counts are the one bold element of this screen (design rule: one per screen); everything under them is a plain list. */}
        <Group>
          <Section title="At a glance" aside={asOf ? `as of ${asOf}` : undefined} testID="audit-glance-section" />
          {widgets}
        </Group>

        {canStart ? (
          <Group>
            <Button testID="audit-home-start" ref={startRef} label="New inspection" icon="plus" block onPress={() => openStart(null, startRef)} />
          </Group>
        ) : null}

        <Group>
          {/* Each link names its list: a person who may read the log has two on this screen, and a screen reader tells them apart by name. */}
          <Section title="Recent inspections" action={{ label: 'See all inspections', onPress: listAll }} testID="audit-recent-section" />
          {recent}
        </Group>

        <Group>
          {/* The server also answers schedules whose time has passed, so the aside says both. */}
          <Section title="Coming up" aside={`next ${UPCOMING_DAYS} days and overdue`} />
          {upcoming}
        </Group>

        {activityBlock ? (
          <Group>
            {/* The dashboard answers fifteen rows and shows five: a person who may read the log gets the way to the rest. */}
            <Section
              title="Recent activity"
              action={
                (dashboard?.recentActivity.length ?? 0) > ACTIVITY_LIMIT && caps.can('audit.activity_log')
                  ? { label: 'See all activity', onPress: () => open(ACTIVITY_LOG_ROUTE) }
                  : undefined
              }
            />
            {activityBlock}
          </Group>
        ) : null}

        <Group>
          <Section title="CoraAudit" variant="small" />
          <Card testID="audit-menu">
            {sections.map((section) => (
              <Row key={section.key} testID={`audit-menu-${section.key}`} icon={section.icon} title={section.title} subtitle={section.subtitle} onPress={() => open(section.route)} />
            ))}
          </Card>
        </Group>
      </Screen>

      <NewInspectionSheet
        visible={sheet.visible}
        initialTemplateId={sheet.templateId}
        opener={sheet.opener}
        onClose={() => setSheet((current) => ({ ...current, visible: false }))}
      />
    </>
  );
}
