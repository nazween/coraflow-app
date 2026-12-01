import React, { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { ParticipantList, StaffPicker, type Person } from '@/features/workflow';
import { discardPicked, DOCUMENT_TYPES, pickDocument } from '@/lib/files';
import { useIsOnline } from '@/lib/net';
import { invalidateForNotice } from '@/lib/query';
import {
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  GlassButton,
  Group,
  NavBar,
  OfflineBanner,
  Row,
  Screen,
  Section,
  SkeletonRow,
  Text,
  confirm,
  errorSentence,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { isTripId } from '../../api';
import { SeatsBar } from '../../components/SeatsBar';
import { seatsLeftText } from '../../format';
import { useTrip } from '../../hooks';
import { afterWriteKeys } from '../../keys';
import { tripRoute, useGoBack } from '../../navigation';
import type { TripDetail, TripGuest } from '../../types';
import { GuestSheet } from '../components/GuestSheet';
import { ImportSummarySheet } from '../components/ImportSummarySheet';
import { fetchCandidates, uploadParticipants } from '../api';
import { FULL_SENTENCE, OFFLINE_IMPORT_SENTENCE, peopleCount } from '../format';
import { usePendingPeople } from '../hooks';
import { sendAddGuest, sendAddStaff, sendRemoveGuest, sendRemoveStaff, useBindManageClient } from '../outbox';
import { CSV_MAX_BYTES, type GuestInput } from '../schemas';
import type { ImportSummary } from '../types';

export interface PeopleScreenProps {
  /** The trip's id, from the route. */
  id: string;
}

function statusOf(error: unknown): number {
  return typeof error === 'object' && error !== null ? ((error as ErrorLike).status ?? 0) : 0;
}

/** A guest as a row of the people list: the organisation (and the contact number, which only a manager is sent) stand where a department would. */
function guestPerson(guest: TripGuest): Person {
  const line = [guest.organization, guest.contact_number].filter((part): part is string => typeof part === 'string' && part.trim() !== '').join(' · ');
  return { id: null, staff_id: '', name: guest.name, department: line === '' ? null : line, position: null, avatar_url: null };
}

/**
 * `/m/trip/[id]/people` (TRIP-10 to TRIP-13): the manager's list of who is on the trip. "Add staff" opens the picker (the staff who
 * are not on the trip; one tap adds one person and the picker stays open for the next), "Add a guest" asks for a name and an
 * organisation, and "Import from a file" reads a CSV of staff IDs and shows what it did. Each person and guest has a Remove button
 * that asks first. Only the trip's manager (`can.manage`) gets the screen.
 *
 * Adding and removing change the list at once and go through the outbox, so they work without a connection and say what is
 * waiting. A trip with no place left answers "This trip is full." and the change is taken back. The file import needs a
 * connection: it shows its summary at once, so offline it says so instead of queuing.
 */
export function PeopleScreen({ id }: PeopleScreenProps) {
  const { space } = useTheme();
  const client = useBindManageClient();
  const online = useIsOnline();
  const goBack = useGoBack(tripRoute(id));
  const query = useTrip(id);
  const trip = query.trip;
  const numericId = isTripId(id) ? Number(id) : 0;
  const pendingPeople = usePendingPeople(numericId);

  const [picking, setPicking] = useState(false);
  const [guestOpen, setGuestOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const pickedRef = useRef(false);
  const addRef = useRef<View>(null);
  const guestRef = useRef<View>(null);
  const importRef = useRef<View>(null);

  const guests = useMemo(() => {
    const map = new Map<Person, TripGuest>();
    const people = (trip?.third_party ?? []).map((guest) => {
      const person = guestPerson(guest);
      map.set(person, guest);
      return person;
    });
    return { people, map };
  }, [trip?.third_party]);

  const navBar = (
    <NavBar
      testID="trip-people-nav"
      title="Participants"
      largeTitle
      subtitle={trip ? `${peopleCount(trip.participants_count)} of ${trip.max_participants} places` : undefined}
      leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
    />
  );

  const banner = (
    <Group testID="trip-people-offline-group" style={{ marginBottom: space.md }}>
      <OfflineBanner testID="trip-people-offline" status={online ? 'online' : 'offline'} pendingCount={pendingPeople} />
    </Group>
  );

  if (!trip || !trip.can.manage) {
    let body: React.ReactNode;
    if (query.invalid || (query.isError && statusOf(query.error) === 404)) {
      body = <EmptyState testID="trip-people-not-found" title="We can't find that trip" message="It may have been removed." icon="map" tone="sand" />;
    } else if (trip) {
      // The trip is there and is not theirs to manage.
      body = <ForbiddenState testID="trip-people-forbidden" />;
    } else if (query.isError && statusOf(query.error) === 403) body = <ForbiddenState testID="trip-people-forbidden" />;
    else if (query.isError) {
      body = (
        <ErrorState
          testID="trip-people-error"
          title="Couldn't load this trip"
          error={query.error as ErrorLike}
          onRetry={() => void query.refetch()}
          retrying={query.isRefetching}
        />
      );
    } else if (query.fetchStatus === 'paused') {
      body = <ErrorState testID="trip-people-offline-state" title="Couldn't load this trip" error={{ code: 'network' }} onRetry={() => void query.refetch()} />;
    } else {
      body = <SkeletonRow testID="trip-people-skeleton" count={4} leading="circle" card />;
    }
    return (
      <Screen testID="trip-people-screen" navBar={navBar}>
        {!online ? banner : null}
        <Group testID="trip-people-state">{body}</Group>
      </Screen>
    );
  }

  const detail: TripDetail = trip;
  const loading = query.placeholder;
  const staffIds = detail.staff.map((entry) => entry.person.staff_id);

  const addPerson = async (person: Person) => {
    // The cached trip already counts the people added a moment ago, so a full trip is known here; the server decides again.
    if (detail.seats_left <= 0) {
      toast({ message: FULL_SENTENCE, tone: 'danger' });
      return;
    }
    await sendAddStaff(client, detail, person);
  };

  const removePerson = async (person: Person) => {
    const sure = await confirm({
      title: `Remove ${person.name}?`,
      message: 'Their place goes back to the trip.',
      confirmLabel: 'Remove',
      cancelLabel: 'Keep',
      destructive: true,
    });
    if (sure) await sendRemoveStaff(client, detail, person.staff_id);
  };

  const removeGuest = async (person: Person) => {
    const guest = guests.map.get(person);
    if (!guest) return;
    const sure = await confirm({
      title: `Remove ${guest.name}?`,
      message: 'Their place goes back to the trip.',
      confirmLabel: 'Remove',
      cancelLabel: 'Keep',
      destructive: true,
    });
    if (sure) await sendRemoveGuest(client, detail, guest.id);
  };

  const addGuest = async (guest: GuestInput) => {
    if (detail.seats_left <= 0) {
      toast({ message: FULL_SENTENCE, tone: 'danger' });
      return;
    }
    await sendAddGuest(client, detail, guest);
  };

  const importFile = async () => {
    if (importing) return;
    // The summary is shown at once, so the file cannot wait in the outbox: it needs a connection now.
    if (!online) {
      toast({ message: OFFLINE_IMPORT_SENTENCE, tone: 'danger' });
      return;
    }
    let picked;
    try {
      picked = await pickDocument({ types: DOCUMENT_TYPES.csv, maxBytes: CSV_MAX_BYTES, tooLargeMessage: 'That file is too large. The limit is 2 MB.' });
    } catch (error) {
      toast({ message: error instanceof Error && error.message ? error.message : "We couldn't open that file. Try again.", tone: 'danger' });
      return;
    }
    if (picked.canceled) return;
    setImporting(true);
    try {
      const result = await uploadParticipants(detail.id, picked);
      setSummary(result);
      // The people changed on the server: every screen that shows them asks again.
      void invalidateForNotice(client, afterWriteKeys(detail.id));
    } catch (error) {
      toast({ message: errorSentence(error as ErrorLike), tone: 'danger' });
    } finally {
      try {
        discardPicked(picked.uri);
      } catch {
        // Already gone.
      }
      setImporting(false);
    }
  };

  const removeButton = (testID: string, name: string, onPress: () => void, disabled = false) => (
    <GlassButton testID={testID} label="Remove" accessibilityLabel={`Remove ${name}`} disabled={disabled} onPress={onPress} />
  );

  return (
    <Screen testID="trip-people-screen" onRefresh={() => query.refetch()} navBar={navBar}>
      {!online || pendingPeople > 0 ? banner : null}

      <Group>
        <Card padded testID="trip-people-seats">
          <SeatsBar trip={detail} showLeft testID="trip-people-seats-bar" />
        </Card>
      </Group>

      <Group>
        <Card>
          <Row
            ref={addRef}
            testID="trip-people-add-staff"
            icon="plus"
            iconTone="teal"
            title="Add staff"
            subtitle={seatsLeftText(detail)}
            accessibilityLabel="Add staff"
            disabled={loading}
            onPress={() => setPicking(true)}
          />
          <Row
            ref={guestRef}
            testID="trip-people-add-guest"
            icon="me"
            iconTone="sky"
            title="Add a guest"
            subtitle="Someone who has no account"
            accessibilityLabel="Add a guest"
            disabled={loading}
            onPress={() => setGuestOpen(true)}
          />
          <Row
            ref={importRef}
            testID="trip-people-import"
            icon="clip"
            iconTone="sand"
            title="Import from a file"
            subtitle={importing ? 'Reading the file…' : online ? 'A CSV with staff IDs in the first column' : 'Needs a connection'}
            accessibilityLabel="Import from a file"
            accessibilityHint={online ? undefined : OFFLINE_IMPORT_SENTENCE}
            disabled={loading || importing}
            onPress={() => void importFile()}
          />
        </Card>
      </Group>

      <Group>
        <Section title="Staff" aside={loading ? undefined : String(detail.staff.length)} testID="trip-people-staff-section">
          {loading ? (
            <SkeletonRow testID="trip-people-loading" count={3} leading="circle" card />
          ) : (
            <ParticipantList
              testID="trip-people-staff"
              // The Group already gives the 16 pt gutter; the list's own margin would inset it twice.
              style={{ marginHorizontal: 0 }}
              people={detail.staff.map((entry) => entry.person)}
              renderTrailing={(person) => removeButton(`trip-people-remove-${person.staff_id}`, person.name, () => void removePerson(person))}
              empty={{ title: 'No staff yet', message: 'Tap Add staff to put people on this trip.' }}
            />
          )}
        </Section>
      </Group>

      {loading ? null : (
        <Group>
          <Section title="Guests" aside={String(detail.third_party.length)} testID="trip-people-guests-section">
            <ParticipantList
              testID="trip-people-guests"
              style={{ marginHorizontal: 0 }}
              people={guests.people}
              renderTrailing={(person) => {
                const guest = guests.map.get(person);
                return removeButton(`trip-people-remove-guest-${guest?.id ?? 'x'}`, person.name, () => void removeGuest(person), !guest || guest.id <= 0);
              }}
              empty={{ title: 'No guests', message: 'Tap Add a guest for someone who has no account.' }}
            />
          </Section>
        </Group>
      )}

      <View style={{ paddingHorizontal: space.gutter + space.xs }}>
        <Text role="caption" tone="muted" testID="trip-people-total" accessibilityLiveRegion="polite">
          {loading ? '' : `${peopleCount(detail.staff.length + detail.third_party.length)} on this trip`}
        </Text>
      </View>

      <StaffPicker
        testID="trip-people-picker"
        visible={picking}
        title="Add staff"
        subtitle="Tap a person to add them. The list stays open for the next one."
        mode="single"
        search={(q, signal) => fetchCandidates(detail.id, q, signal)}
        excludeStaffIds={staffIds}
        opener={addRef}
        onPick={(person) => {
          // StaffPicker closes after a pick; this one stays open so a manager can add the next person.
          pickedRef.current = true;
          void addPerson(person);
        }}
        onClose={() => {
          if (pickedRef.current) {
            pickedRef.current = false;
            return;
          }
          setPicking(false);
        }}
      />

      <GuestSheet visible={guestOpen} opener={guestRef} onAdd={(guest) => void addGuest(guest)} onClose={() => setGuestOpen(false)} />

      <ImportSummarySheet visible={summary !== null} summary={summary} opener={importRef} onClose={() => setSummary(null)} />
    </Screen>
  );
}
