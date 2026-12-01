/**
 * Analytics (`/m/audit/analytics`, needs `audit.analytics`). Summary numbers, score trends, template, location and
 * section performance, flagged items and most-used items. Filters match the website: a period and a template.
 */
import React, { useRef, useState } from 'react';
import type { View } from 'react-native';

import type { UseQueryResult } from '@tanstack/react-query';

import { StatGrid } from '@/features/opskit';
import { useApiQuery, type ApiPage, type CursorPageMeta } from '@/lib/query';
import { Card, EmptyState, ErrorState, ForbiddenState, GlassButton, Group, Row, Section, Sheet, Text, type ErrorLike, type SheetProps } from '@/ui';

import { isForbiddenError, useGoBack } from '../../core/hooks';
import { AUDIT_HOME } from '../../core/routes';
import { auditKeys } from '../../keys';
import type { TemplateSummary } from '../../schemas';
import { fetchAnalyticsSummary, fetchFlaggedItems, fetchLocationPerformance, fetchMostUsedItems, fetchScoreTrends, fetchSectionPerformance, fetchTemplatePerformance, fetchTemplates } from '../api';
import { ChartBlock, ChoiceRow, InsightFrame, LoadBlock } from '../components/Parts';
import { flaggedIcon, flaggedWord, scoreCompare, scorePercent, scoreText, countCompare, trendIcon, trendWord } from '../format';
import { useInsightAccess } from '../hooks';
import { ANALYTICS_PERIODS, type AnalyticsSummary, type FlaggedSummary, type MostUsed, type PerformanceRow, type ScorePoint, type SectionPerformance } from '../schemas';

type InsightQuery<T> = UseQueryResult<ApiPage<T, CursorPageMeta>, Error>;

/** Flagged rows shown before "Show all": a long period can return thousands of flagged answers. */
export const FLAGGED_PREVIEW = 20;

function periodLabel(days: number): string {
  return ANALYTICS_PERIODS.find((period) => period.days === days)?.label ?? `Last ${days} days`;
}

function AnalyticsBody() {
  const goBack = useGoBack(AUDIT_HOME);
  const [days, setDays] = useState(30);
  const [templateId, setTemplateId] = useState<number | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersButton = useRef<View>(null);
  const params = { days, template_id: templateId ?? undefined };

  const summary = useApiQuery(auditKeys.analytics('summary', params), ({ signal }) => fetchAnalyticsSummary(days, templateId, signal));
  const trends = useApiQuery(auditKeys.analytics('trends', params), ({ signal }) => fetchScoreTrends(days, templateId, signal));
  const templatesPerf = useApiQuery(auditKeys.analytics('template_performance', params), ({ signal }) => fetchTemplatePerformance(days, templateId, signal));
  const locationsPerf = useApiQuery(auditKeys.analytics('location_performance', params), ({ signal }) => fetchLocationPerformance(days, templateId, signal));
  const sectionsPerf = useApiQuery(auditKeys.analytics('section_performance', params), ({ signal }) => fetchSectionPerformance(days, templateId, signal));
  const flagged = useApiQuery(auditKeys.analytics('flagged', params), ({ signal }) => fetchFlaggedItems(days, templateId, signal));
  const mostUsed = useApiQuery(auditKeys.analytics('most_used', params), ({ signal }) => fetchMostUsedItems(days, templateId, signal));
  // Only published templates, as the website's filter asks: a draft has no completed inspections.
  const templates = useApiQuery(auditKeys.templates({ published_only: true }), ({ signal }) => fetchTemplates(true, signal));

  const templateName = templates.data?.data.find((template) => template.id === templateId)?.name ?? 'All templates';
  const forbidden = isForbiddenError(summary.error) && summary.data === undefined;

  return (
    <InsightFrame
      title="Analytics"
      testID="audit-analytics"
      onBack={goBack}
      trailing={<GlassButton ref={filtersButton} testID="audit-analytics-filters" label="Filters" onPress={() => setFiltersOpen(true)} />}
      onRefresh={() => Promise.all([summary.refetch(), trends.refetch(), templatesPerf.refetch(), locationsPerf.refetch(), sectionsPerf.refetch(), flagged.refetch(), mostUsed.refetch()])}
      refreshing={summary.isRefetching}
    >
      <Group>
        <Text tone="muted" accessibilityLabel={`${periodLabel(days)}, ${templateName}`}>
          {periodLabel(days)} · {templateName}
        </Text>
      </Group>
      {forbidden ? (
        <Group>
          <ForbiddenState testID="audit-analytics-forbidden" />
        </Group>
      ) : (
        <>
          <SummaryBlock query={summary} />
          <TrendBlock query={trends} />
          <PerformanceBlock title="Performance by template" testID="audit-analytics-templates" emptyTitle="No template scores in this range" query={templatesPerf} />
          <PerformanceBlock title="Performance by location" testID="audit-analytics-locations" emptyTitle="No location scores in this range" query={locationsPerf} />
          <SectionBlock query={sectionsPerf} />
          <FlaggedBlock query={flagged} />
          <MostUsedBlock query={mostUsed} templateChosen={templateId !== null} />
        </>
      )}
      <FilterSheet
        visible={filtersOpen}
        opener={filtersButton}
        days={days}
        templateId={templateId}
        templates={templates.data?.data}
        templatesError={templates.isError ? (templates.error as ErrorLike) : null}
        onRetryTemplates={() => void templates.refetch()}
        onClose={() => setFiltersOpen(false)}
        onDays={(next) => {
          setDays(next);
          setFiltersOpen(false);
        }}
        onTemplate={(next) => {
          setTemplateId(next);
          setFiltersOpen(false);
        }}
      />
    </InsightFrame>
  );
}

function SummaryBlock({ query }: { query: InsightQuery<AnalyticsSummary> }) {
  return (
    <LoadBlock query={query} title="Couldn't load the summary" testID="audit-analytics-summary">
      {(summary) => {
        const actions = [
          { key: 'open', title: 'Open', value: summary.actionsByStatus.open },
          { key: 'in_progress', title: 'In progress', value: summary.actionsByStatus.inProgress },
          { key: 'completed', title: 'Completed', value: summary.actionsByStatus.completed },
          { key: 'overdue', title: 'Overdue', value: summary.actionsByStatus.overdue },
        ];
        const points = actions.some((row) => row.value > 0) ? actions.map((row) => ({ label: row.title, value: row.value })) : [];
        return (
          <>
            <Group testID="audit-analytics-numbers">
              <Section title="Summary" variant="small" />
              <StatGrid
                testID="audit-analytics-stats"
                items={[
                  { label: 'Inspections', value: summary.inspectionsCount, caption: countCompare(summary.inspectionsCount, summary.prevInspectionsCount, summary.days) },
                  { label: 'Average score', value: summary.avgScore, format: (value) => scoreText(value), unit: '%', caption: scoreCompare(summary.avgScore, summary.prevAvgScore, summary.days) },
                  { label: 'Open actions', value: summary.openActions, caption: countCompare(summary.openActions, summary.prevOpenActions, summary.days) },
                  { label: 'Open issues', value: summary.openIssues, caption: 'Still open' },
                ]}
              />
            </Group>
            <ChartBlock
              title="Actions"
              testID="audit-analytics-actions"
              emptyTitle="No actions in this range"
              points={points}
              kind="bar"
              rows={actions.map((row) => ({ key: row.key, title: row.title, value: String(row.value), label: `${row.title}, ${row.value}` }))}
            />
          </>
        );
      }}
    </LoadBlock>
  );
}

function TrendBlock({ query }: { query: InsightQuery<ScorePoint[]> }) {
  return (
    <LoadBlock query={query} title="Couldn't load the score trend" testID="audit-analytics-trend">
      {(points) => (
        <ChartBlock
          title="Score trend"
          testID="audit-analytics-scores"
          emptyTitle="No scores in this range"
          kind="line"
          formatValue={scorePercent}
          points={points.map((point) => ({ label: point.label, value: point.avgScore }))}
          rows={points.map((point, index) => ({
            key: `${point.label}-${index}`,
            title: point.label,
            subtitle: point.count === 1 ? '1 inspection' : `${point.count} inspections`,
            value: scorePercent(point.avgScore),
            label: `${point.label}, score ${scoreText(point.avgScore)} percent, ${point.count} inspections`,
          }))}
        />
      )}
    </LoadBlock>
  );
}

function PerformanceBlock({ title, testID, emptyTitle, query }: { title: string; testID: string; emptyTitle: string; query: InsightQuery<PerformanceRow[]> }) {
  return (
    <LoadBlock query={query} title={`Couldn't load ${title.toLowerCase()}`} testID={testID}>
      {(rows) => (
        <ChartBlock
          title={title}
          testID={testID}
          emptyTitle={emptyTitle}
          kind="bar"
          horizontal
          formatValue={scorePercent}
          points={rows.map((row) => ({ label: row.name, value: row.avgScore }))}
          rows={rows.map((row, index) => ({
            key: `${row.name}-${index}`,
            title: row.name,
            subtitle: row.count === 1 ? '1 inspection' : `${row.count} inspections`,
            value: scorePercent(row.avgScore),
            label: `${row.name}, average score ${scoreText(row.avgScore)} percent, ${row.count} inspections`,
          }))}
        />
      )}
    </LoadBlock>
  );
}

function SectionBlock({ query }: { query: InsightQuery<SectionPerformance[]> }) {
  return (
    <LoadBlock query={query} title="Couldn't load section performance" testID="audit-analytics-sections">
      {(rows) => (
        <ChartBlock
          title="Performance by section"
          testID="audit-analytics-sections"
          emptyTitle="No section scores in this range"
          kind="bar"
          horizontal
          formatValue={(value) => `${scoreText(value)}%`}
          points={rows.filter((row) => row.currentScore !== null).map((row) => ({ label: row.name, value: row.currentScore ?? 0 }))}
          rows={rows.map((row, index) => ({
            key: `${row.name}-${index}`,
            title: row.name,
            icon: trendIcon(row.trend),
            subtitle: `${row.previousScore === null ? 'No earlier score' : `Was ${scoreText(row.previousScore)}%`}, ${trendWord(row.trend)}`,
            value: row.currentScore === null ? '–' : `${scoreText(row.currentScore)}%`,
            label: `${row.name}, ${row.currentScore === null ? 'no score' : `${scoreText(row.currentScore)} percent`}, ${trendWord(row.trend)}`,
          }))}
        />
      )}
    </LoadBlock>
  );
}

function FlaggedBlock({ query }: { query: InsightQuery<FlaggedSummary> }) {
  const [showAll, setShowAll] = useState(false);
  return (
    <LoadBlock query={query} title="Couldn't load flagged items" testID="audit-analytics-flagged">
      {(flagged) => (
        <Group testID="audit-analytics-flagged">
          <Section title="Flagged items" variant="small" />
          {flagged.counts.total === 0 ? (
            <EmptyState testID="audit-analytics-flagged-empty" icon="check" title="No flagged items in this range" />
          ) : (
            <>
              <Card>
                <Row title="Total" value={String(flagged.counts.total)} accessibilityLabel={`Total, ${flagged.counts.total}`} />
                <Row title="Completed" value={String(flagged.counts.completed)} accessibilityLabel={`Completed, ${flagged.counts.completed}`} />
                <Row title="Open" value={String(flagged.counts.open)} accessibilityLabel={`Open, ${flagged.counts.open}`} />
                <Row title="In progress" value={String(flagged.counts.inProgress)} accessibilityLabel={`In progress, ${flagged.counts.inProgress}`} />
                <Row title="On hold" value={String(flagged.counts.onHold)} accessibilityLabel={`On hold, ${flagged.counts.onHold}`} />
                <Row title="No action" value={String(flagged.counts.noAction)} accessibilityLabel={`No action, ${flagged.counts.noAction}`} />
              </Card>
              <Card style={{ marginTop: 12 }}>
                {(showAll ? flagged.items : flagged.items.slice(0, FLAGGED_PREVIEW)).map((item, index) => (
                  <Row
                    key={`${item.answerId ?? index}-${index}`}
                    icon={flaggedIcon(item.status)}
                    title={item.question}
                    subtitle={[item.section, item.location].filter((part) => part && part !== '').join(' · ')}
                    value={flaggedWord(item.status)}
                    accessibilityLabel={`${item.question}, ${flaggedWord(item.status)}`}
                  />
                ))}
                {!showAll && flagged.items.length > FLAGGED_PREVIEW ? (
                  <Row
                    testID="audit-analytics-flagged-all"
                    title={`Show all ${flagged.items.length} flagged items`}
                    chevron
                    onPress={() => setShowAll(true)}
                    accessibilityLabel={`Show all ${flagged.items.length} flagged items`}
                  />
                ) : null}
              </Card>
            </>
          )}
        </Group>
      )}
    </LoadBlock>
  );
}

function MostUsedBlock({ query, templateChosen }: { query: InsightQuery<MostUsed>; templateChosen: boolean }) {
  return (
    <LoadBlock query={query} title="Couldn't load most-used items" testID="audit-analytics-used">
      {(used) => {
        const empty = !templateChosen || used.skipped || used.items.length === 0;
        return (
          <ChartBlock
            title="Most-used items"
            testID="audit-analytics-used"
            emptyTitle={templateChosen && !used.skipped ? 'No items in this range' : 'Choose a template'}
            emptyMessage={templateChosen && !used.skipped ? undefined : 'Most-used items are counted for one template.'}
            kind="bar"
            horizontal
            points={empty ? [] : used.items.map((item) => ({ label: item.label, value: item.total }))}
            rows={used.items.map((item, index) => ({
              key: `${item.label}-${index}`,
              title: item.label,
              subtitle: used.dates.length > 0 && used.dates.length <= 6 ? used.dates.map((date, dateIndex) => `${date} ${item.perDate[dateIndex] ?? 0}`).join(', ') : undefined,
              value: String(item.total),
              label: `${item.label}, ${item.total} uses`,
            }))}
          />
        );
      }}
    </LoadBlock>
  );
}

function FilterSheet({
  visible,
  opener,
  days,
  templateId,
  templates,
  templatesError,
  onRetryTemplates,
  onClose,
  onDays,
  onTemplate,
}: {
  visible: boolean;
  opener: SheetProps['opener'];
  days: number;
  templateId: number | null;
  templates: TemplateSummary[] | undefined;
  templatesError: ErrorLike | null;
  onRetryTemplates: () => void;
  onClose: () => void;
  onDays: (days: number) => void;
  onTemplate: (id: number | null) => void;
}) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Filters" opener={opener}>
      <Section title="Period" variant="small" />
      <Card>
        {ANALYTICS_PERIODS.map((period) => (
          <ChoiceRow key={period.days} testID={`audit-analytics-period-${period.days}`} label={period.label} selected={days === period.days} onPress={() => onDays(period.days)} />
        ))}
      </Card>
      <Section title="Template" variant="small" />
      {templatesError && templates === undefined ? (
        <ErrorState title="Couldn't load templates" error={templatesError} onRetry={onRetryTemplates} />
      ) : (
        <Card>
          <ChoiceRow testID="audit-analytics-template-all" label="All templates" selected={templateId === null} onPress={() => onTemplate(null)} />
          {(templates ?? []).map((template) => (
            <ChoiceRow key={template.id} testID={`audit-analytics-template-${template.id}`} label={template.name} selected={templateId === template.id} onPress={() => onTemplate(template.id)} />
          ))}
        </Card>
      )}
    </Sheet>
  );
}

export function AnalyticsScreen() {
  const access = useInsightAccess();
  const goBack = useGoBack(AUDIT_HOME);
  if (!access.access || !access.analytics) {
    return (
      <InsightFrame title="Analytics" onBack={goBack} testID="audit-analytics">
        <Group>
          <ForbiddenState testID="audit-analytics-forbidden" />
        </Group>
      </InsightFrame>
    );
  }
  return <AnalyticsBody />;
}
