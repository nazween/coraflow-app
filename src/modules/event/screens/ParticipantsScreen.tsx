import React from 'react';

import { ParticipantList } from '@/features/workflow';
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
  Screen,
  Section,
  SkeletonRow,
  Text,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { StateFrame } from '../components/StateFrame';
import { joinedWhen, memberBarText, peopleCount } from '../format';
import { EVENT_HOME, eventRoute, isForbiddenError, isNotFoundError, useGoBack, useParticipants } from '../hooks';
import type { EventTeam, IndividualParticipant } from '../types';

export const OFFLINE_SHARED_MESSAGE = "You're offline. This phone is shared, so nothing is kept on it. The list shows again when you are back online.";
export const OFFLINE_EMPTY_MESSAGE = "You're offline and this list isn't saved on this phone yet. It shows when you are back online.";

export interface ParticipantsScreenProps {
  /** The event id from the route, or null when the route's parameter is not a number. */
  id: number | null;
}

function individualSubtitle(entry: IndividualParticipant): string {
  const when = joinedWhen(entry.joined_at);
  return [when ? `Joined ${when}` : null, entry.person.department].filter((part) => part && part.trim() !== '').join(' · ');
}

function TeamGroup({ team }: { team: EventTeam }) {
  const people = team.members.map((member) => member.person);
  const leaders = new Set(team.members.filter((member) => member.role === 'leader').map((member) => member.person.staff_id));
  return (
    <Group>
      <Section title={team.name} aside={memberBarText(team)} variant="small" testID={`event-participants-team-${team.id}`}>
        <ParticipantList
          testID={`event-participants-team-${team.id}-people`}
          people={people}
          style={{ marginHorizontal: 0 }}
          renderTrailing={(person) => (leaders.has(person.staff_id) ? <Pill tone="lagoon" icon="shield" label="Leader" /> : null)}
          empty={{ title: 'Nobody yet', message: 'Nobody has joined this team.' }}
        />
      </Section>
    </Group>
  );
}

/**
 * Who is on an event (EVT-07): a flat list with the time each person joined for an individual event, and one block for each team
 * (its leader marked) for a team event, with the total at the top. Names and departments only: the website shows them to every
 * signed-in person.
 */
export function ParticipantsScreen({ id }: ParticipantsScreenProps) {
  const { space } = useTheme();
  const goBack = useGoBack(id === null ? EVENT_HOME : eventRoute(id));
  const online = useIsOnline();
  const shared = useIsSharedDevice();
  const allowed = useCan('event.access');
  const query = useParticipants(allowed ? id : null);

  const frame = (content: React.ReactNode) => (
    <StateFrame title="Participants" onBack={goBack} testID="event-participants-frame">
      {content}
    </StateFrame>
  );

  if (!allowed) return frame(<ForbiddenState testID="event-participants-forbidden" />);
  const missing = (
    <EmptyState testID="event-participants-missing" icon="ticket" title="We couldn't find that event" message="It may have been removed." />
  );
  if (id === null) return frame(missing);

  // A definite answer of the server comes first, whatever is cached: a refetch that says 403 or 404 wins over the saved list, so
  // the names of a removed event (or one the person may no longer see) do not stay on screen.
  if (query.isError && isForbiddenError(query.error)) return frame(<ForbiddenState testID="event-participants-forbidden" />);
  if (query.isError && isNotFoundError(query.error)) return frame(missing);

  const participants = query.participants;
  if (participants === undefined) {
    // Then the phone having no connection (a failed read says nothing more than that). Any other failed refresh keeps the cache.
    if (!online || query.fetchStatus === 'paused') {
      return frame(
        <EmptyState
          testID="event-participants-offline"
          icon="cloud-off"
          tone="fill"
          title="No connection"
          message={shared ? OFFLINE_SHARED_MESSAGE : OFFLINE_EMPTY_MESSAGE}
        />,
      );
    }
    if (query.isError) {
      return frame(<ErrorState testID="event-participants-error" error={query.error as ErrorLike} onRetry={() => void query.refetch()} retrying={query.isRefetching} />);
    }
    return frame(<SkeletonRow testID="event-participants-skeleton" count={4} leading="circle" card />);
  }

  const joinedByStaff = new Map<string, IndividualParticipant>();
  if (participants.mode === 'individual') {
    for (const entry of participants.participants) joinedByStaff.set(entry.person.staff_id, entry);
  }
  const empty = participants.total === 0;

  return (
    <Screen
      testID="event-participants"
      onRefresh={() => query.refetch()}
      navBar={<NavBar testID="event-participants-nav" title="Participants" largeTitle leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}
    >
      {!online ? (
        <Group style={{ marginBottom: space.md }}>
          <OfflineBanner testID="event-participants-offline-banner" status="offline" />
        </Group>
      ) : null}

      <Group style={{ marginBottom: space.md }}>
        <Text role="subhead" tone="muted" testID="event-participants-total">
          {empty ? 'Nobody has joined yet.' : `${peopleCount(participants.total)} in all`}
        </Text>
      </Group>

      {empty && participants.mode === 'individual' ? (
        <Group>
          <EmptyState testID="event-participants-empty" icon="people" tone="fill" title="Nobody yet" message="The people who join show here." />
        </Group>
      ) : participants.mode === 'individual' ? (
        <Group>
          <ParticipantList
            testID="event-participants-people"
            people={participants.participants.map((entry) => entry.person)}
            style={{ marginHorizontal: 0 }}
            subtitleFor={(person) => {
              const entry = joinedByStaff.get(person.staff_id);
              return entry ? individualSubtitle(entry) : undefined;
            }}
          />
        </Group>
      ) : (
        participants.teams.map((team) => <TeamGroup key={team.id} team={team} />)
      )}
    </Screen>
  );
}
