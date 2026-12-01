import React from 'react';
import { View } from 'react-native';

import { ParticipantList, type Person } from '@/features/workflow';
import { useIsOnline } from '@/lib/net';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  NavBar,
  OfflineBanner,
  Screen,
  Section,
  SkeletonRow,
  Text,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { useParticipants } from '../hooks';
import { tripRoute, useGoBack } from '../navigation';
import type { TripParticipants } from '../types';

export interface ParticipantsScreenProps {
  /** The trip's id, from the route. */
  id: string;
}

function statusOf(error: unknown): number {
  return typeof error === 'object' && error !== null ? ((error as ErrorLike).status ?? 0) : 0;
}

/** "12 people" or "1 person". */
export function totalLine(total: number): string {
  return total === 1 ? '1 person' : `${total} people`;
}

/** The guests as rows of the people list: the organisation stands where a department would. */
export function guestRows(guests: TripParticipants['third_party']): Person[] {
  return guests.map((guest) => ({ id: null, staff_id: '', name: guest.name, department: guest.organization, position: null, avatar_url: null }));
}

/**
 * `/m/trip/[id]/participants` (TRIP-05): everybody on the trip in two sections, staff (with their department) and guests (with
 * their organisation), and the total. Names and departments only: the answer carries no phone numbers, and the screen shows
 * none. Pull to refresh; offline, the last copy stays under the banner.
 */
export function ParticipantsScreen({ id }: ParticipantsScreenProps) {
  const { space } = useTheme();
  const online = useIsOnline();
  const goBack = useGoBack(tripRoute(id));
  const query = useParticipants(id);
  const people = query.people;

  const navBar = (
    <NavBar
      testID="trip-participants-nav"
      title="Participants"
      largeTitle
      subtitle={people ? `${totalLine(people.total)}${people.max > 0 ? ` of ${people.max} places` : ''}` : undefined}
      leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
    />
  );

  let body: React.ReactNode;
  if (!people) {
    const status = statusOf(query.error);
    if (query.invalid) {
      body = <EmptyState testID="trip-participants-not-found" title="We can't find that trip" message="It may have been removed." icon="map" tone="sand" />;
    } else if (query.isError && status === 403) body = <ForbiddenState testID="trip-participants-forbidden" />;
    else if (query.isError && status === 404) {
      body = <EmptyState testID="trip-participants-not-found" title="We can't find that trip" message="It may have been removed." icon="map" tone="sand" />;
    } else if (query.isError) {
      body = (
        <ErrorState
          testID="trip-participants-error"
          title="Couldn't load the people"
          error={query.error as ErrorLike}
          onRetry={() => void query.refetch()}
          retrying={query.isRefetching}
        />
      );
    } else if (query.fetchStatus === 'paused') {
      body = (
        <ErrorState testID="trip-participants-offline" title="Couldn't load the people" error={{ code: 'network' }} onRetry={() => void query.refetch()} />
      );
    } else {
      body = <SkeletonRow testID="trip-participants-skeleton" count={5} card />;
    }
  } else if (people.staff.length === 0 && people.third_party.length === 0) {
    body = <EmptyState testID="trip-participants-empty" title="No one has joined yet" message="People who join this trip appear here." icon="people" />;
  } else {
    body = (
      <>
        <Group>
          <Section title="Staff" aside={String(people.staff.length)} testID="trip-participants-staff-section">
            <ParticipantList
              testID="trip-participants-staff"
              // The Group already gives the 16 pt gutter; the list's own margin would inset it twice.
              style={{ marginHorizontal: 0 }}
              people={people.staff.map((entry) => entry.person)}
              empty={{ title: 'No staff yet', message: 'Staff who join this trip appear here.' }}
            />
          </Section>
        </Group>
        <Group>
          <Section title="Guests" aside={String(people.third_party.length)} testID="trip-participants-guests-section">
            <ParticipantList
              testID="trip-participants-guests"
              // The Group already gives the 16 pt gutter; the list's own margin would inset it twice.
              style={{ marginHorizontal: 0 }}
              people={guestRows(people.third_party)}
              empty={{ title: 'No guests', message: 'Guests added by the organiser appear here.' }}
            />
          </Section>
        </Group>
        <View style={{ paddingHorizontal: space.gutter + space.xs }}>
          <Text role="caption" tone="muted" testID="trip-participants-total" accessibilityLiveRegion="polite">
            {`${totalLine(people.total)} on this trip`}
          </Text>
        </View>
      </>
    );
  }

  // Screen adds no side padding: the states, the empty card and the banner sit in a Group, in the same 16 pt gutter as the lists.
  const loaded = people !== undefined && (people.staff.length > 0 || people.third_party.length > 0);
  return (
    <Screen testID="trip-participants-screen" onRefresh={() => query.refetch()} navBar={navBar}>
      {!online ? (
        <Group testID="trip-participants-offline-group" style={{ marginBottom: space.md }}>
          <OfflineBanner status="offline" />
        </Group>
      ) : null}
      {loaded ? body : <Group testID="trip-participants-state">{body}</Group>}
    </Screen>
  );
}
