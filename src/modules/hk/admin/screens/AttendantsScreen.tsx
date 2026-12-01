import React from 'react';
import { View } from 'react-native';

import { Banner, Card, EmptyState, Group, NavBar, Row, Section, SkeletonRow, Text, useTheme } from '@/ui';

import { AdminBoard, BACK } from '../components/AdminScreen';
import { LogReminderCard, RolloverReminderCard } from '../components/ReminderCards';
import { useAdminAllowed, useAttendants } from '../hooks';
import type { Attendant, Attendants } from '../schemas';

/** "Attendant · Block A · Rooms 101, 103 · TEST0021": the second line of one row of the team. */
function lineOf(attendant: Attendant): string {
  const rooms = attendant.rooms.length > 0 ? `Rooms ${attendant.rooms.join(', ')}` : 'No rooms assigned';
  return [attendant.role_label, attendant.area, attendant.supervisor ? `Supervisor ${attendant.supervisor}` : null, rooms, attendant.staff_id]
    .filter((part): part is string => typeof part === 'string' && part !== '')
    .join(' · ');
}

/**
 * `/m/hk/admin/attendants` (HK-13): everyone with Housekeeping access with the rooms allocated to them, and under them the two reminder
 * cards (HK-21 and HK-23, `ReminderCards.tsx`). Opening the page sends nothing and does not ask the WhatsApp gateway: the gateway state
 * is asked for by the card, from its own route.
 *
 * States: a skeleton with the footprint of the rows; the warning when the TV box could not be read (portal access is shown anyway); the
 * error with "Try again"; offline (the team stays); and forbidden without `hk.admin` or on a 403.
 */
export function AttendantsScreen() {
  const { space } = useTheme();
  const allowed = useAdminAllowed();
  const query = useAttendants(allowed);
  const readAgain = () => {
    void query.refetch();
  };
  const navBar = <NavBar testID="hk-admin-attendants-nav" title="Attendants" largeTitle subtitle="Everyone with Housekeeping access" leading={BACK} />;

  return (
    <AdminBoard
      testID="hk-admin-attendants"
      navBar={navBar}
      allowed={allowed}
      query={query}
      errorTitle="Couldn't load the team"
      skeleton={
        <>
          <SkeletonRow count={5} card lines={2} accessibilityLabel="Loading the team" />
          <View style={{ height: space.xxl }} />
          <SkeletonRow count={3} card lines={2} accessibilityLabel="Loading the reminders" />
        </>
      }
    >
      {(team: Attendants) => (
        <View>
          {team.allocation_error ? (
            <Group>
              <Banner testID="hk-admin-allocation-error" tone="warn" icon="alert" title="Room allocations could not be loaded" message="Portal access is shown, but assignment details may be incomplete." />
            </Group>
          ) : null}

          <Group>
            <Section title="Team and allocation" aside={`${team.attendants.length} ${team.attendants.length === 1 ? 'person' : 'people'}`}>
              {team.attendants.length === 0 ? (
                <EmptyState testID="hk-admin-attendants-empty" icon="people" tone="fill" title="Nobody has Housekeeping access yet" message="People appear here as soon as they are given Housekeeping access." />
              ) : (
                <Card>
                  {team.attendants.map((attendant, index) => (
                    <Row key={`${attendant.staff_id}-${index}`} testID={`hk-admin-attendant-${attendant.staff_id || index}`} icon="people" title={attendant.name} subtitle={lineOf(attendant)} />
                  ))}
                </Card>
              )}
            </Section>
            <Text role="caption" tone="muted">
              Room assignments are maintained in Housekeeping TV Admin.
            </Text>
          </Group>

          {team.reminder_card ? <RolloverReminderCard card={team.reminder_card} onSaved={readAgain} /> : null}
          {team.log_reminder_card ? <LogReminderCard card={team.log_reminder_card} onSaved={readAgain} /> : null}
        </View>
      )}
    </AdminBoard>
  );
}
