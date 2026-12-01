import React, { useState } from 'react';
import { View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import type { UseQueryResult } from '@tanstack/react-query';

import { DateField, StatGrid } from '@/features/opskit';
import { formatDay } from '@/features/datetime';
import { isApiError } from '@/lib/api';

import { Button, Card, ErrorState, Field, Group, LinkButton, NavBar, Row, Section, SkeletonRow, Text, toast, useTheme, type ErrorLike } from '@/ui';

import { AdminBoard, BACK, waitingMode } from '../components/AdminScreen';
import { MINIBAR_REPORTS_ROUTE, REPORTS_ROUTE, open } from '../navigation';
import { useAdminAllowed, useReport } from '../hooks';
import { humanizeKey, reportDraftError, safeCommandUrl, type HousekeepingReport, type MinibarReport, type Quantity, type ReportKind, type ReportRange, type Reports } from '../schemas';

export interface ReportsScreenProps {
  /** `housekeeping` (the default) or `minibar`. */
  kind?: string | string[] | null;
}

const COPY: Record<ReportKind, { title: string; form: string; other: { label: string; subtitle: string; route: string } }> = {
  housekeeping: { title: 'Reports', form: 'Housekeeping report', other: { label: 'Minibar reports', subtitle: 'Consumption by room and the second refills', route: MINIBAR_REPORTS_ROUTE } },
  minibar: { title: 'Minibar reports', form: 'Minibar report', other: { label: 'Housekeeping reports', subtitle: 'Services done and not done, by day and by attendant', route: REPORTS_ROUTE } },
};

/** The server's first sentence about one input of the range (a 422 on `from`, `to` or `room`), or undefined. */
function fieldError(error: unknown, name: 'from' | 'to' | 'room'): string | undefined {
  return isApiError(error) && error.status === 422 ? error.fields[name]?.[0] : undefined;
}

const NOTICE_TITLE = 'Reports are now in Housekeeping Command';
const NOTICE_TEXT =
  'The housekeeping report (services done, DND, Double Lock, Service Refused and Refused, by attendant, towels and items) and the Minibar report ' +
  '(consumption by room and area, second refills, and the history of every refill) are read in Housekeeping Command, under Reports, with a CSV export. ' +
  'Pick a day or a range there.';
const NOTICE_FOOTER = 'Housekeeping Command opens on the resort network only, with its own sign-in.';
const NO_ADDRESS = 'Housekeeping Command has no address yet. Ask the system administrator to set it.';

/** "Soda x3, Chips x1" */
function quantities(items: readonly Quantity[]): string {
  return items.map((item) => `${item.label} x${item.qty}`).join(', ');
}

/** "12 done · 2 DND · 1 Double lock": the counts of one day, leaving out the zeros. */
function dayLine(counts: { done: number; dnd: number; double_lock: number; service_refused: number; refused: number }): string {
  return [
    counts.dnd ? `${counts.dnd} DND` : null,
    counts.double_lock ? `${counts.double_lock} double lock` : null,
    counts.service_refused ? `${counts.service_refused} service refused` : null,
    counts.refused ? `${counts.refused} refused` : null,
  ]
    .filter((part): part is string => part !== null)
    .join(' · ');
}

function HousekeepingSummary({ report }: { report: HousekeepingReport }) {
  const totals = report.totals;
  const counters = (items: Record<string, number>) => Object.entries(items).filter(([, qty]) => qty > 0);
  const label = (key: string) => report.labels[key] ?? humanizeKey(key);
  const given = [...counters(totals.towels).map(([key, qty]) => ({ label: label(key), qty, kind: 'towel' })), ...counters(totals.items).map(([key, qty]) => ({ label: label(key), qty, kind: 'item' }))];
  return (
    <View testID="hk-admin-report-summary">
      <Group>
        <StatGrid
          items={[
            { label: 'Done', value: totals.done },
            { label: 'Do not disturb', value: totals.dnd },
            { label: 'Double lock', value: totals.double_lock },
            { label: 'Service refused', value: totals.service_refused },
            { label: 'Refused', value: totals.refused },
          ]}
        />
      </Group>
      {report.days.length > 0 ? (
        <Group>
          <Section title="By day">
            <Card>
              {report.days.map((day) => {
                const line = dayLine(day);
                return (
                  <Row
                    key={day.date}
                    icon="cal"
                    title={formatDay(day.date) || day.date}
                    subtitle={line || undefined}
                    value={`${day.done} done`}
                    accessibilityLabel={`${formatDay(day.date) || day.date}, ${day.done} done${line ? `, ${line}` : ''}.`}
                  />
                );
              })}
            </Card>
          </Section>
        </Group>
      ) : null}
      {report.attendants.length > 0 ? (
        <Group>
          <Section title="By attendant">
            <Card>
              {report.attendants.map((attendant, index) => (
                <Row key={`${attendant.name}-${index}`} icon="hk" title={attendant.name} value={`${attendant.done} done`} />
              ))}
            </Card>
          </Section>
        </Group>
      ) : null}
      {given.length > 0 ? (
        <Group>
          <Section title="Towels and items">
            <Card>
              {given.map((entry) => (
                <Row key={entry.label} icon={entry.kind === 'towel' ? 'bed' : 'bottle'} title={entry.label} value={String(entry.qty)} />
              ))}
            </Card>
          </Section>
        </Group>
      ) : null}
    </View>
  );
}

function MinibarSummary({ report }: { report: MinibarReport }) {
  const items = Object.entries(report.items).filter(([, qty]) => qty > 0);
  return (
    <View testID="hk-admin-report-summary">
      <Group>
        <StatGrid
          items={[
            { label: 'Items', value: report.total },
            { label: 'First refill', value: report.first_total },
            { label: 'Second refill', value: report.second_total },
            { label: 'Second refills', value: report.second_refills },
          ]}
        />
      </Group>
      {report.rooms.length > 0 ? (
        <Group>
          <Section title="By room">
            <Card>
              {report.rooms.map((room) => (
                <Row
                  key={room.id || room.label}
                  icon="bed"
                  title={room.label}
                  subtitle={room.second_refills > 0 ? `${room.second_refills} ${room.second_refills === 1 ? 'second refill' : 'second refills'}` : undefined}
                  value={`${room.total} items`}
                />
              ))}
            </Card>
          </Section>
        </Group>
      ) : null}
      {items.length > 0 ? (
        <Group>
          <Section title="Items">
            <Card>
              {items.map(([key, qty]) => (
                // The report keys an item by its key and sends no label; the words are the key's.
                <Row key={key} icon="bottle" title={humanizeKey(key)} value={String(qty)} />
              ))}
            </Card>
          </Section>
        </Group>
      ) : null}
      {report.second_list.length > 0 ? (
        <Group>
          <Section title="Second refills">
            <Card>
              {report.second_list.map((refill, index) => (
                <Row
                  key={`${refill.id}-${index}`}
                  icon="bottle"
                  title={`${refill.label} · ${formatDay(refill.date) || refill.date}`}
                  subtitle={[quantities(refill.items), refill.by, refill.at ? `at ${refill.at}` : null].filter(Boolean).join(' · ') || undefined}
                  value={`${refill.total} ${refill.total === 1 ? 'item' : 'items'}`}
                />
              ))}
            </Card>
          </Section>
        </Group>
      ) : null}
    </View>
  );
}

/**
 * `/m/hk/admin/reports` and `/m/hk/admin/minibar-reports` (HK-17, HK-18). The website's report pages only say that the reports moved to
 * Housekeeping Command (the TV box) and link to it: this screen shows the same notice, with a button that opens the address in the
 * browser, and under it a read-only summary of the day or range picked. There is no export here: the CSV is Housekeeping Command's. When
 * the answer has no `report` key (the owner may drop it on the server) only the notice is shown.
 *
 * States: a skeleton with the footprint of the notice; the error with "Try again"; offline (the notice and the summary stay); and
 * forbidden without `hk.admin` or on a 403. Once one answer is here, a new range never takes the notice or the form away: it loads, or
 * fails with "Try again", under the form, and a 422 on `from`, `to` or `room` is said under that input.
 */
export function ReportsScreen({ kind }: ReportsScreenProps = {}) {
  const { space } = useTheme();
  const allowed = useAdminAllowed();
  const reportKind: ReportKind = (Array.isArray(kind) ? kind[0] : kind) === 'minibar' ? 'minibar' : 'housekeeping';
  const copy = COPY[reportKind];
  // What the form holds; `applied` is what was asked for (null: the service day, the server's default).
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [room, setRoom] = useState('');
  const [applied, setApplied] = useState<ReportRange | null>(null);
  // The sentence about the range shows after Show was pressed, not while the second date is still being picked.
  const [tried, setTried] = useState(false);
  const query = useReport(reportKind, applied ?? { from: null, to: null, room: null }, allowed);
  // The last answer that came, kept while another range loads or fails: the notice, the way to Housekeeping Command and the form stay
  // on screen, so the person can change the range that failed. (State that follows the query, adjusted during render.)
  const [lastGood, setLastGood] = useState<Reports | null>(null);
  if (query.data !== undefined && query.data !== lastGood) setLastGood(query.data);
  const board = (query.data === undefined && lastGood !== null ? { ...query, data: lastGood } : query) as UseQueryResult<Reports, Error>;
  // Where the range on the form stands when it is not on screen yet: on its way, offline, or failed (under the form, with Try again).
  const rangeState = query.data === undefined ? waitingMode(query) : null;
  const navBar = <NavBar testID="hk-admin-reports-nav" title={copy.title} largeTitle leading={BACK} />;

  const show = () => {
    const next: ReportRange = { from: from || null, to: to || null, room: reportKind === 'minibar' ? room.trim() || null : null };
    setTried(true);
    if (reportDraftError(next) === null) setApplied(next);
  };
  const backToServiceDay = () => {
    setFrom('');
    setTo('');
    setRoom('');
    setTried(false);
    setApplied(null);
  };

  const openCommand = async (url: string) => {
    try {
      await WebBrowser.openBrowserAsync(url);
    } catch {
      toast({ message: "Couldn't open that page.", tone: 'info' });
    }
  };

  return (
    <AdminBoard testID="hk-admin-reports" navBar={navBar} allowed={allowed} query={board} errorTitle="Couldn't load the reports" skeleton={<SkeletonRow count={3} card lines={2} accessibilityLabel="Loading the reports" />}>
      {(data: Reports) => {
        const url = safeCommandUrl(data.command_url);
        const draftError = reportDraftError({ from: from || null, to: to || null });
        const fromError = fieldError(query.error, 'from');
        const toError = fieldError(query.error, 'to');
        const roomError = fieldError(query.error, 'room');
        const fieldsSaidIt = Boolean(fromError || toError || roomError);
        return (
          <View>
            <Group>
              <Card padded testID="hk-admin-reports-notice">
                <Text role="title2" tone="lagoon">
                  {NOTICE_TITLE}
                </Text>
                <Text role="body">{NOTICE_TEXT}</Text>
                {url ? (
                  <Button testID="hk-admin-reports-open" label="Open Reports in Housekeeping Command" icon="envopen" block onPress={() => void openCommand(url)} />
                ) : (
                  <Text testID="hk-admin-reports-no-address" role="subhead" tone="coralInk">
                    {NO_ADDRESS}
                  </Text>
                )}
                <Text role="caption" tone="muted">
                  {NOTICE_FOOTER}
                </Text>
              </Card>
            </Group>

            <Group>
              <Card>
                <Row testID="hk-admin-reports-other" icon="chart" title={copy.other.label} subtitle={copy.other.subtitle} onPress={() => open(copy.other.route)} />
              </Card>
            </Group>

            {data.report ? (
              <>
                <Group>
                  <Section variant="small" title={copy.form}>
                    <Card padded>
                      <DateField testID="hk-admin-report-from" label="From" value={from || null} onChange={setFrom} error={fromError} />
                      <View style={{ height: space.md }} />
                      <DateField testID="hk-admin-report-to" label="To" value={to || null} onChange={setTo} error={toError} />
                      {reportKind === 'minibar' ? (
                        <>
                          <View style={{ height: space.md }} />
                          <Field testID="hk-admin-report-room" label="Room" value={room} onChange={setRoom} maxLength={20} autoCapitalize="none" autoCorrect={false} hint="Leave empty for every room." error={roomError} />
                        </>
                      ) : null}
                      <View style={{ height: space.md }} />
                      {tried && draftError ? (
                        <Text testID="hk-admin-report-range-error" role="subhead" tone="danger">
                          {draftError}
                        </Text>
                      ) : null}
                      <View style={{ height: space.sm }} />
                      <Button testID="hk-admin-report-show" label="Show" variant="secondary" onPress={show} />
                      {applied ? <LinkButton testID="hk-admin-report-reset" label="Service day" size="sm" onPress={backToServiceDay} /> : null}
                    </Card>
                  </Section>
                </Group>
                {rangeState === 'error' ? (
                  fieldsSaidIt ? null : (
                    <Group>
                      <ErrorState testID="hk-admin-report-range-failed" title="Couldn't load this range" error={query.error as ErrorLike} onRetry={() => void query.refetch()} retrying={query.isFetching} />
                    </Group>
                  )
                ) : rangeState === 'offline' ? (
                  <Group>
                    <Text testID="hk-admin-report-range-offline" role="subhead" tone="muted">
                      This range loads as soon as the phone is back online.
                    </Text>
                  </Group>
                ) : rangeState === 'loading' ? (
                  <Group testID="hk-admin-report-range-loading">
                    <SkeletonRow count={3} card lines={2} accessibilityLabel="Loading the report" />
                  </Group>
                ) : data.report.kind === 'minibar' ? (
                  <MinibarSummary report={data.report} />
                ) : (
                  <HousekeepingSummary report={data.report} />
                )}
              </>
            ) : null}
          </View>
        );
      }}
    </AdminBoard>
  );
}
