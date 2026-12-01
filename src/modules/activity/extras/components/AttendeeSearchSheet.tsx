import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, View } from 'react-native';
import { keepPreviousData } from '@tanstack/react-query';

import { useApiQuery } from '@/lib/query';
import {
  Avatar,
  Card,
  EmptyState,
  ErrorState,
  Pill,
  Row,
  SearchField,
  Sheet,
  SkeletonRow,
  Text,
  haptic,
  useTheme,
  type ErrorLike,
  type SheetProps,
} from '@/ui';

import { ATTENDEE_LIMIT, searchAttendees } from '../api';
import { attendeeSearchKey } from '../keys';
import { attendeeName, type Attendee } from '../types';

/** How long the person stops typing before the search runs. */
export const ATTENDEE_SEARCH_DEBOUNCE_MS = 300;

/** The sentence of an offline phone with nothing cached for what was typed. */
const OFFLINE: ErrorLike = { code: 'network' };

export interface AttendeeSearchSheetProps {
  visible: boolean;
  /** The person closed the sheet (Close, swipe down, scrim, back). Set `visible` to false here. */
  onClose: () => void;
  /** The employees that are on the list already, by employee id: they show as present and cannot be tapped again. */
  markedIds: ReadonlySet<number>;
  /** A person was tapped. The sheet stays open for the next one. */
  onPick: (attendee: Attendee) => void;
  /** The control that opened the sheet: screen reader focus goes back to it when it closes. */
  opener?: SheetProps['opener'];
  testID?: string;
}

/**
 * The sheet behind "Mark someone present": a search field (the search runs 300 ms after the person stops typing) and up to 20 of
 * the resort's employees, by name and e-mail. Tapping a name marks the person and leaves the sheet open for the next one; a person
 * who is on the list shows as "Present". The search is the attendee search of the API, a list of employees, not of staff accounts.
 * A search that was made before is kept for a while in memory (never on the phone), so a repeat works with a weak signal too.
 */
export function AttendeeSearchSheet({ visible, onClose, markedIds, onPick, opener, testID = 'attendee-search' }: AttendeeSearchSheetProps) {
  const { space } = useTheme();
  const [text, setText] = useState('');
  // What the search runs for: the text, once the person has stopped typing.
  const [term, setTerm] = useState('');

  // Closing forgets the text, so the next opening starts clean. (State adjusted while rendering, React's way to reset state.)
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (!visible) {
      setText('');
      setTerm('');
    }
  }

  useEffect(() => {
    if (!visible || text === term) return;
    const timer = setTimeout(() => setTerm(text), ATTENDEE_SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [visible, text, term]);

  const query = useApiQuery<Attendee[], Record<string, unknown>, Attendee[]>(
    attendeeSearchKey(term.trim()),
    async ({ signal }) => ({ data: await searchAttendees(term, signal) }),
    {
      enabled: visible,
      select: (page) => page.data,
      // The rows of the last search stay on screen while the next one runs, so typing does not flash.
      placeholderData: keepPreviousData,
      // Names and e-mail addresses of employees are not written to the phone's storage.
      persist: false,
    },
  );

  const choose = (attendee: Attendee) => {
    if (markedIds.has(attendee.id)) return;
    void haptic('light');
    void AccessibilityInfo.announceForAccessibility(`${attendeeName(attendee)} marked present`);
    onPick(attendee);
  };

  const people = query.data ?? [];
  let body: React.ReactNode;
  if (query.data === undefined && query.isError) {
    body = <ErrorState testID={`${testID}-error`} title="Couldn't search" error={query.error as ErrorLike} onRetry={() => void query.refetch()} retrying={query.isRefetching} />;
  } else if (query.data === undefined && query.fetchStatus === 'paused') {
    body = <ErrorState testID={`${testID}-error`} title="Couldn't search" error={OFFLINE} onRetry={() => void query.refetch()} />;
  } else if (query.data === undefined) {
    body = <SkeletonRow testID={`${testID}-loading`} count={4} leading="circle" />;
  } else if (people.length === 0) {
    body = <EmptyState testID={`${testID}-empty`} icon="search" tone="fill" title="No one found" message="Try a different name or e-mail address." />;
  } else {
    body = (
      <Card testID={`${testID}-results`} separatorInset={72}>
        {people.slice(0, ATTENDEE_LIMIT).map((person) => {
          const marked = markedIds.has(person.id);
          const name = attendeeName(person);
          return (
            <Row
              key={person.id}
              testID={`${testID}-row-${person.id}`}
              separatorInset={72}
              leading={<Avatar name={name} size={44} />}
              title={name}
              subtitle={person.email ?? undefined}
              trailing={marked ? <Pill icon="check" tone="teal" label="Present" /> : undefined}
              chevron={false}
              disabled={marked}
              accessibilityRole="button"
              accessibilityLabel={marked ? `${name}, present` : `Mark ${name} present`}
              onPress={() => choose(person)}
            />
          );
        })}
      </Card>
    );
  }

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Mark someone present"
      subtitle="Tap a name. The list stays open for the next person."
      detents={['large']}
      opener={opener}
    >
      <View testID={testID} style={{ gap: space.md }}>
        <SearchField
          testID={`${testID}-search`}
          value={text}
          onChange={setText}
          placeholder="Search by name or e-mail"
          autoCapitalize="none"
          autoCorrect={false}
        />
        {body}
        {query.data !== undefined && query.data.length >= ATTENDEE_LIMIT ? (
          <Text role="subhead" tone="muted">
            Showing the first 20. Type more to narrow it down.
          </Text>
        ) : null}
      </View>
    </Sheet>
  );
}
