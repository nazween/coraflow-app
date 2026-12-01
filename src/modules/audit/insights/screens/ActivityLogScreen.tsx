/**
 * Activity log (`/m/audit/activity_log`, needs `audit.activity_log`). One page of who did what, with the website's
 * filters. The dispatcher ignores the dates and the website shows that page, so rows are not hidden here. A later
 * page that comes back empty returns to the last page that had rows, and Next stays off. Dates stay on this screen:
 * a date field opens a sheet, and a sheet cannot hold another sheet.
 *
 * Nothing here is written to disk (`persist: false`): the people list is the core's shared entry, and a log row can
 * hold a network address and the details of a change.
 */
import React, { useRef, useState } from 'react';
import { View } from 'react-native';

import { DateField } from '@/features/opskit';
import { useApiQuery } from '@/lib/query';
import { Button, Card, EmptyState, ForbiddenState, Group, Row, Section, Sheet, Text } from '@/ui';

import { useGoBack } from '../../core/hooks';
import { useAuditUsers } from '../../core/pickers';
import { AUDIT_HOME } from '../../core/routes';
import { auditKeys } from '../../keys';
import type { AuditUser } from '../../schemas';
import { fetchActivity } from '../api';
import { ChoiceRow, InsightFrame, LoadBlock } from '../components/Parts';
import { activityAction, activityResource, activityUser, activityWhen } from '../format';
import { useInsightAccess } from '../hooks';
import { ACTIVITY_ACTIONS, type ActivityPage } from '../schemas';

type Picker = 'user' | 'action' | null;

function ActivityBody() {
  const goBack = useGoBack(AUDIT_HOME);
  const [userId, setUserId] = useState<number | null>(null);
  const [actionType, setActionType] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  /** Last page that had rows, once a later page came back empty. Next stays off there. */
  const [endAt, setEndAt] = useState<number | null>(null);
  /** Page number already stepped back from, so an empty answer adjusts state once. */
  const [seenEmpty, setSeenEmpty] = useState<string | null>(null);
  const [picker, setPicker] = useState<Picker>(null);
  const userButton = useRef<View>(null);
  const actionButton = useRef<View>(null);
  const filters = { userId, actionType, dateFrom, dateTo, page };

  const activity = useApiQuery(auditKeys.activity(filters), ({ signal }) => fetchActivity(filters, signal), { persist: false });
  const users = useAuditUsers();
  const loaded = activity.data?.data;
  const emptyKey = loaded && !activity.isFetching && loaded.logs.length === 0 && page > 1 ? String(page) : null;
  if (emptyKey !== null && emptyKey !== seenEmpty) {
    setSeenEmpty(emptyKey);
    setEndAt(page - 1);
    setPage(page - 1);
  }
  const people = users.data ?? [];
  const person = people.find((user) => user.id === userId);
  const actionLabel = ACTIVITY_ACTIONS.find((action) => action.value === actionType)?.label ?? 'Any action';

  const resetPaging = () => {
    setPage(1);
    setEndAt(null);
    setSeenEmpty(null);
  };

  const clear = () => {
    setUserId(null);
    setActionType('');
    setDateFrom('');
    setDateTo('');
    resetPaging();
  };

  return (
    <InsightFrame title="Activity log" testID="audit-activity" onBack={goBack} onRefresh={() => activity.refetch()} refreshing={activity.isRefetching}>
      <Group testID="audit-activity-filters">
        <Section title="Dates" variant="small" />
        <DateField testID="audit-activity-from" label="From" value={dateFrom} onChange={(value) => { setDateFrom(value); resetPaging(); }} clearable />
        <DateField testID="audit-activity-to" label="To" value={dateTo} onChange={(value) => { setDateTo(value); resetPaging(); }} clearable />
        {dateFrom !== '' || dateTo !== '' ? (
          <Text testID="audit-activity-dates-note" tone="muted" style={{ marginBottom: 8 }}>
            The portal does not narrow the log by date yet, so every date is listed.
          </Text>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button ref={userButton} testID="audit-activity-user" size="sm" variant="secondary" label={person?.name ?? 'Anyone'} accessibilityLabel={person ? `Person, ${person.name}` : 'Person, anyone'} onPress={() => setPicker('user')} style={{ flex: 1 }} />
          <Button ref={actionButton} testID="audit-activity-action" size="sm" variant="secondary" label={actionLabel} accessibilityLabel={`Action, ${actionLabel}`} onPress={() => setPicker('action')} style={{ flex: 1 }} />
        </View>
        <Button testID="audit-activity-clear" size="sm" variant="tinted" label="Clear filters" onPress={clear} style={{ marginTop: 8 }} />
      </Group>
      <LoadBlock<ActivityPage> query={activity} title="Couldn't load the activity log" testID="audit-activity-list">
        {(result, zone) => (
          <Group testID="audit-activity-rows">
            <Section title={`Page ${result.page}`} variant="small" />
            {result.logs.length === 0 ? (
              <EmptyState testID="audit-activity-empty" icon="history" title="No activity found" message="Activity shows up here as people use CoraAudit." />
            ) : (
              <Card>
                {result.logs.map((row) => (
                  <Row
                    key={row.id}
                    icon="history"
                    title={activityAction(row.action)}
                    subtitle={`${activityUser(row)} · ${activityResource(row)}`}
                    value={activityWhen(row, zone)}
                    accessibilityLabel={`${activityUser(row)}, ${activityAction(row.action)}, ${activityResource(row)}, ${activityWhen(row, zone)}`}
                  />
                ))}
              </Card>
            )}
            {result.page > 1 || pageHasMore(result, endAt) ? (
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                {result.page > 1 ? <Button testID="audit-activity-prev" size="sm" variant="secondary" label="Previous page" onPress={() => setPage((current) => Math.max(1, current - 1))} style={{ flex: 1 }} /> : null}
                {pageHasMore(result, endAt) ? <Button testID="audit-activity-next" size="sm" variant="secondary" label="Next page" onPress={() => { setSeenEmpty(null); setPage((current) => current + 1); }} style={{ flex: 1 }} /> : null}
              </View>
            ) : null}
          </Group>
        )}
      </LoadBlock>
      <Sheet visible={picker === 'user'} onClose={() => setPicker(null)} title="Person" opener={userButton}>
        <Card>
          <ChoiceRow testID="audit-activity-user-any" label="Anyone" selected={userId === null} onPress={() => { setUserId(null); resetPaging(); setPicker(null); }} />
          {people.map((user) => (
            <ChoiceRow key={user.id} testID={`audit-activity-user-${user.id}`} label={userLabel(user)} selected={userId === user.id} onPress={() => { setUserId(user.id); resetPaging(); setPicker(null); }} />
          ))}
        </Card>
        {users.isError && people.length === 0 ? <Text tone="muted">The people list could not be loaded. Pull to refresh and try again.</Text> : null}
      </Sheet>
      <Sheet visible={picker === 'action'} onClose={() => setPicker(null)} title="Action" opener={actionButton}>
        <Card>
          <ChoiceRow testID="audit-activity-action-any" label="Any action" selected={actionType === ''} onPress={() => { setActionType(''); resetPaging(); setPicker(null); }} />
          {ACTIVITY_ACTIONS.map((action) => (
            <ChoiceRow key={action.value} testID={`audit-activity-action-${action.value}`} label={action.label} selected={actionType === action.value} onPress={() => { setActionType(action.value); resetPaging(); setPicker(null); }} />
          ))}
        </Card>
      </Sheet>
    </InsightFrame>
  );
}

/** A full page of 50 may have a successor. Once a later page was empty, that successor is not offered again. */
function pageHasMore(result: ActivityPage, endAt: number | null): boolean {
  if (endAt !== null && result.page >= endAt) return false;
  return result.hasMore;
}

function userLabel(user: AuditUser): string {
  const department = user.department?.trim() ?? '';
  return department === '' ? user.name : `${user.name}, ${department}`;
}

export function ActivityLogScreen() {
  const access = useInsightAccess();
  const goBack = useGoBack(AUDIT_HOME);
  if (!access.access || !access.activityLog) {
    return (
      <InsightFrame title="Activity log" onBack={goBack} testID="audit-activity">
        <Group>
          <ForbiddenState testID="audit-activity-forbidden" />
        </Group>
      </InsightFrame>
    );
  }
  return <ActivityBody />;
}
