import React, { useCallback, useState } from 'react';
import { ScrollView, View, type LayoutChangeEvent } from 'react-native';

import { formatLong, todayYmd } from '@/features/datetime';
import { MonthStepper } from '@/features/opskit';
import { useIsSharedDevice } from '@/lib/auth';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  NavBar,
  OfflineBanner,
  Pill,
  PressableScale,
  Screen,
  SkeletonRow,
  Text,
  useTheme,
  type ErrorLike,
} from '@/ui';
import { radius } from '@/ui/theme';

import type { FsmsEntry, FsmsSheet, SheetRow } from '../../schemas';
import { StateFrame } from '../components/StateFrame';
import { clock, monthOf, wallText } from '../dates';
import { isForbiddenError, isNotFoundError, recordRoute, useFsmsBootstrap, useGoBack, useMonthSheet, useOpen, useOutletChoice } from '../hooks';
import { flagLook, stateLook } from '../status';

export const OFFLINE_SHARED_MESSAGE = "You're offline. This phone is shared, so nothing is kept on it. The sheet shows again when you are back online.";
export const OFFLINE_EMPTY_MESSAGE = "You're offline and this sheet isn't saved on this phone yet. It shows when you are back online.";

/**
 * The least width of the sticky first column (the day). It grows with its own content, so a status caption under the day ("Submitted")
 * is never squeezed into a word broken in the middle at a larger text size; the scrolling columns take what is left.
 */
export const DAY_COLUMN = 84;
/** The width of a check column, and of the "Lines" column of a form with no checks. */
export const SLOT_COLUMN = 160;
export const LINES_COLUMN = 280;
/** The width of the last column, "Verified by", as on the website's paper sheet. */
export const VERIFIED_COLUMN = 160;
/** The least height of a row: a 56 pt target. */
export const ROW_MIN = 56;

export interface SheetScreenProps {
  /** The outlet the route names. */
  outlet?: number | null;
  /** The tile key the route names (`temp_log:u3`, `cooking:slunch`, `thawing`). */
  tile?: string | null;
  /** The month the route names, `Y-m`. Default: this month. */
  month?: string | null;
}

/** "Sun 22" for a day, "Week of 16 Nov" for a week, "Nov" for a month. */
export function rowLabel(date: string, cadenceIsDay: boolean): string {
  const [, month, day] = date.split('-').map(Number);
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  if (!month || !day) return date;
  return cadenceIsDay ? String(day) : `${day} ${names[month - 1]}`;
}

/** Heights of the rows of the two panes, so a row is as tall in the sticky column as in the scrolling columns. Rows only grow. */
function useRowHeights() {
  const [heights, setHeights] = useState<Record<number, number>>({});
  const report = useCallback((index: number, event: LayoutChangeEvent) => {
    const height = Math.ceil(event.nativeEvent.layout.height);
    setHeights((previous) => (previous[index] !== undefined && previous[index] >= height ? previous : { ...previous, [index]: height }));
  }, []);
  return { heights, report };
}

interface CellProps {
  row: SheetRow;
  index: number;
  sheet: FsmsSheet;
}

function entryOf(row: SheetRow, entryId: number | null): FsmsEntry | undefined {
  return entryId === null ? undefined : row.entries.find((entry) => entry.id === entryId);
}

/** What a screen reader says for the day of a row: "Sunday, 1 November 2026", or "Period from Monday, 2 November 2026". */
export function spokenDay(date: string, cadenceIsDay: boolean): string {
  const long = formatLong(date);
  if (!long) return date;
  return cadenceIsDay ? long : `Period from ${long}`;
}

/** One line in words, for a screen reader: its flag, what it said, when, who, and its corrective action. */
function spokenEntry(entry: FsmsEntry): string {
  return [
    flagLook(entry.flag).label,
    entry.summary,
    entry.check_time ? clock(entry.check_time) : '',
    entry.by,
    entry.corrective_action ? `corrective action: ${entry.corrective_action}` : '',
  ]
    .filter(Boolean)
    .join(', ');
}

/** What a check cell says: the line, the state of a check that has none, "later" for a day to come, or "no check". */
export function slotSpeech(row: SheetRow, index: number): string {
  const slot = row.slots[index];
  if (!slot) return 'no check';
  if (row.future) return 'later';
  const entry = entryOf(row, slot.entry_id);
  return entry ? spokenEntry(entry) : stateLook(slot.status).label;
}

/** What the lines cell of a form with no checks says. */
export function linesSpeech(row: SheetRow): string {
  if (row.entries.length === 0) return row.future ? 'later' : 'nothing recorded';
  return row.entries.map(spokenEntry).join('; ');
}

/** The corrective action under a line that has one, in words: on paper it is the part of a deviation that matters. */
function CorrectiveAction({ entry }: { entry: FsmsEntry }) {
  if (!entry.corrective_action) return null;
  return (
    <Text role="caption" tone="text" testID={`fsms-sheet-corrective-${entry.id}`}>
      {`Corrective action: ${entry.corrective_action}`}
    </Text>
  );
}

/** One check of one day: its status as an icon and a word, and what the line said and when. */
function SlotCell({ row, index }: CellProps) {
  const { space } = useTheme();
  const slot = row.slots[index];
  if (!slot || row.future) {
    return (
      <Text role="subhead" tone="muted">
        {slot && row.future ? 'Later' : '–'}
      </Text>
    );
  }
  const entry = entryOf(row, slot.entry_id);
  const look = entry ? flagLook(entry.flag) : stateLook(slot.status);
  return (
    <View style={{ gap: space.xs }}>
      <View style={{ alignSelf: 'flex-start' }}>
        <Pill label={look.label} icon={look.icon} tone={look.tone} />
      </View>
      {entry ? (
        <>
          {entry.summary ? (
            <Text role="callout" tone="text" tabular>
              {entry.summary}
            </Text>
          ) : null}
          <Text role="caption" tone="muted">
            {[entry.check_time ? clock(entry.check_time) : null, entry.by].filter(Boolean).join(' · ')}
          </Text>
          <CorrectiveAction entry={entry} />
        </>
      ) : null}
    </View>
  );
}

/** The lines of a day of a form with no scheduled checks: one block per line. */
function LinesCell({ row }: CellProps) {
  const { space } = useTheme();
  if (row.entries.length === 0) {
    return (
      <Text role="subhead" tone="muted">
        {row.future ? 'Later' : '–'}
      </Text>
    );
  }
  return (
    <View style={{ gap: space.sm }}>
      {row.entries.map((entry) => {
        const look = flagLook(entry.flag);
        return (
          <View key={entry.id} style={{ gap: space.xs }}>
            <View style={{ alignSelf: 'flex-start' }}>
              <Pill label={look.label} icon={look.icon} tone={look.tone} />
            </View>
            {entry.summary ? (
              <Text role="callout" tone="text" tabular>
                {entry.summary}
              </Text>
            ) : null}
            <Text role="caption" tone="muted">
              {[entry.check_time ? clock(entry.check_time) : null, entry.by].filter(Boolean).join(' · ')}
            </Text>
            <CorrectiveAction entry={entry} />
          </View>
        );
      })}
    </View>
  );
}

/**
 * The month sheet table: the paper sheet of one tile. The first column (the day) stays put while the others scroll sideways; rows
 * are as tall in both parts. A form with scheduled checks has one column per check, headed by its label and time; a form with none
 * has one column of lines. Every cell says its status in words with an icon, never by colour alone.
 */
export function SheetTable({ sheet, onOpenRecord }: { sheet: FsmsSheet; onOpenRecord: (recordId: number) => void }) {
  const { color, space } = useTheme();
  const { heights, report } = useRowHeights();
  const scheduled = sheet.slot_labels.length > 0;
  const columns = scheduled ? sheet.slot_labels.map((label, index) => ({ label, time: sheet.slot_times[index] ?? null, width: SLOT_COLUMN })) : [{ label: 'Lines', time: null, width: LINES_COLUMN }];
  const width = columns.reduce((sum, column) => sum + column.width, 0) + VERIFIED_COLUMN;
  // A month of days has 28 rows or more; a weekly form has four or five, a monthly one has one.
  const dayRows = sheet.rows.length >= 28;
  const minOf = (index: number) => Math.max(ROW_MIN, heights[index] ?? 0);
  const border = { borderBottomWidth: 1, borderBottomColor: color.sep } as const;
  const statusWord = (status: string) => (status === 'verified' ? 'Verified' : status === 'submitted' ? 'Submitted' : status === 'rejected' ? 'Sent back' : '');

  return (
    <View testID="fsms-sheet-table" style={{ flexDirection: 'row', backgroundColor: color.card, borderRadius: radius.card, overflow: 'hidden' }}>
      <View testID="fsms-sheet-days" style={{ minWidth: DAY_COLUMN, borderRightWidth: 1, borderRightColor: color.sep }}>
        <View style={[{ minHeight: minOf(0), justifyContent: 'center', padding: space.md }, border]} onLayout={(event) => report(0, event)}>
          <Text role="caption" tone="muted">
            {dayRows ? 'Day' : 'Period'}
          </Text>
        </View>
        {sheet.rows.map((row, rowIndex) => {
          const index = rowIndex + 1;
          const label = rowLabel(row.date, dayRows);
          const spoken = spokenDay(row.date, dayRows);
          const status = row.record ? statusWord(row.record.status) : '';
          const inner = (
            <View style={{ gap: 2 }}>
              <Text role="callout" tone="lagoon" tabular>
                {label}
              </Text>
              {status ? (
                <Text role="caption" tone="muted">
                  {status}
                </Text>
              ) : null}
            </View>
          );
          return row.record ? (
            <PressableScale
              key={row.date}
              testID={`fsms-sheet-day-${row.date}`}
              accessibilityRole="button"
              accessibilityLabel={`Open the record of ${spoken}${status ? `. ${status}` : ''}`}
              onPress={() => row.record && onOpenRecord(row.record.id)}
              scaleTo={0.97}
              style={[{ minHeight: minOf(index), justifyContent: 'center', padding: space.md }, border]}
            >
              <View onLayout={(event) => report(index, event)}>{inner}</View>
            </PressableScale>
          ) : (
            <View
              key={row.date}
              testID={`fsms-sheet-day-${row.date}`}
              accessible
              accessibilityLabel={spoken}
              style={[{ minHeight: minOf(index), justifyContent: 'center', padding: space.md }, border]}
              onLayout={(event) => report(index, event)}
            >
              {inner}
            </View>
          );
        })}
      </View>

      <ScrollView horizontal testID="fsms-sheet-scroll" showsHorizontalScrollIndicator style={{ flex: 1 }}>
        <View style={{ width }}>
          <View style={[{ flexDirection: 'row', minHeight: minOf(0) }, border]} onLayout={(event) => report(0, event)}>
            {columns.map((column) => (
              <View key={column.label} style={{ width: column.width, justifyContent: 'center', padding: space.md }}>
                <Text role="caption" tone="muted">
                  {column.time ? `${column.label} · ${clock(column.time)}` : column.label}
                </Text>
              </View>
            ))}
            <View style={{ width: VERIFIED_COLUMN, justifyContent: 'center', padding: space.md }}>
              <Text role="caption" tone="muted">
                Verified by
              </Text>
            </View>
          </View>
          {sheet.rows.map((row, rowIndex) => {
            const index = rowIndex + 1;
            // Each cell is one element for VoiceOver and TalkBack that starts with its day and its column, so a cell read on its own
            // (the days are a pane of their own, read before the cells) still says which day and which check it is.
            const spoken = spokenDay(row.date, dayRows);
            const verifiedBy = row.record?.verified_by ?? null;
            return (
              <View
                key={row.date}
                testID={`fsms-sheet-row-${row.date}`}
                style={[{ flexDirection: 'row', minHeight: minOf(index) }, border]}
                onLayout={(event) => report(index, event)}
              >
                {scheduled ? (
                  columns.map((column, columnIndex) => (
                    <View
                      key={column.label}
                      testID={`fsms-sheet-cell-${row.date}-${columnIndex}`}
                      accessible
                      accessibilityLabel={`${spoken}, ${column.label}: ${slotSpeech(row, columnIndex)}`}
                      style={{ width: column.width, padding: space.md }}
                    >
                      <SlotCell row={row} index={columnIndex} sheet={sheet} />
                    </View>
                  ))
                ) : (
                  <View
                    testID={`fsms-sheet-cell-${row.date}-0`}
                    accessible
                    accessibilityLabel={`${spoken}, Lines: ${linesSpeech(row)}`}
                    style={{ width: LINES_COLUMN, padding: space.md }}
                  >
                    <LinesCell row={row} index={0} sheet={sheet} />
                  </View>
                )}
                <View
                  testID={`fsms-sheet-verified-${row.date}`}
                  accessible
                  accessibilityLabel={`${spoken}, ${verifiedBy ? `Verified by ${verifiedBy}` : 'not verified'}`}
                  style={{ width: VERIFIED_COLUMN, padding: space.md, gap: space.xs }}
                >
                  {verifiedBy ? (
                    <>
                      <Text role="callout" tone="text">
                        {verifiedBy}
                      </Text>
                      {row.record?.verified_at ? (
                        <Text role="caption" tone="muted">
                          {wallText(row.record.verified_at)}
                        </Text>
                      ) : null}
                    </>
                  ) : (
                    <Text role="subhead" tone="muted">
                      –
                    </Text>
                  )}
                </View>
              </View>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

/**
 * The monthly sheet of one tile (FSMS-12): `/m/fsms/sheet?tile=&month=` as a table you scroll sideways, with the day column fixed.
 * The month stepper goes back through the months (it stops at this month).
 */
export function SheetScreen({ outlet = null, tile = null, month: routeMonth = null }: SheetScreenProps) {
  const { space } = useTheme();
  const goBack = useGoBack();
  const open = useOpen();
  const online = useIsOnline();
  const shared = useIsSharedDevice();
  const access = useCan('fsms.access');
  const bootstrap = useFsmsBootstrap();
  const outlets = bootstrap.data?.data.outlets ?? [];
  const { outletId } = useOutletChoice(outlets, outlet);
  const thisMonth = monthOf(todayYmd());
  const [month, setMonth] = useState(routeMonth ?? thisMonth);
  const query = useMonthSheet(outletId, tile, month);
  const sheet = query.data?.data ?? null;

  if (!access) {
    return (
      <StateFrame title="Month sheet" onBack={goBack} testID="fsms-sheet-forbidden-screen">
        <ForbiddenState testID="fsms-sheet-forbidden" />
      </StateFrame>
    );
  }
  if (tile === null) {
    return (
      <StateFrame title="Month sheet" onBack={goBack} testID="fsms-sheet-missing-screen">
        <EmptyState testID="fsms-sheet-missing" icon="cal" title="Open a sheet from the board" message="Each tile of the board has a month sheet button." />
      </StateFrame>
    );
  }

  let body: React.ReactNode;
  if (bootstrap.isError && isForbiddenError(bootstrap.error)) {
    // The person's food safety access was taken away: what is cached must not be shown as if it were live.
    body = <ForbiddenState testID="fsms-sheet-forbidden" />;
  } else if (bootstrap.isError && !bootstrap.data) {
    // Without the bootstrap there is no outlet, so the sheet cannot be asked for: the bootstrap is what to try again.
    body = (
      <ErrorState
        testID="fsms-sheet-bootstrap-error"
        error={bootstrap.error as ErrorLike}
        title="Couldn't load food safety"
        onRetry={() => void bootstrap.refetch()}
        retrying={bootstrap.isRefetching}
      />
    );
  } else if (sheet === null) {
    if (query.isError && isForbiddenError(query.error)) body = <ForbiddenState testID="fsms-sheet-forbidden" />;
    else if (query.isError && isNotFoundError(query.error)) {
      body = <EmptyState testID="fsms-sheet-unknown" icon="cal" title="We couldn't find that record" message="It may have been removed in Settings." />;
    } else if (query.isError) {
      body = (
        <ErrorState
          testID="fsms-sheet-error"
          error={query.error as ErrorLike}
          title="Couldn't load the sheet"
          // The website answers an unknown record with a plain sentence ("Unknown record"): it says more than a generic line does.
          onRetry={() => void query.refetch()}
          retrying={query.isRefetching}
        />
      );
    } else if (!online || query.fetchStatus === 'paused') {
      body = (
        <EmptyState testID="fsms-sheet-offline" icon="cloud-off" tone="fill" title="No connection" message={shared ? OFFLINE_SHARED_MESSAGE : OFFLINE_EMPTY_MESSAGE} />
      );
    } else {
      body = <SkeletonRow testID="fsms-sheet-skeleton" count={5} leading="square" card />;
    }
  } else if (sheet.rows.length === 0) {
    body = <EmptyState testID="fsms-sheet-empty" icon="cal" tone="fill" title="Nothing on this sheet" message="This month has no days to show." />;
  } else {
    body = <SheetTable key={`${tile}-${month}`} sheet={sheet} onOpenRecord={(id) => open(recordRoute(id))} />;
  }

  return (
    <Screen
      testID="fsms-sheet-screen"
      // The sheet is asked for only once there is an outlet: before that a refetch would send none.
      onRefresh={() => Promise.all([bootstrap.refetch(), outletId !== null ? query.refetch() : Promise.resolve()])}
      navBar={
        <NavBar
          testID="fsms-sheet-nav"
          title="Month sheet"
          largeTitle
          subtitle={sheet ? `${sheet.title} · ${sheet.outlet}` : undefined}
          leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
        />
      }
    >
      <Group>
        <View style={{ gap: space.md }}>
          {!online ? <OfflineBanner testID="fsms-sheet-offline-banner" status="offline" /> : null}
          <MonthStepper testID="fsms-sheet-month" value={month} onChange={setMonth} max={thisMonth} />
        </View>
      </Group>
      <Group>{body}</Group>
    </Screen>
  );
}
