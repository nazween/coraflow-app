import React from 'react';

import { Card, Group, Pill, Row, Section, Text, useTheme } from '@/ui';

import { useGo } from '../../shared';
import { AdminFrame, type AdminView } from '../components/AdminFrame';
import { ADMIN_ROUTES } from '../hooks';

/**
 * `/m/league/admin` (the menu of the editor screens): four rows, Matches, Teams and trophy, Tie-breaks and reseed, and the
 * Change log. A person who is not on the league's editor list sees the "no access" state and no row. The Manage row of the
 * league screen is what opens this screen.
 */
export function MenuScreen() {
  return (
    <AdminFrame testID="league-admin-menu" title="Manage league" largeTitle subtitle="Enter results and look after the league" backTo={ADMIN_ROUTES.league}>
      {(view) => <MenuBody view={view} />}
    </AdminFrame>
  );
}

function MenuBody({ view }: { view: AdminView }) {
  const { state } = view;
  const { space } = useTheme();
  const go = useGo();
  const { tournament } = state;
  const tied = state.raw_ties.length;
  const locked = tournament.teams_locked;

  return (
    <>
      <Group>
        <Card padded testID="league-admin-summary">
          <Text role="title2" tone="lagoon" testID="league-admin-name">
            {tournament.name || 'National League'}
          </Text>
          <Text role="callout" tone="muted" style={{ marginTop: space.xs }}>
            {`${tournament.stage_label || 'League stage'} · ${tournament.matches_completed} of ${tournament.matches_total} matches played`}
          </Text>
        </Card>
      </Group>

      <Group footer="Every change is kept in the change log with who made it and when. Anyone on the editor list can revert a change from there.">
        <Section title="League" variant="small">
          <Card>
            <Row
              testID="league-admin-matches-row"
              icon="cal"
              iconTone="sky"
              title="Matches"
              subtitle="Enter results, change kick-off times and venues"
              onPress={() => go(ADMIN_ROUTES.matches)}
            />
            <Row
              testID="league-admin-teams-row"
              icon="people"
              iconTone="teal"
              title="Teams and trophy"
              subtitle="Names, countries, logos and the trophy photo"
              trailing={locked ? <Pill label="Locked" icon="lock" tone="grey" testID="league-admin-locked" /> : undefined}
              onPress={() => go(ADMIN_ROUTES.teams)}
            />
            <Row
              testID="league-admin-settings-row"
              icon="gear"
              iconTone="sand"
              title="Tie-breaks and reseed"
              subtitle="Tie-breaker order, level teams, reseed the knockout"
              trailing={tied > 0 ? <Pill label={`${tied} tied`} icon="alert" tone="coral" testID="league-admin-tied" /> : undefined}
              onPress={() => go(ADMIN_ROUTES.settings)}
            />
            <Row
              testID="league-admin-log-row"
              icon="history"
              iconTone="fill"
              title="Change log"
              subtitle="Who changed what, with Revert"
              onPress={() => go(ADMIN_ROUTES.log)}
            />
          </Card>
        </Section>
      </Group>
    </>
  );
}
