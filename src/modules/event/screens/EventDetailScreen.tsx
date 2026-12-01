import React from 'react';
import { View } from 'react-native';

import { FactsCard, ParticipantList, type Fact } from '@/features/workflow';
import { useIsSharedDevice } from '@/lib/auth';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import {
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  LinkButton,
  NavBar,
  OfflineBanner,
  Row,
  Screen,
  Section,
  SkeletonRow,
  Text,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { EventPills } from '../components/EventPills';
import { JoinButton } from '../components/JoinButton';
import { SeatsBar } from '../components/SeatsBar';
import { DetailActionsSlot } from '../components/SlotHosts';
import { StateFrame } from '../components/StateFrame';
import { activityWhen, dateTimeLine, flattenParticipants, myTeamOf, NO_TIME } from '../format';
import {
  EVENT_HOME,
  isForbiddenError,
  isNotFoundError,
  participantsRoute,
  teamsRoute,
  useEvent,
  useGo,
  useGoBack,
  useMembership,
  useParticipants,
  usePendingChanges,
} from '../hooks';
import { useBindEventClient } from '../outbox';
import type { EventDetail } from '../types';

/** How many people the detail lists before "See all". */
export const PREVIEW_COUNT = 5;

export const OFFLINE_SHARED_MESSAGE = "You're offline. This phone is shared, so nothing is kept on it. The event shows again when you are back online.";
export const PEOPLE_OFFLINE_MESSAGE = 'Who is going shows when you are back online.';
export const OFFLINE_EMPTY_MESSAGE = "You're offline and this event isn't saved on this phone yet. It shows when you are back online.";

export interface EventDetailScreenProps {
  /** The event id from the route, or null when the route's parameter is not a number. */
  id: number | null;
}

function factsOf(event: EventDetail): Fact[] {
  const facts: Fact[] = [{ label: 'Starts', value: dateTimeLine(event.starts_at), icon: 'clock' }];
  if (event.ends_at) facts.push({ label: 'Ends', value: dateTimeLine(event.ends_at), icon: 'clock' });
  facts.push({ label: 'Where', value: event.location ?? NO_TIME, icon: 'pin' });
  const maker = event.created_by?.name?.trim();
  if (maker) facts.push({ label: 'Hosted by', value: maker, icon: 'people' });
  return facts;
}

/**
 * One event (EVT-03 to EVT-06): when and where, what it is about, how many places are taken, the one action the person may take
 * (Join or Leave, "Choose a team" for a team event, or the team they are on with Leave), the first five people on it with "See
 * all", and, for the role Admin, the activity trail. Part 2 puts its own block under the action (`setDetailActions`).
 *
 * It opens at once with what the list row already knew, and a join or a leave changes the screen before the server has answered
 * (the outbox sends it; a refusal puts it back with the server's sentence).
 */
export function EventDetailScreen({ id }: EventDetailScreenProps) {
  useBindEventClient();
  const { space } = useTheme();
  const goBack = useGoBack(EVENT_HOME);
  const go = useGo();
  const online = useIsOnline();
  const shared = useIsSharedDevice();
  const allowed = useCan('event.access');
  const query = useEvent(allowed ? id : null);
  const roster = useParticipants(allowed ? id : null);
  const pending = usePendingChanges();
  const { join, leave } = useMembership();

  const frame = (content: React.ReactNode) => (
    <StateFrame title="Event" onBack={goBack} testID="event-detail-frame">
      {content}
    </StateFrame>
  );

  if (!allowed) return frame(<ForbiddenState testID="event-detail-forbidden" />);
  const missing = (
    <EmptyState testID="event-detail-missing" icon="ticket" title="We couldn't find that event" message="It may have been removed." />
  );
  if (id === null) return frame(missing);

  // A definite answer of the server comes first, whatever is cached: a refetch that says 403 or 404 wins over the saved event, so
  // a removed event (opened again from an old notification or the saved cache) does not stay on screen with a working Join.
  if (query.isError && isForbiddenError(query.error)) return frame(<ForbiddenState testID="event-detail-forbidden" />);
  if (query.isError && isNotFoundError(query.error)) return frame(missing);

  const event = query.event;
  if (event === undefined) {
    // Then the phone having no connection (a failed read says nothing more than that). Any other failed refresh keeps the cache.
    if (!online || query.fetchStatus === 'paused') {
      return frame(
        <EmptyState
          testID="event-detail-offline"
          icon="cloud-off"
          tone="fill"
          title="No connection"
          message={shared ? OFFLINE_SHARED_MESSAGE : OFFLINE_EMPTY_MESSAGE}
        />,
      );
    }
    if (query.isError) {
      return frame(<ErrorState testID="event-detail-error" error={query.error as ErrorLike} onRetry={() => void query.refetch()} retrying={query.isRefetching} />);
    }
    return frame(<SkeletonRow testID="event-detail-skeleton" count={3} leading="square" card />);
  }

  const people = flattenParticipants(roster.participants);
  const total = roster.participants?.total ?? 0;
  const teamName = myTeamOf(event.teams, event.my_team_id)?.name ?? null;
  const refresh = () => Promise.all([query.refetch(), roster.refetch()]);

  return (
    <Screen
      testID="event-detail"
      onRefresh={refresh}
      navBar={<NavBar testID="event-detail-nav" title="Event" leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}
    >
      {!online ? (
        <Group style={{ marginBottom: space.md }}>
          <OfflineBanner testID="event-detail-offline-banner" status="offline" pendingCount={pending.size} />
        </Group>
      ) : null}

      <Group style={{ marginBottom: space.lg }}>
        {event.type ? (
          <Text role="caption" tone="muted" testID="event-detail-type">
            {event.type}
          </Text>
        ) : null}
        <Text role="title" tone="lagoon" accessibilityRole="header" testID="event-detail-name">
          {event.name}
        </Text>
        <EventPills event={event} pending={pending.get(event.id)} style={{ marginTop: space.sm }} testID="event-detail-pills" />
      </Group>

      <FactsCard facts={factsOf(event)} testID="event-detail-facts" />

      <Group style={{ marginBottom: space.lg }}>
        <Card padded testID="event-detail-places">
          <SeatsBar event={event} showLeft testID="event-detail-seats" />
        </Card>
      </Group>

      <Group style={{ marginBottom: space.lg }}>
        <JoinButton
          event={event}
          teamName={teamName}
          onJoin={() => void join(event)}
          onLeave={() => void leave(event)}
          onChooseTeam={() => go(teamsRoute(event.id))}
        />
      </Group>

      <DetailActionsSlot event={event} placeholder={query.placeholder} />

      {event.description ? (
        <Group>
          <Section title="About this event" variant="small">
            <Card padded testID="event-detail-description-card">
              <Text role="body" testID="event-detail-description">
                {event.description}
              </Text>
            </Card>
          </Section>
        </Group>
      ) : null}

      <Group>
        <Section
          title="Who is going"
          variant="small"
          action={total > 0 ? { label: 'See all', onPress: () => go(participantsRoute(event.id)) } : undefined}
        >
          {roster.participants === undefined ? (
            !online || roster.fetchStatus === 'paused' ? (
              <Text role="subhead" tone="muted" testID="event-detail-people-offline">
                {PEOPLE_OFFLINE_MESSAGE}
              </Text>
            ) : roster.isError ? (
              <View testID="event-detail-people-error" style={{ gap: space.xs, alignItems: 'flex-start' }}>
                <Text role="subhead" tone="muted">
                  We couldn&apos;t load who is going.
                </Text>
                <LinkButton label="Try again" size="sm" onPress={() => void roster.refetch()} />
              </View>
            ) : (
              <SkeletonRow testID="event-detail-people-skeleton" count={2} leading="circle" card />
            )
          ) : (
            <>
              <ParticipantList
                testID="event-detail-people"
                people={people.slice(0, PREVIEW_COUNT)}
                style={{ marginHorizontal: 0 }}
                empty={{ title: 'Nobody yet', message: 'Be the first to join.' }}
              />
              {total > 0 ? (
                <Text role="caption" tone="muted" style={{ marginTop: space.sm }} testID="event-detail-people-total">
                  {total === 1 ? '1 person is going' : `${total} people are going`}
                </Text>
              ) : null}
            </>
          )}
        </Section>
      </Group>

      {event.activity !== undefined ? (
        <Group>
          <Section title="Activity" variant="small">
            <Card testID="event-detail-activity">
              {event.activity.length === 0 ? (
                <Row title="No activity yet" chevron={false} accessibilityRole="text" />
              ) : (
                event.activity.map((entry, index) => (
                  <Row
                    key={`${entry.at ?? 'none'}-${index}`}
                    testID="event-detail-activity-row"
                    title={entry.text}
                    subtitle={activityWhen(entry) || undefined}
                    chevron={false}
                    accessibilityRole="text"
                  />
                ))
              )}
            </Card>
          </Section>
        </Group>
      ) : null}
    </Screen>
  );
}
