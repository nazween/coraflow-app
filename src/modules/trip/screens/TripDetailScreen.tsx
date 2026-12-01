import React, { useState } from 'react';
import { View } from 'react-native';

import { FactsCard, OutBackCard, ParticipantList, type Fact, type Person } from '@/features/workflow';
import { useIsOnline } from '@/lib/net';
import {
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  Icon,
  NavBar,
  OfflineBanner,
  PressableScale,
  Row,
  Screen,
  Section,
  SkeletonRow,
  Text,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { JoinButton } from '../components/JoinButton';
import { SeatsBar } from '../components/SeatsBar';
import { DetailActionsSlot } from '../components/SlotHosts';
import { TripPills } from '../components/TripPills';
import { NO_TIME, activityWhen, momentOf, seatsLeftText, tripDuration } from '../format';
import { useMembership, usePendingChanges, useTrip } from '../hooks';
import { TRIP_HOME, participantsRoute, useGo, useGoBack } from '../navigation';
import type { TripActivityEntry, TripDetail } from '../types';

/** How many people the detail lists before "See all". */
export const PREVIEW_COUNT = 5;

export interface TripDetailScreenProps {
  /** The trip's id, from the route. */
  id: string;
}

function statusOf(error: unknown): number {
  return typeof error === 'object' && error !== null ? ((error as ErrorLike).status ?? 0) : 0;
}

/** A guest as a row of the people list: no staff ID, and the organisation where a department would be. */
function guestPerson(guest: TripDetail['third_party'][number]): Person {
  return { id: null, staff_id: '', name: guest.name, department: guest.organization, position: null, avatar_url: null };
}

/** The people of the preview: staff in the order they joined, then guests. */
export function previewPeople(trip: TripDetail): Person[] {
  return [...trip.staff.map((entry) => entry.person), ...trip.third_party.map(guestPerson)];
}

/** The rows of the facts card. A fact the server did not send is left out, not shown empty. */
export function factsOf(trip: TripDetail): Fact[] {
  const facts: Fact[] = [];
  if (trip.location) facts.push({ label: 'Location', value: trip.location, icon: 'pin' });
  if (trip.created_by?.name) facts.push({ label: 'Organiser', value: trip.created_by.name, icon: 'me' });
  if (trip.department) facts.push({ label: 'For', value: trip.department, icon: 'building' });
  facts.push({
    label: 'Places',
    value: `${trip.max_participants} in total, ${seatsLeftText(trip).toLowerCase()}`,
    icon: 'people',
  });
  return facts;
}

function peopleCount(total: number): string {
  return total === 1 ? '1 person' : `${total} people`;
}

/**
 * `/m/trip/[id]` (TRIP-02 to TRIP-04): one trip. The leaving and returning times as big numerals (Maldives time), the facts
 * (location, organiser, places), the places taken and the one button: Join (the primary action) or Leave (secondary, after a
 * question). Joining and leaving change the screen at once and go through the outbox, so they work without a connection and show
 * "Waiting to send" until the server has them. Under that: whatever part 2 registered (Edit, Participants, Roll call), the first
 * five people with "See all", and, for an Admin whose answer carries it, a folded "Activity" section.
 *
 * Offline, a trip that was opened before is read from the saved copy under the banner; one that was only in the list shows what
 * the list knew (the people load when the phone is back).
 */
export function TripDetailScreen({ id }: TripDetailScreenProps) {
  const { space } = useTheme();
  const go = useGo();
  const goBack = useGoBack(TRIP_HOME);
  const online = useIsOnline();
  const query = useTrip(id);
  const { join, leave } = useMembership();
  const pendingByTrip = usePendingChanges();
  const trip = query.trip;

  const back = { icon: 'chev-l' as const, label: 'Back', onPress: goBack };

  const notFound = (
    <EmptyState
      testID="trip-detail-not-found"
      title="We can't find that trip"
      message="It may have been removed."
      icon="map"
      tone="sand"
      action={{ label: 'Back to trips', onPress: () => go(TRIP_HOME) }}
    />
  );

  if (!trip) {
    let body: React.ReactNode;
    if (query.invalid) {
      body = notFound;
    } else if (query.isError) {
      const status = statusOf(query.error);
      if (status === 403) {
        body = <ForbiddenState testID="trip-detail-forbidden" />;
      } else if (status === 404) {
        body = notFound;
      } else {
        body = (
          <ErrorState
            testID="trip-detail-error"
            title="Couldn't load this trip"
            error={query.error as ErrorLike}
            onRetry={() => void query.refetch()}
            retrying={query.isRefetching}
          />
        );
      }
    } else if (query.fetchStatus === 'paused') {
      // Offline, and this trip was never opened or listed on this phone: say so instead of a skeleton that never ends.
      body = (
        <ErrorState testID="trip-detail-offline" title="Couldn't load this trip" error={{ code: 'network' }} onRetry={() => void query.refetch()} />
      );
    } else {
      body = <SkeletonRow testID="trip-detail-skeleton" count={4} leading="square" card />;
    }
    // Screen adds no side padding: the Group gives the states and the banner the same 16 pt gutter as the loaded trip.
    return (
      <Screen testID="trip-detail-screen" navBar={<NavBar title="Trip" leading={back} />}>
        {!online ? <OfflineBannerGroup /> : null}
        <Group testID="trip-detail-state">{body}</Group>
      </Screen>
    );
  }

  const pending = pendingByTrip.get(trip.id);
  const out = momentOf(trip.departure_at);
  const returning = momentOf(trip.return_at);
  const people = previewPeople(trip);
  const total = people.length;

  return (
    <Screen testID="trip-detail-screen" onRefresh={() => query.refetch()} navBar={<NavBar title="Trip" leading={back} />}>
      {!online ? <OfflineBannerGroup /> : null}

      <View style={{ paddingHorizontal: space.gutter + space.xs, paddingBottom: space.md, gap: space.sm }}>
        <Text role="title2" tone="lagoon" accessibilityRole="header" testID="trip-detail-name">
          {trip.name}
        </Text>
        <TripPills trip={trip} pending={pending} testID="trip-detail-pills" />
      </View>

      <OutBackCard
        testID="trip-detail-times"
        outLabel="Leaves"
        backLabel="Returns"
        out={out ?? { time: NO_TIME, date: 'Date to be confirmed' }}
        back={returning ?? { time: NO_TIME, date: 'Date to be confirmed' }}
        duration={tripDuration(trip) || NO_TIME}
      />

      <FactsCard testID="trip-detail-facts" facts={factsOf(trip)} style={{ marginBottom: space.md }} />

      <Group>
        <Card padded testID="trip-detail-join-card">
          <View style={{ gap: space.md }}>
            <SeatsBar trip={trip} showLeft testID="trip-detail-seats" />
            <JoinButton trip={trip} onJoin={() => void join(trip)} onLeave={() => void leave(trip)} />
          </View>
        </Card>
      </Group>

      <DetailActionsSlot trip={trip} placeholder={query.placeholder} />

      <Group>
        <Section title="Who is going" aside={query.placeholder ? undefined : peopleCount(total)}>
          {query.placeholder ? (
            online ? (
              <SkeletonRow testID="trip-detail-people-loading" count={2} card />
            ) : (
              <Card padded testID="trip-detail-people-offline">
                <Text role="subhead" tone="muted">
                  The people load when you are back online.
                </Text>
              </Card>
            )
          ) : (
            <>
              <ParticipantList
                testID="trip-detail-people"
                // The Group already gives the 16 pt gutter; the list's own margin would inset it twice.
                style={{ marginHorizontal: 0 }}
                people={people.slice(0, PREVIEW_COUNT)}
                empty={{ title: 'No one has joined yet', message: 'Be the first to join this trip.' }}
              />
              {total > PREVIEW_COUNT ? (
                <Card style={{ marginTop: space.md }}>
                  <Row
                    testID="trip-detail-see-all"
                    icon="people"
                    iconTone="sky"
                    title="See all"
                    value={String(total)}
                    accessibilityLabel={`See all ${total} people on this trip`}
                    onPress={() => go(participantsRoute(trip.id))}
                  />
                </Card>
              ) : null}
            </>
          )}
        </Section>
      </Group>

      {trip.activity !== undefined ? <ActivitySection entries={trip.activity} /> : null}
    </Screen>
  );
}

/** The offline banner in the screen's 16 pt gutter, with a little space under it. */
function OfflineBannerGroup() {
  const { space } = useTheme();
  return (
    <Group testID="trip-detail-offline-group" style={{ marginBottom: space.md }}>
      <OfflineBanner status="offline" />
    </Group>
  );
}

/**
 * The trail of who joined, left and was added or removed, newest first: only the role Admin receives it. It is folded until the
 * person opens it.
 */
function ActivitySection({ entries }: { entries: TripActivityEntry[] }) {
  const { color, space } = useTheme();
  const [open, setOpen] = useState(false);

  return (
    <Group>
      <Card testID="trip-detail-activity">
        <PressableScale
          testID="trip-detail-activity-toggle"
          accessibilityRole="button"
          accessibilityLabel="Activity"
          accessibilityState={{ expanded: open }}
          accessibilityHint={open ? 'Hides what has happened on this trip' : 'Shows what has happened on this trip'}
          onPress={() => setOpen((value) => !value)}
          scaleTo={1}
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 58, paddingHorizontal: space.lg }}
        >
          <Text role="body" style={{ flex: 1 }}>
            Activity
          </Text>
          <Text role="subhead" tone="muted" tabular>
            {entries.length}
          </Text>
          <View style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }}>
            <Icon name="chev-r" size={18} color={color.muted} />
          </View>
        </PressableScale>
        {open ? (
          entries.length === 0 ? (
            <View style={{ padding: space.lg }}>
              <Text role="subhead" tone="muted" testID="trip-detail-activity-empty">
                Nothing has happened on this trip yet.
              </Text>
            </View>
          ) : (
            <View testID="trip-detail-activity-list">
              {entries.map((entry, index) => (
                <View
                  key={`${entry.at ?? 'x'}-${index}`}
                  accessible
                  accessibilityLabel={`${activityWhen(entry)}. ${entry.text}`}
                  style={{ paddingHorizontal: space.lg, paddingVertical: space.md }}
                >
                  <Text role="subhead">{entry.text}</Text>
                  <Text role="caption" tone="muted">
                    {activityWhen(entry)}
                  </Text>
                </View>
              ))}
            </View>
          )
        ) : null}
      </Card>
    </Group>
  );
}
