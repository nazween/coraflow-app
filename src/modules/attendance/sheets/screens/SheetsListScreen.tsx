import React from 'react';
import { View } from 'react-native';

import { formatDate, formatDateTime } from '@/lib/format';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  NavBar,
  OfflineBanner,
  Row,
  Screen,
  Section,
  SkeletonRow,
  useTheme,
  type ErrorLike,
} from '@/ui';

import type { SheetSummary } from '../../schemas';
import { SheetStatusPill } from '../components/SheetHeader';
import { periodTitle, summaryLook, type StatusLook } from '../format';
import { HUB_ROUTE, NEW_ROUTE, isForbiddenError, reviewRoute, sheetRoute, useGoBack, useOpen, useSheetsQuery } from '../hooks';

export const HR_ROUTE = `${HUB_ROUTE}/hr`;

/** What the error card says when the phone is offline and nothing is saved: "Check your connection and try again." */
const OFFLINE: ErrorLike = { code: 'network' };

/** The row of a sheet with a status pill at its end: the pill is no words to a screen reader, so the row says the status itself. */
const spokenRow = (title: string, subtitle: string | undefined, look: StatusLook) => `${title}${subtitle ? `, ${subtitle}` : ''}, ${look.label}`;

const personName = (summary: SheetSummary) => summary.owner?.name || summary.name || 'A staff member';

/** The line under a person's own sheet: when it went to the HOD, or who signed it. */
function mineSubtitle(summary: SheetSummary): string | undefined {
  if (summary.status === 'submitted') {
    const when = formatDateTime(summary.submitted_at);
    return when ? `Submitted ${when}` : undefined;
  }
  if (summary.status === 'approved') {
    const when = formatDate(summary.approved_at);
    return when ? `Signed on ${when}` : undefined;
  }
  return summary.return_note ? 'Sent back: a note is waiting for you' : undefined;
}

/**
 * The attendance sheets hub (ATT-01): the person's own sheets with a status, and what their role adds: "To sign" and "Recently signed"
 * for an HOD, "Staff sheets" for sysadmin, and a row to HR's approved sheets. "New sheet" shows only when the server says the person can
 * start one. Which sections show is decided by the server's flags, not by the role name.
 */
export function SheetsListScreen() {
  const { space } = useTheme();
  const goBack = useGoBack('/(tabs)/home');
  const open = useOpen();
  const online = useIsOnline();
  const access = useCan('attendance.access');
  const query = useSheetsQuery(access);

  const nav = (
    <NavBar testID="attendance-nav" title="Attendance" largeTitle leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />
  );

  if (!access) {
    return (
      <Screen testID="attendance-forbidden-screen" navBar={nav}>
        <Group>
          <ForbiddenState testID="attendance-forbidden" />
        </Group>
      </Screen>
    );
  }

  const list = query.data;

  if (list === undefined) {
    let body: React.ReactNode;
    if (query.isError && isForbiddenError(query.error)) {
      body = <ForbiddenState testID="attendance-forbidden" />;
    } else if (query.isError) {
      body = (
        <ErrorState
          testID="attendance-error"
          title="Couldn't load your sheets"
          error={query.error as ErrorLike}
          onRetry={() => void query.refetch()}
          retrying={query.isRefetching}
        />
      );
    } else if (!online || query.fetchStatus === 'paused') {
      body = <ErrorState testID="attendance-offline" title="Couldn't load your sheets" error={OFFLINE} onRetry={() => void query.refetch()} retrying={false} />;
    } else {
      body = <SkeletonRow testID="attendance-skeleton" count={3} leading="circle" card />;
    }
    return (
      <Screen testID="attendance-screen" navBar={nav}>
        <Group>{body}</Group>
      </Screen>
    );
  }

  const mine = (
    <Section title="My sheets">
      {list.mine.length > 0 ? (
        <Card testID="attendance-mine">
          {list.mine.map((summary) => {
            const subtitle = mineSubtitle(summary);
            const look = summaryLook(summary);
            return (
              <Row
                key={summary.id}
                testID={`attendance-sheet-${summary.id}`}
                title={periodTitle(summary.period)}
                subtitle={subtitle}
                trailing={<SheetStatusPill look={look} testID={`attendance-sheet-${summary.id}-status`} />}
                onPress={() => open(sheetRoute(summary.id))}
                accessibilityLabel={spokenRow(periodTitle(summary.period), subtitle, look)}
              />
            );
          })}
        </Card>
      ) : (
        <EmptyState
          testID="attendance-mine-empty"
          icon="calcheck"
          tone="fill"
          title="No sheets yet"
          message={list.can_start ? 'Start one for this period. Your usual times fill every day, and you change only what was different.' : 'Your sheets will show here.'}
        />
      )}
    </Section>
  );

  return (
    <Screen testID="attendance-screen" navBar={nav} onRefresh={() => query.refetch()}>
      <Group>
        {!online ? <OfflineBanner testID="attendance-offline-banner" status="offline" /> : null}

        {list.can_start ? (
          <View style={{ marginBottom: space.xl }}>
            <Button testID="attendance-new" label="New sheet" icon="plus" block onPress={() => open(NEW_ROUTE)} />
          </View>
        ) : null}

        {list.is_hr ? (
          <View style={{ marginBottom: space.xl }}>
            <Card>
              <Row
                testID="attendance-hr-row"
                icon="people"
                iconTone="sky"
                title="HR: approved sheets"
                subtitle="Every sheet an HOD has signed, with Excel and PDF exports"
                onPress={() => open(HR_ROUTE)}
              />
            </Card>
          </View>
        ) : null}

        {list.is_hod ? (
          <Section title="To sign" aside={list.to_sign.length > 0 ? `${list.to_sign.length} waiting` : undefined}>
            {list.to_sign.length > 0 ? (
              <Card testID="attendance-to-sign">
                {list.to_sign.map((summary) => (
                  <Row
                    key={summary.id}
                    testID={`attendance-to-sign-${summary.id}`}
                    title={personName(summary)}
                    subtitle={[periodTitle(summary.period), formatDateTime(summary.submitted_at) ? `submitted ${formatDateTime(summary.submitted_at)}` : ''].filter(Boolean).join(' · ')}
                    onPress={() => open(reviewRoute(summary.id))}
                  />
                ))}
              </Card>
            ) : (
              <EmptyState testID="attendance-to-sign-empty" icon="check" title="Nothing waiting" message="Sheets your team sends you appear here." />
            )}
          </Section>
        ) : null}

        {list.can_use ? mine : null}

        {list.staff_sheets.length > 0 ? (
          <Section title="Staff sheets" aside="Latest activity first">
            <Card testID="attendance-staff">
              {list.staff_sheets.map((summary) => {
                const subtitle = [summary.department ?? 'No department', periodTitle(summary.period)].join(' · ');
                const look = summaryLook(summary);
                return (
                  <Row
                    key={summary.id}
                    testID={`attendance-staff-${summary.id}`}
                    title={personName(summary)}
                    subtitle={subtitle}
                    trailing={<SheetStatusPill look={look} testID={`attendance-staff-${summary.id}-status`} />}
                    onPress={() => open(sheetRoute(summary.id))}
                    accessibilityLabel={spokenRow(personName(summary), subtitle, look)}
                  />
                );
              })}
            </Card>
          </Section>
        ) : null}

        {list.is_hod && list.signed.length > 0 ? (
          <Section title="Recently signed">
            <Card testID="attendance-signed">
              {list.signed.map((summary) => {
                const subtitle = [periodTitle(summary.period), formatDate(summary.approved_at) ? `signed ${formatDate(summary.approved_at)}` : ''].filter(Boolean).join(' · ');
                const look = summaryLook(summary);
                return (
                  <Row
                    key={summary.id}
                    testID={`attendance-signed-${summary.id}`}
                    title={personName(summary)}
                    subtitle={subtitle}
                    trailing={<SheetStatusPill look={look} testID={`attendance-signed-${summary.id}-status`} />}
                    onPress={() => open(reviewRoute(summary.id))}
                    accessibilityLabel={spokenRow(personName(summary), subtitle, look)}
                  />
                );
              })}
            </Card>
          </Section>
        ) : null}

        {!list.can_use && !list.is_hod && !list.is_hr && list.staff_sheets.length === 0 ? (
          <EmptyState testID="attendance-nothing" icon="calcheck" tone="fill" title="Nothing here yet" message="Your sheets and the ones that wait on you will show here." />
        ) : null}
      </Group>
    </Screen>
  );
}
