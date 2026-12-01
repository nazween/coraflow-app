import React from 'react';

import { useCan } from '@/lib/modules';
import { Card, ForbiddenState, Group, NavBar, Row, Screen } from '@/ui';

import { useBlockScreenCapture, useGo, useGoBack } from '../hooks';

/** Where Back goes when nothing is under this screen (a link or a push opened it): the Home tab. */
const HOME = '/(tabs)/home';

/**
 * `/m/activity_log`: the two logs, one row each. A person without `activity_log.access` sees the "no access" card (the
 * server refuses the logs anyway). The trail has no row here: it is opened from a trip, event or sheet by route.
 */
export function LogsHomeScreen() {
  useBlockScreenCapture();
  const allowed = useCan('activity_log.access');
  const go = useGo();
  const goBack = useGoBack(HOME);

  return (
    <Screen
      testID="activity-log-screen"
      navBar={<NavBar testID="activity-log-nav" title="Activity log" largeTitle leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}
    >
      {allowed ? (
        <Group footer="These logs show names, email addresses and phone numbers, so screenshots are turned off.">
          <Card testID="activity-log-list">
            <Row
              testID="activity-log-users"
              icon="history"
              title="User activity log"
              subtitle="Who was updated or deleted"
              onPress={() => go('/m/activity_log/users')}
            />
            <Row
              testID="activity-log-signins"
              icon="key"
              title="Sign-in log"
              subtitle="Sign-ins and sign-outs"
              onPress={() => go('/m/activity_log/signins')}
            />
          </Card>
        </Group>
      ) : (
        <Group>
          <ForbiddenState testID="activity-log-forbidden" />
        </Group>
      )}
    </Screen>
  );
}
