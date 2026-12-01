/**
 * Schedules (`/m/audit/schedules`). The list shows template, place, frequency, assignee and next due.
 * Upcoming inspections stay on the audit home: this screen only links there.
 * Creating and editing need `audit.schedules`. Anyone with `audit.access` can look.
 */
import React, { useState } from 'react';
import { View } from 'react-native';

import { useApiQuery } from '@/lib/query';
import { Card, ChipGroup, ForbiddenState, GlassButton, Group, NavBar, Row, Screen, type SheetProps } from '@/ui';

import type { AuditMeta } from '../../api';
import { StateFrame } from '../../core/components/StateFrame';
import { useGoBack, useOpen } from '../../core/hooks';
import { AUDIT_HOME } from '../../core/routes';
import { auditKeys } from '../../keys';
import { fetchSchedules } from '../api';
import { ScheduleFormSheet } from '../components/ScheduleFormSheet';
import { Loaded, OfflineNote, RecordRow } from '../components/parts';
import { activePill, frequencyPill, scheduleDetail, scheduleTitle } from '../format';
import { useManageAccess } from '../hooks';
import type { Schedule } from '../schemas';

type StatusFilter = 'all' | 'active' | 'paused';

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'paused', label: 'Paused' },
];

export function SchedulesScreen() {
  const access = useManageAccess();
  const goBack = useGoBack(AUDIT_HOME);
  const open = useOpen();
  const newRef = React.useRef<View>(null);
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [sheet, setSheet] = useState<{ visible: boolean; schedule: Schedule | null; opener?: SheetProps['opener'] }>({ visible: false, schedule: null });

  const query = useApiQuery<Schedule[], AuditMeta, Schedule[]>(auditKeys.schedules(), ({ signal }) => fetchSchedules(signal), { select: (page) => page.data, enabled: access.access });

  if (!access.access) {
    return (
      <StateFrame title="Schedules" onBack={goBack} testID="audit-schedules-forbidden-screen">
        <ForbiddenState testID="audit-schedules-forbidden" />
      </StateFrame>
    );
  }

  const all = query.data;
  const rows = all?.filter((row) => (filter === 'all' ? true : filter === 'active' ? row.is_active : !row.is_active));
  const emptyTitle = all && all.length > 0 ? 'No schedules match' : 'No schedules yet';
  const emptyMessage = all && all.length > 0 ? 'Try Active or Paused.' : access.schedules ? 'Tap Add schedule at the top to add one.' : 'Schedules that are set up appear here.';

  return (
    <>
      <Screen
        testID="audit-schedules"
        onRefresh={() => query.refetch()}
        refreshing={Boolean(query.data) && query.isRefetching}
        navBar={
          <NavBar
            testID="audit-schedules-nav"
            title="Schedules"
            largeTitle
            leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
            trailing={access.schedules ? <GlassButton ref={newRef} icon="plus" accessibilityLabel="Add schedule" testID="audit-schedules-new" onPress={() => setSheet({ visible: true, schedule: null, opener: newRef })} /> : undefined}
          />
        }
      >
        <Group testID="audit-schedules-body">
          <OfflineNote />
          <Card>
            <Row
              testID="audit-schedules-upcoming"
              icon="calcheck"
              title="Upcoming inspections"
              subtitle="Open the audit home to see what is due"
              accessibilityLabel="Upcoming inspections. Open the audit home to see what is due."
              onPress={() => open(AUDIT_HOME)}
            />
          </Card>
          <ChipGroup testID="audit-schedules-filter" accessibilityLabel="Which schedules" options={FILTERS} value={filter} onChange={(value) => setFilter(value as StatusFilter)} />
          <Loaded rows={rows} isError={query.isError} error={query.error} onRetry={() => void query.refetch()} retrying={query.isRefetching} emptyTitle={emptyTitle} emptyMessage={emptyMessage} errorTitle="Couldn't load the schedules" testID="audit-schedules-list">
            {rows?.map((row) => {
              const title = scheduleTitle(row.title, row.template_name);
              const detail = scheduleDetail({
                frequency: row.frequency,
                dayOfWeek: row.day_of_week,
                dayOfMonth: row.day_of_month,
                timeOfDay: row.time_of_day,
                templateName: row.template_name,
                locationName: row.location_name,
                assignedName: row.assigned_name,
                nextDue: row.next_due,
              });
              return (
                <RecordRow
                  key={row.id}
                  testID={`audit-schedule-${row.id}`}
                  icon="clock"
                  title={title}
                  subtitle={detail}
                  pills={[frequencyPill(row.frequency), activePill(row.is_active)]}
                  hint="Opens the schedule"
                  onPress={(opener) => setSheet({ visible: true, schedule: row, opener })}
                />
              );
            })}
          </Loaded>
        </Group>
      </Screen>
      <ScheduleFormSheet visible={sheet.visible} schedule={sheet.schedule} canWrite={access.schedules} opener={sheet.opener} onClose={() => setSheet({ visible: false, schedule: null })} />
    </>
  );
}
