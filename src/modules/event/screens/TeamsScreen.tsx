import React from 'react';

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
  Screen,
  SkeletonRow,
  Text,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { StateFrame } from '../components/StateFrame';
import { TeamCard } from '../components/TeamCard';
import { BLOCKER_SENTENCE, blockerOf, myTeamOf } from '../format';
import {
  EVENT_HOME,
  eventRoute,
  isForbiddenError,
  isNotFoundError,
  useEvent,
  useGo,
  useGoBack,
  useMembership,
  usePendingChanges,
  useTeams,
} from '../hooks';
import { useBindEventClient } from '../outbox';
import type { EventTeam } from '../types';

export const OFFLINE_SHARED_MESSAGE = "You're offline. This phone is shared, so nothing is kept on it. The teams show again when you are back online.";
export const OFFLINE_EMPTY_MESSAGE = "You're offline and these teams aren't saved on this phone yet. They show when you are back online.";

export interface TeamsScreenProps {
  /** The event id from the route, or null when the route's parameter is not a number. */
  id: number | null;
}

/**
 * The teams of a team event (EVT-05, EVT-06): one card for each, with its name, its leader, how full it is and who is on it.
 * "Join this team" shows on a team that is not full when the teams are filled in by the people themselves (`join_later`), the
 * event is open with a place left, and the person has not joined. Choosing a team changes the screen at once, goes back to the
 * event, and sends the write through the outbox; a refusal (a 409 `teams_final`, `team_full` or `full`) puts it back and shows the
 * server's sentence.
 */
export function TeamsScreen({ id }: TeamsScreenProps) {
  useBindEventClient();
  const { space } = useTheme();
  const goBack = useGoBack(id === null ? EVENT_HOME : eventRoute(id));
  const go = useGo();
  const online = useIsOnline();
  const shared = useIsSharedDevice();
  const allowed = useCan('event.access');
  const eventQuery = useEvent(allowed ? id : null);
  const teamsQuery = useTeams(allowed ? id : null);
  const pending = usePendingChanges();
  const { joinTeam } = useMembership();

  const frame = (content: React.ReactNode) => (
    <StateFrame title="Teams" onBack={goBack} testID="event-teams-frame">
      {content}
    </StateFrame>
  );

  if (!allowed) return frame(<ForbiddenState testID="event-teams-forbidden" />);
  const missing = (
    <EmptyState testID="event-teams-missing" icon="ticket" title="We couldn't find that event" message="It may have been removed." />
  );
  if (id === null) return frame(missing);

  // A definite answer of the server (to either read) comes first, whatever is cached: a refetch that says 403 or 404 wins over the
  // saved event and teams, so a removed event does not stay on screen with a working "Join this team".
  const answered = [eventQuery, teamsQuery].filter((query) => query.isError);
  if (answered.some((query) => isForbiddenError(query.error))) return frame(<ForbiddenState testID="event-teams-forbidden" />);
  if (answered.some((query) => isNotFoundError(query.error))) return frame(missing);

  const event = eventQuery.event;
  const teams = teamsQuery.teams;
  if (event === undefined || teams === undefined) {
    const failed = eventQuery.isError ? eventQuery : teamsQuery.isError ? teamsQuery : null;
    // Then the phone having no connection (a failed read says nothing more than that). Any other failed refresh keeps the cache.
    if (!online || eventQuery.fetchStatus === 'paused' || teamsQuery.fetchStatus === 'paused') {
      return frame(
        <EmptyState
          testID="event-teams-offline"
          icon="cloud-off"
          tone="fill"
          title="No connection"
          message={shared ? OFFLINE_SHARED_MESSAGE : OFFLINE_EMPTY_MESSAGE}
        />,
      );
    }
    if (failed) {
      return frame(
        <ErrorState
          testID="event-teams-error"
          error={failed.error as ErrorLike}
          onRetry={() => {
            void eventQuery.refetch();
            void teamsQuery.refetch();
          }}
          retrying={failed.isRefetching}
        />,
      );
    }
    return frame(<SkeletonRow testID="event-teams-skeleton" count={3} leading="square" card />);
  }

  if (event.mode !== 'team') {
    return frame(
      <EmptyState
        testID="event-teams-none"
        icon="people"
        tone="fill"
        title="This event has no teams"
        message="Everybody joins this event on their own."
        action={{ label: 'Open the event', onPress: () => go(eventRoute(event.id)) }}
      />,
    );
  }

  const canChoose = event.team?.join_mode === 'join_later' && !event.joined && event.can.join;
  const mine = myTeamOf(teams, event.my_team_id);
  const blocker = event.joined ? null : blockerOf(event);
  const intro = mine
    ? `You're on ${mine.name}.`
    : canChoose
      ? 'Choose the team you want to join.'
      : blocker
        ? BLOCKER_SENTENCE[blocker]
        : null;
  const inFlight = pending.get(event.id);

  const choose = async (team: EventTeam) => {
    const entry = await joinTeam(event, team);
    if (entry) goBack();
  };

  return (
    <Screen
      testID="event-teams"
      onRefresh={() => Promise.all([eventQuery.refetch(), teamsQuery.refetch()])}
      navBar={
        <NavBar
          testID="event-teams-nav"
          title="Teams"
          largeTitle
          subtitle={event.name}
          leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
        />
      }
    >
      {!online ? (
        <Group style={{ marginBottom: space.md }}>
          <OfflineBanner testID="event-teams-offline-banner" status="offline" pendingCount={pending.size} />
        </Group>
      ) : null}

      {intro ? (
        <Group style={{ marginBottom: space.md }}>
          <Text role="subhead" tone="muted" testID="event-teams-intro">
            {inFlight === 'team_join' ? `${intro} Waiting to send.` : intro}
          </Text>
        </Group>
      ) : null}

      {teams.length === 0 ? (
        <Group>
          <EmptyState testID="event-teams-empty" icon="people" tone="fill" title="No teams yet" message="The teams show here once they are set up." />
        </Group>
      ) : (
        <Group>
          {teams.map((team) => (
            <TeamCard key={team.id} team={team} mine={event.my_team_id === team.id} canJoin={canChoose} onJoin={(chosen) => void choose(chosen)} />
          ))}
        </Group>
      )}
    </Screen>
  );
}
