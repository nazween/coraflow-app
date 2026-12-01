/**
 * Reports (parity row FSMS-11): the month report of one outlet, as the website's report page lists it: the totals, each record with
 * its completion, the missed checks, the deviations and who entered the lines, and the CSV of a record form shared from
 * /fsms/export (parity row FSMS-13). It is a list, not a chart: the website shows none. A record opens its month sheet (the board's).
 *
 * Needs `fsms.verify` (an FSMS admin or a verifier): without it the screen is the forbidden state. Reads go through the query;
 * the export is a download with the person's own sign-in, online only.
 */
import React, { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { currentMonth, ExportButton, MonthStepper, StatGrid } from '@/features/opskit';
import { formatDay } from '@/features/datetime';
import { useCan } from '@/lib/modules';
import {
  Avatar,
  Banner,
  Card,
  EmptyState,
  Group,
  Pill,
  PressableScale,
  ProgressBar,
  Row,
  Section,
  Segmented,
  Sheet,
  Text,
  useTheme,
  type SegmentOption,
} from '@/ui';

import { OutletPicker } from '../../board/components/OutletPicker';
import { clock } from '../../board/dates';
import { BOARD_ROUTE, monthParam, sheetRoute, useFsmsBootstrap, useOpen, useOutletChoice } from '../../board/hooks';
import { formIcon } from '../../board/status';
import { CSV_MIME, EXPORT_PATH, exportFileName, exportQuery } from '../api';
import { AdminForbidden, AdminFrame, AdminLoad, loadingRows } from '../components/AdminFrame';
import { BarAction, type SheetOpener } from '../components/SheetOpeners';
import { REPORTS_FORBIDDEN_TITLE, useReportQuery } from '../hooks';
import { completionText, mapReport, NO_COMPLETION, percent } from '../report';
import type { ExportForm, PersonReport, TileReport } from '../report';

const TEST_ID = 'fsms-report';

/** The parts of the report: the website's tabs, without its month sheet (a record's row opens that). */
const TABS: readonly SegmentOption[] = [
  { value: 'overview', label: 'Overview' },
  { value: 'missed', label: 'Missed' },
  { value: 'deviations', label: 'Deviations' },
  { value: 'people', label: 'People' },
];
type ReportTab = 'overview' | 'missed' | 'deviations' | 'people';

const MISSED_EXPLAINED =
  'A timed check is missed 45 minutes after its time with nothing recorded; a service check 3 hours after the service starts; a daily, weekly or monthly check when its day, week or month is over.';
const PEOPLE_EXPLAINED = 'Who recorded the lines. "Late" means typed in more than 30 minutes after the time the person gave for the check.';

const plural = (count: number, word: string): string => `${count} ${count === 1 ? word : `${word}s`}`;

export interface ReportsScreenProps {
  /** An outlet the route names (it must be one the server lists for this person). */
  outlet?: number | null;
  /** The month the route names, `Y-m`. Default this month. */
  month?: string | null;
}

/** One record of the month: its completion and what was missed, out of limit and late. Pressed, it opens the month sheet. */
function TileRow({ tile, onOpen }: { tile: TileReport; onOpen: (tile: TileReport) => void }) {
  const { space } = useTheme();
  const testID = `${TEST_ID}-tile-${tile.key}`;
  const spoken = [
    tile.title,
    `${tile.done} of ${tile.expected} checks.`,
    tile.asNeeded ? 'Kept as needed.' : `Completion ${completionText(tile.completion)}.`,
    tile.missed ? `${plural(tile.missed, 'check')} missed.` : '',
    tile.deviations ? `${plural(tile.deviations, 'deviation')}.` : '',
    tile.late ? `${plural(tile.late, 'line')} entered late.` : '',
  ]
    .filter((part) => part !== '')
    .join(' ');

  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityHint="Opens the month sheet"
      onPress={() => onOpen(tile)}
      scaleTo={0.99}
      style={{ gap: space.sm, padding: space.lg, minHeight: 56 }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.md }}>
        <Text role="callout" tone="lagoon" style={{ flex: 1 }}>
          {tile.title}
        </Text>
        <Text role="callout" tone="lagoon" tabular testID={`${testID}-completion`}>
          {completionText(tile.completion)}
        </Text>
      </View>
      <Text role="caption" tone="muted">
        {[tile.subtitle, tile.ref].filter((part) => part !== '').join(' · ')}
      </Text>
      {tile.completion !== null ? (
        <ProgressBar value={tile.completion / 100} height={6} accessibilityLabel={`${tile.title}, completion`} valueText={completionText(tile.completion)} />
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
        <Text role="subhead" tone="muted" tabular testID={`${testID}-checks`}>
          {tile.done} of {tile.expected} checks
        </Text>
        {tile.asNeeded ? <Pill label="As needed" icon="clip" tone="grey" /> : null}
        {tile.missed > 0 ? <Pill label={`${tile.missed} missed`} icon="x-circle" tone="coral" /> : null}
        {tile.deviations > 0 ? <Pill label={plural(tile.deviations, 'deviation')} icon="alert" tone="danger" /> : null}
        {tile.late > 0 ? <Pill label={`${plural(tile.late, 'line')} entered late`} icon="clock" tone="coral" /> : null}
      </View>
    </PressableScale>
  );
}

/**
 * Who recorded lines: the person, their lines, how many of them were late and how many deviations, as the website's "By person"
 * tab lists them, and under it the website's share bar: their lines against whoever recorded the most.
 */
function PersonRow({ person }: { person: PersonReport }) {
  const { space } = useTheme();
  const lines = plural(person.entries, 'line');
  const late = `${person.late} (${percent(person.late, person.entries)}%) entered late`;
  return (
    <View style={{ paddingTop: 10, paddingBottom: 12, paddingHorizontal: space.lg, gap: space.sm }} testID={`${TEST_ID}-person-${person.id}`}>
      <View accessible accessibilityLabel={[person.name, lines, late, plural(person.deviations, 'deviation')].join('. ')} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <Avatar name={person.name} />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text role="callout" tone="text">
            {person.name}
          </Text>
          <Text role="caption" tone="muted" testID={`${TEST_ID}-person-${person.id}-late`}>
            {`${late} · ${plural(person.deviations, 'deviation')}`}
          </Text>
        </View>
        <Text role="subhead" tone="lagoon" tabular style={{ flexShrink: 0 }}>
          {lines}
        </Text>
      </View>
      <ProgressBar value={person.share} height={6} accessibilityLabel="Lines recorded, against whoever recorded the most" valueText={lines} testID={`${TEST_ID}-person-${person.id}-share`} />
    </View>
  );
}

/** One file a record form can be shared as. */
function ExportRow({ form, outletId, outletName, month }: { form: ExportForm; outletId: number; outletName: string; month: string }) {
  return (
    <Row
      testID={`${TEST_ID}-export-row-${form.form}`}
      icon={formIcon(form.icon)}
      title={form.label}
      subtitle={[form.ref, plural(form.tiles, 'record')].filter((part) => part !== '').join(' · ')}
      trailing={
        <ExportButton
          label="Share CSV"
          path={EXPORT_PATH}
          query={exportQuery(outletId, month, form.form)}
          fileName={exportFileName(form.form, outletName, month)}
          mime={CSV_MIME}
          title={`Share CSV of ${form.label}`}
          testID={`${TEST_ID}-export-${form.form}`}
        />
      }
    />
  );
}

/**
 * The month report of an outlet. The outlet is picked as on the board (the pick is remembered) and the month stepped back from
 * this one; the report is asked for again for each.
 */
export function ReportsScreen({ outlet = null, month: routeMonth = null }: ReportsScreenProps) {
  const { space } = useTheme();
  const open = useOpen();
  const thisMonth = currentMonth();
  const access = useCan('fsms.access');
  const verifier = useCan('fsms.verify');
  const allowed = access && verifier;
  const bootstrap = useFsmsBootstrap();
  const fsms = bootstrap.data?.data ?? null;
  const outlets = useMemo(() => fsms?.outlets ?? [], [fsms]);
  const { outletId, choose } = useOutletChoice(outlets, outlet);
  const [chosenMonth, setChosenMonth] = useState<string | null>(monthParam(routeMonth ?? undefined));
  // A month after this one has no report yet: the website's month field stops here too.
  const shownMonth = chosenMonth !== null && chosenMonth <= thisMonth ? chosenMonth : thisMonth;
  const [tab, setTab] = useState<ReportTab>('overview');
  const [exporting, setExporting] = useState(false);
  const exportOpener = useRef<View>(null);
  const report = useReportQuery(allowed ? outletId : null, shownMonth);
  const model = useMemo(() => mapReport(report.data?.data ?? null, fsms?.forms ?? {}), [report.data, fsms]);
  const outletName = outlets.find((candidate) => candidate.id === outletId)?.name ?? '';
  // The outlets come from the bootstrap, so without it there is no report to ask for. Until it is on the phone the rows load;
  // when it failed, that failure is the one the screen shows, and Try again asks for it again (the report then follows).
  const bootstrapMissing = fsms === null;
  const loadFailed = bootstrapMissing && bootstrap.error !== null;
  const loadError = bootstrapMissing ? (bootstrap.error ?? report.error) : report.error;
  const retrying = report.isRefetching || bootstrap.isRefetching;
  const retry = () => {
    if (loadFailed) return void bootstrap.refetch();
    // With no outlet to report on there is no report to ask for again (the server would refuse the outlet 0).
    if (outletId !== null) void report.refetch();
  };

  if (!allowed) {
    return (
      <AdminForbidden
        title="Reports"
        sentence={access ? REPORTS_FORBIDDEN_TITLE : null}
        testID={TEST_ID}
        fallback={BOARD_ROUTE}
      />
    );
  }

  const openSheet = (tile: TileReport) => {
    if (outletId !== null) open(sheetRoute(outletId, tile.key, shownMonth));
  };

  let body: React.ReactNode = null;
  if (model) {
    const empty = model.tiles.length === 0;
    body = (
      <Group testID={`${TEST_ID}-${tab}`}>
        {tab === 'overview' ? (
          <>
            <StatGrid
              testID={`${TEST_ID}-stats`}
              items={[
                {
                  key: 'completion',
                  label: 'Checks done on schedule',
                  value: model.totals.completion === null ? NO_COMPLETION : model.totals.completion,
                  unit: model.totals.completion === null ? undefined : '%',
                  caption: `${model.month}, to ${formatDay(model.to)}`,
                },
                { key: 'lines', label: 'Lines recorded', value: model.totals.entries },
                { key: 'missed', label: 'Missed checks', value: model.totals.missed },
                { key: 'deviations', label: 'Deviations', value: model.totals.deviations },
              ]}
            />
            <Text role="caption" tone="muted" testID={`${TEST_ID}-verified`}>
              {model.verifiedText}
            </Text>
            <Section title="By record" aside={plural(model.tiles.length, 'record')}>
              {empty ? (
                <EmptyState
                  testID={`${TEST_ID}-empty`}
                  icon="building"
                  tone="fill"
                  title="Nothing is set up for this outlet"
                  message="An FSMS admin can switch on kitchen forms for it, or add equipment, in Settings."
                />
              ) : (
                <Card testID={`${TEST_ID}-tiles`}>
                  {model.tiles.map((tile) => (
                    <TileRow key={tile.key} tile={tile} onOpen={openSheet} />
                  ))}
                </Card>
              )}
            </Section>
          </>
        ) : null}
        {tab === 'missed' ? (
          <>
            <Text role="caption" tone="muted">
              {MISSED_EXPLAINED}
            </Text>
            {model.missed.length === 0 ? (
              <EmptyState testID={`${TEST_ID}-empty`} title="No missed checks" message="Every check that was due this month was recorded." />
            ) : (
              <Card testID={`${TEST_ID}-missed`}>
                {model.missed.map((missed, index) => (
                  <Row
                    key={`${missed.date}-${missed.title}-${missed.check}-${index}`}
                    testID={`${TEST_ID}-missed-${index}`}
                    title={`${missed.title}: ${missed.check}`}
                    subtitle={[formatDay(missed.date), `Due ${missed.dueText}`, missed.subtitle].filter((part) => part !== '').join(' · ')}
                    trailing={<Pill label={missed.stateLabel} icon={missed.still_open ? 'clock' : 'x-circle'} tone={missed.still_open ? 'coral' : 'grey'} />}
                  />
                ))}
              </Card>
            )}
          </>
        ) : null}
        {tab === 'deviations' ? (
          model.deviations.length === 0 ? (
            <EmptyState testID={`${TEST_ID}-empty`} title="No deviations this month" message="Every reading was inside its limit." />
          ) : (
            <Card testID={`${TEST_ID}-deviations`}>
              {model.deviations.map((deviation, index) => (
                <View key={`${deviation.date}-${deviation.title}-${index}`} style={{ gap: space.sm, padding: space.lg }} testID={`${TEST_ID}-deviation-${index}`}>
                  <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.md }}>
                    <Text role="callout" tone="lagoon" style={{ flex: 1 }}>
                      {deviation.title}
                    </Text>
                    <Text role="subhead" tone="muted" tabular>
                      {[formatDay(deviation.date), clock(deviation.time)].filter((part) => part !== '').join(' · ')}
                    </Text>
                  </View>
                  <Text role="caption" tone="muted">
                    {[deviation.subtitle, deviation.ref].filter((part) => part !== '').join(' · ')}
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
                    <Pill label="Deviation" icon="alert" tone="danger" />
                    {deviation.summary ? (
                      <Text role="callout" tone="text" tabular>
                        {deviation.summary}
                      </Text>
                    ) : null}
                  </View>
                  {deviation.corrective ? (
                    <Banner tone="warn" icon="alert" title="Corrective action" message={deviation.corrective} />
                  ) : (
                    <Text role="caption" tone="muted">
                      No corrective action was written.
                    </Text>
                  )}
                  <Text role="subhead" tone="muted">
                    Entered by {deviation.by}
                  </Text>
                </View>
              ))}
            </Card>
          )
        ) : null}
        {tab === 'people' ? (
          model.people.length === 0 ? (
            <EmptyState testID={`${TEST_ID}-empty`} title="Nothing recorded this month" message="Who records a line shows here." />
          ) : (
            <>
              <Text role="caption" tone="muted">
                {PEOPLE_EXPLAINED}
              </Text>
              <Card testID={`${TEST_ID}-people`}>
                {model.people.map((person) => (
                  <PersonRow key={person.id} person={person} />
                ))}
              </Card>
            </>
          )
        ) : null}
      </Group>
    );
  }

  // No outlet to report on: the query waits, and the screen says so instead of showing loading rows for good.
  const noOutlet = model === null && outletId === null && fsms !== null && !report.isError;

  return (
    <>
      <AdminFrame
        title="Reports"
        testID={TEST_ID}
        fallback={BOARD_ROUTE}
        onRefresh={retry}
        refreshing={retrying}
        trailing={
          model && model.formsToExport.length > 0 && outletId !== null ? (
            <BarAction label="Export as CSV" icon="share" onPress={() => setExporting(true)} opener={exportOpener} testID={`${TEST_ID}-export`} />
          ) : undefined
        }
      >
        <Group>
          <View style={{ gap: space.md }}>
            <OutletPicker outlets={outlets} outletId={outletId} onChange={choose} testID={`${TEST_ID}-outlets`} />
            <MonthStepper value={shownMonth} onChange={setChosenMonth} max={thisMonth} testID={`${TEST_ID}-month`} />
            <Segmented options={TABS} value={tab} onChange={(value) => setTab(value as ReportTab)} accessibilityLabel="Part of the report" testID={`${TEST_ID}-tabs`} />
          </View>
        </Group>
        {noOutlet ? (
          <Group>
            <EmptyState testID={`${TEST_ID}-no-outlet`} icon="building" tone="fill" title="No outlet yet" message="An FSMS admin needs to add an outlet in Settings." />
          </Group>
        ) : (
          <AdminLoad
            testID={`${TEST_ID}-load`}
            error={loadError}
            pending={model === null}
            paused={report.fetchStatus === 'paused' || bootstrap.fetchStatus === 'paused'}
            errorTitle={loadFailed ? "Couldn't load the outlets" : "Couldn't load the report"}
            forbiddenTitle={REPORTS_FORBIDDEN_TITLE}
            onRetry={retry}
            retrying={retrying}
            skeleton={loadingRows(`${TEST_ID}-load`, 5)}
          >
            {body}
          </AdminLoad>
        )}
      </AdminFrame>
      <ExportSheet
        visible={exporting}
        onClose={() => setExporting(false)}
        forms={model?.formsToExport ?? []}
        outletId={outletId}
        outletName={outletName}
        month={shownMonth}
        monthName={model?.month ?? ''}
        opener={exportOpener}
      />
    </>
  );
}

/** The record forms of the report, each with its CSV: one file holds one form, for the month and the outlet on screen. */
function ExportSheet({
  visible,
  onClose,
  forms,
  outletId,
  outletName,
  month,
  monthName,
  opener,
}: {
  visible: boolean;
  onClose: () => void;
  forms: readonly ExportForm[];
  outletId: number | null;
  outletName: string;
  month: string;
  monthName: string;
  /** The Export as CSV button of the bar: screen reader focus goes back to it when the sheet closes. */
  opener: SheetOpener;
}) {
  const { space } = useTheme();
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Share as CSV"
      subtitle={[monthName, outletName].filter((part) => part !== '').join(' · ')}
      detents={['fit', 'large']}
      opener={opener}
    >
      {forms.length === 0 || outletId === null ? null : (
        <Group>
          <Text role="subhead" tone="muted" style={{ marginBottom: space.md }}>
            One file for each record form: every line recorded this month, with its result and corrective action.
          </Text>
          <Card>
            {forms.map((form) => (
              <ExportRow key={form.form} form={form} outletId={outletId} outletName={outletName} month={month} />
            ))}
          </Card>
        </Group>
      )}
    </Sheet>
  );
}
