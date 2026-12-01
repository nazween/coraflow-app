import React, { useRef, useState } from 'react';
import { View } from 'react-native';

import { Banner, Card, Group, Row, Section, Text, useTheme, type SheetProps } from '@/ui';

import { TeamBadge, TrophyImage, codeLabel, type FlagHeaders, type LeagueTeam } from '../../shared';
import { removeTrophy, uploadTrophy } from '../api';
import { AdminFrame, type AdminView } from '../components/AdminFrame';
import { PictureActions } from '../components/PictureActions';
import { TeamSheet } from '../components/TeamSheet';
import { usePictureFlow } from '../components/usePictureFlow';
import { ADMIN_ROUTES } from '../hooks';
import { TROPHY_LIMIT, limitHint } from '../upload';

interface Opened {
  teamId: number;
  opener: SheetProps['opener'];
  n: number;
}

/**
 * `/m/league/admin/teams` (NL-06 to NL-08): the six teams with their flags or logos, and the trophy photo. Pressing a team
 * opens the team editor (name, country, logo). The trophy can be uploaded (8 MB at most) or removed here; it stays open after
 * the team picks are locked, while the names, countries and logos do not.
 */
export function TeamsScreen() {
  return (
    <AdminFrame testID="league-admin-teams" title="Teams and trophy" backTo={ADMIN_ROUTES.menu}>
      {(view) => <TeamsBody view={view} />}
    </AdminFrame>
  );
}

function TeamsBody({ view }: { view: AdminView }) {
  const { state, headers, online } = view;
  const [opened, setOpened] = useState<Opened | null>(null);
  const openings = useRef(0);
  const locked = state.tournament.teams_locked;
  const team = opened ? state.teams.find((item) => item.id === opened.teamId) : undefined;

  const open = (item: LeagueTeam, opener: SheetProps['opener']) => {
    openings.current += 1;
    setOpened({ teamId: item.id, opener, n: openings.current });
  };

  return (
    <>
      {locked ? (
        <Group>
          <Banner
            testID="league-teams-locked"
            tone="warn"
            icon="lock"
            title="Team picks are locked"
            message={state.tournament.teams_locked_label ?? 'Names, countries and logos can no longer change. The trophy photo still can.'}
          />
        </Group>
      ) : null}

      <Group
        footer={
          locked
            ? undefined
            : 'Fixtures were drawn by letter and the letter never changes. Each country plays as one team and gives it its name and flag.'
        }
      >
        <Section title="Teams" variant="small">
          <Card testID="league-admin-team-list">
            {state.teams.map((item) => (
              <TeamRow key={item.id} team={item} headers={headers} disabled={!online || locked} onPress={open} />
            ))}
          </Card>
        </Section>
      </Group>

      <TrophySection view={view} />

      {opened && team ? (
        <TeamSheet key={`${opened.teamId}-${opened.n}`} team={team} state={state} headers={headers} opener={opened.opener} onClose={() => setOpened((current) => (current?.n === opened.n ? null : current))} />
      ) : null}
    </>
  );
}

function TeamRow({
  team,
  headers,
  disabled,
  onPress,
}: {
  team: LeagueTeam;
  headers: FlagHeaders;
  disabled: boolean;
  onPress: (team: LeagueTeam, opener: SheetProps['opener']) => void;
}) {
  const ref = useRef<View>(null);
  const name = team.name || `Team ${team.code}`;
  const details = [codeLabel(team), team.country_name ?? 'No country yet', team.logo_url ? 'own logo' : ''].filter((part) => part !== '');
  return (
    <Row
      ref={ref}
      testID={`league-team-row-${team.id}`}
      leading={<TeamBadge team={team} prefer="logo" size={40} headers={headers} testID={`league-team-row-${team.id}-badge`} />}
      separatorInset={72}
      title={name}
      subtitle={details.join(' · ')}
      disabled={disabled}
      accessibilityHint="Opens the team editor"
      onPress={() => onPress(team, ref)}
    />
  );
}

function TrophySection({ view }: { view: AdminView }) {
  const { state, online } = view;
  const { space } = useTheme();
  const trophyUrl = state.tournament.trophy_url;
  const pictures = usePictureFlow();

  return (
    <Group>
      <Section title="Trophy photo" variant="small">
        <Card padded testID="league-admin-trophy">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
            <TrophyImage uri={trophyUrl} width={72} height={100} testID="league-admin-trophy-image" />
            <View style={{ flex: 1, gap: space.md }}>
              <Text role="callout" tone="muted">
                {trophyUrl ? 'The photo of the real trophy is shown.' : 'Until a photo is uploaded, a drawn trophy is shown.'}
              </Text>
              <PictureActions
                testID="league-trophy"
                hint={limitHint(TROPHY_LIMIT)}
                pickLabel={trophyUrl ? 'Replace photo' : 'Upload photo'}
                removeLabel={trophyUrl ? 'Use drawn trophy' : undefined}
                busy={pictures.busy}
                disabled={!online}
                onPick={() => pictures.choose(TROPHY_LIMIT, (form) => uploadTrophy(form), 'Trophy photo uploaded')}
                onRemove={() =>
                  pictures.remove({
                    title: 'Go back to the drawn trophy?',
                    message: 'The file stays on the server and the change is recorded in the change log.',
                    confirmLabel: 'Remove photo',
                    send: () => removeTrophy(),
                    fallback: 'Trophy photo removed',
                  })
                }
              />
            </View>
          </View>
        </Card>
      </Section>
    </Group>
  );
}
