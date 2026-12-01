/**
 * HR's sheets for one period (ATT-13, ATT-14). The server picks the period until the person chooses. Status is a
 * filter only for sysadmin. Excel and PDF use the filter the list is showing; a PDF that would be too large stays disabled.
 */
import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { keepPreviousData } from '@tanstack/react-query';

import { ExportButton } from '@/features/opskit';
import { useMe } from '@/lib/auth';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { useApiQuery } from '@/lib/query';
import {
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  Icon,
  NavBar,
  OfflineBanner,
  Row,
  Screen,
  Section,
  Segmented,
  Sheet,
  SkeletonRow,
  Text,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { hrKey } from '../../keys';
import { SheetStatusPill } from '../../sheets/components/SheetHeader';
import { summaryLook } from '../../sheets/format';
import { isForbiddenError, reviewRoute, useGoBack, useOpen } from '../../sheets/hooks';
import type { Period, SheetSummary } from '../../schemas';
import {
  EXPORT_PDF_MIME,
  EXPORT_XLSX_MIME,
  HR_EXPORT_PATH,
  fetchHrList,
  hrQueryParams,
  pdfCapSentence,
  type HrQuery,
  type HrStatus,
} from '../api';

const OFFLINE: ErrorLike = { code: 'network' };
/** The rows of the last filter, while the answer for the new one is on its way. */
const PENDING_OPACITY = 0.4;

type Picker = 'period' | 'department';
/** The first read sends no query, so the server chooses the period. One object, so the query key does not change. */
const NO_FILTER: HrQuery = {};

const STATUS_OPTIONS: { value: HrStatus; label: string; accessibilityLabel?: string }[] = [
  { value: 'approved', label: 'Approved' },
  { value: 'submitted', label: 'Submitted' },
  { value: 'draft', label: 'Draft' },
  { value: 'all', label: 'All', accessibilityLabel: 'Every status' },
];

function isSysadmin(createFor: boolean, staffId: string | null | undefined): boolean {
  return createFor || (staffId ?? '').trim().toLowerCase() === 'sysadmin';
}

function countLine(count: number, status: HrStatus): string {
  if (count === 1) return status === 'approved' ? '1 approved sheet' : '1 sheet';
  return status === 'approved' ? `${count} approved sheets` : `${count} sheets`;
}

function emptyLine(status: HrStatus): string {
  return status === 'approved' ? 'No approved sheets for this filter' : 'No sheets for this filter';
}

function personName(row: SheetSummary): string {
  return row.name || row.owner?.name || 'Unnamed';
}

function personLine(row: SheetSummary): string {
  return [row.position, row.department].filter((part) => part !== null && part !== '').join(' · ');
}

export function HrListScreen() {
  const { space, color } = useTheme();
  const goBack = useGoBack('/(tabs)/home');
  const open = useOpen();
  const online = useIsOnline();
  const allowed = useCan('attendance.hr');
  const createFor = useCan('attendance.create_for');
  const me = useMe();
  const sysadmin = isSysadmin(createFor, me?.user.staff_id);
  const [ask, setAsk] = useState<HrQuery | null>(null);
  const [picker, setPicker] = useState<Picker | null>(null);
  const periodRef = useRef<View>(null);
  const departmentRef = useRef<View>(null);
  const request = ask ?? NO_FILTER;
  const query = useApiQuery(hrKey(request), ({ signal }) => fetchHrList(request, signal), {
    select: (page) => page.data,
    enabled: allowed,
    persist: false,
    placeholderData: keepPreviousData,
  });

  const title = sysadmin ? 'All sheets' : 'Approved sheets';
  const nav = <NavBar testID="attendance-hr-nav" title={title} largeTitle leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />;

  if (!allowed) {
    return (
      <Screen testID="attendance-hr-screen" navBar={nav}>
        <Group>
          <ForbiddenState testID="attendance-hr-forbidden" />
        </Group>
      </Screen>
    );
  }

  const list = query.data;
  if (list === undefined) {
    let body: React.ReactNode;
    if (query.isError && isForbiddenError(query.error)) body = <ForbiddenState testID="attendance-hr-forbidden" />;
    else if (query.isError) {
      body = (
        <ErrorState
          testID="attendance-hr-error"
          title="Couldn't load the sheets"
          error={query.error as ErrorLike}
          onRetry={() => void query.refetch()}
          retrying={query.isRefetching}
        />
      );
    } else if (!online || query.fetchStatus === 'paused') {
      body = (
        <ErrorState testID="attendance-hr-offline" title="Couldn't load the sheets" error={OFFLINE} onRetry={() => void query.refetch()} retrying={false} />
      );
    } else body = <SkeletonRow testID="attendance-hr-skeleton" count={4} leading="circle" card />;
    return (
      <Screen testID="attendance-hr-screen" navBar={nav}>
        <Group>{body}</Group>
      </Screen>
    );
  }

  const selectedPeriod = ask?.period ?? list.filter.period;
  const selectedDepartment = ask ? (ask.department ?? null) : list.filter.department;
  const selectedStatus: HrStatus = ask ? (ask.status ?? 'approved') : list.filter.status;

  const choose = (patch: { period?: string; department?: string | null; status?: HrStatus }) => {
    const period = patch.period ?? selectedPeriod;
    const department = patch.department !== undefined ? patch.department : selectedDepartment;
    const status = patch.status ?? selectedStatus;
    const next = hrQueryParams({ period, department, status }, sysadmin);
    setPicker(null);
    if (ask && next.period === ask.period && next.department === ask.department && next.status === ask.status) return;
    setAsk(next);
  };

  const periods = withPeriod(list.periods, selectedPeriod);
  const departments = withDepartment(list.departments, selectedDepartment);
  const exportQuery = { ...hrQueryParams(list.filter, sysadmin) };
  const filePeriod = list.filter.period || selectedPeriod || 'sheets';
  const periodLabel = periods.find((period) => period.key === selectedPeriod)?.label ?? (selectedPeriod || 'Choose');
  const departmentLabel = selectedDepartment ?? 'All departments';
  // keepPreviousData keeps the last filter's answer on screen while the new one loads. Until it arrives the rows are
  // dimmed and the exports are off, so an export never sends the last filter under the newly checked one.
  const pending = query.isPlaceholderData;
  const pendingLine =
    !online || query.fetchStatus === 'paused' ? 'These sheets load when you are back online.' : 'Loading the sheets for this filter.';

  return (
    <Screen testID="attendance-hr-screen" navBar={nav} onRefresh={() => query.refetch()}>
      <Group>
        {!online ? <OfflineBanner testID="attendance-hr-offline-banner" status="offline" /> : null}

        <Card testID="attendance-hr-filters">
          <Row
            ref={periodRef}
            testID="attendance-hr-period-picker"
            title="Period"
            value={periodLabel}
            accessibilityLabel={`Period, ${periodLabel}`}
            accessibilityHint="Opens the list of periods."
            onPress={() => setPicker('period')}
          />
          <Row
            ref={departmentRef}
            testID="attendance-hr-department-picker"
            title="Department"
            value={departmentLabel}
            accessibilityLabel={`Department, ${departmentLabel}`}
            accessibilityHint="Opens the list of departments."
            onPress={() => setPicker('department')}
          />
        </Card>

        {sysadmin ? (
          <Section title="Status">
            <Segmented
              testID="attendance-hr-status"
              accessibilityLabel="Status"
              options={STATUS_OPTIONS}
              value={selectedStatus}
              onChange={(value) => choose({ status: value as HrStatus })}
            />
          </Section>
        ) : null}

        <Text
          role="caption"
          tone="muted"
          testID="attendance-hr-count"
          accessibilityLiveRegion="polite"
          accessibilityState={{ busy: pending }}
        >
          {pending ? pendingLine : countLine(list.rows.length, selectedStatus)}
        </Text>

        {list.rows.length > 0 ? (
          <View
            testID="attendance-hr-rows-wrap"
            style={pending ? { opacity: PENDING_OPACITY } : undefined}
            pointerEvents={pending ? 'none' : 'auto'}
            accessibilityElementsHidden={pending}
            importantForAccessibility={pending ? 'no-hide-descendants' : 'auto'}
          >
            <Card testID="attendance-hr-rows">
              {list.rows.map((row) => {
                const name = personName(row);
                const subtitle = personLine(row);
                const look = summaryLook(row);
                return (
                  <Row
                    key={row.id}
                    testID={`attendance-hr-row-${row.id}`}
                    title={name}
                    subtitle={subtitle || undefined}
                    trailing={<SheetStatusPill look={look} testID={`attendance-hr-row-${row.id}-status`} />}
                    onPress={() => open(reviewRoute(row.id))}
                    accessibilityLabel={`${name}${subtitle ? `, ${subtitle}` : ''}, ${look.label}`}
                  />
                );
              })}
            </Card>
          </View>
        ) : pending ? (
          <SkeletonRow testID="attendance-hr-skeleton" count={3} leading="circle" card />
        ) : (
          <EmptyState testID="attendance-hr-empty" icon="calcheck" tone="fill" title={emptyLine(selectedStatus)} message="Try another period or department." />
        )}

        {list.rows.length > 0 ? (
          <View style={{ gap: space.md }}>
            <ExportButton
              testID="attendance-hr-excel"
              label="Export to Excel"
              path={HR_EXPORT_PATH}
              query={{ format: 'xlsx', ...exportQuery }}
              fileName={`Attendance sheets ${filePeriod}.xlsx`}
              mime={EXPORT_XLSX_MIME}
              tone="secondary"
              size="md"
              block
              disabled={pending}
            />
            <ExportButton
              testID="attendance-hr-pdf"
              label="Export as PDF"
              path={HR_EXPORT_PATH}
              query={{ format: 'pdf', ...exportQuery }}
              fileName={`Attendance sheets ${filePeriod}.pdf`}
              mime={EXPORT_PDF_MIME}
              tone="secondary"
              size="md"
              block
              disabled={pending || list.bulk_pdf_too_big}
            />
            {list.bulk_pdf_too_big && !pending ? (
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.sm }} testID="attendance-hr-pdf-cap">
                <Icon name="alert" size={20} color={color.text} />
                <Text role="subhead" style={{ flex: 1 }}>
                  {pdfCapSentence(list.bulk_pdf_max, list.filter.department !== null)}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </Group>

      <Sheet
        visible={picker !== null}
        onClose={() => setPicker(null)}
        title={picker === 'department' ? 'Department' : 'Period'}
        detents={['fit', 'large']}
        opener={picker === 'department' ? departmentRef : periodRef}
      >
        {picker === 'period' ? (
          <View accessibilityRole="radiogroup" accessibilityLabel="Period">
            <Card testID="attendance-hr-periods">
              {periods.map((period) => (
                <Row
                  key={period.key}
                  testID={`attendance-hr-period-${period.key}`}
                  title={period.label}
                  chevron={false}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: period.key === selectedPeriod }}
                  trailing={period.key === selectedPeriod ? <Mark color={color.tealInk} /> : undefined}
                  onPress={() => choose({ period: period.key })}
                />
              ))}
            </Card>
          </View>
        ) : null}
        {picker === 'department' ? (
          <View accessibilityRole="radiogroup" accessibilityLabel="Department">
            <Card testID="attendance-hr-departments">
              <Row
                testID="attendance-hr-department-all"
                title="All departments"
                chevron={false}
                accessibilityRole="radio"
                accessibilityLabel="All departments"
                accessibilityState={{ checked: selectedDepartment === null }}
                trailing={selectedDepartment === null ? <Mark color={color.tealInk} /> : undefined}
                onPress={() => choose({ department: null })}
              />
              {departments.map((name) => (
                <Row
                  key={name}
                  testID={`attendance-hr-department-${name}`}
                  title={name}
                  chevron={false}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: name === selectedDepartment }}
                  trailing={name === selectedDepartment ? <Mark color={color.tealInk} /> : undefined}
                  onPress={() => choose({ department: name })}
                />
              ))}
            </Card>
          </View>
        ) : null}
      </Sheet>
    </Screen>
  );
}

function Mark({ color }: { color: string }) {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Icon name="check" size={18} color={color} />
    </View>
  );
}

function withPeriod(periods: Period[], selected: string): Period[] {
  if (!selected || periods.some((period) => period.key === selected)) return periods;
  return [...periods, { key: selected, label: selected, start: selected, end: '' }];
}

function withDepartment(departments: string[], selected: string | null): string[] {
  if (!selected || departments.includes(selected)) return departments;
  return [...departments, selected];
}
