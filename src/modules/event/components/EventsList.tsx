import React from 'react';

import { CursorList } from '@/features/workflow';
import type { IconName } from '@/ui';

import { fetchEvents } from '../api';
import { eventRoute, useGo, usePendingChanges } from '../hooks';
import { eventListKey } from '../keys';
import type { EventItem, EventScope } from '../types';
import { EventCard } from './EventCard';

export interface EventsListProps {
  /** Which list: "upcoming" or "history". */
  scope: EventScope;
  /** Above the cards, in every state: the offline note and the link to the other list. */
  header?: React.ReactNode;
  empty: { title: string; message?: string; icon?: IconName };
  errorTitle: string;
  testID: string;
}

/**
 * A cursor-paged list of event cards (EVT-01, EVT-02): the upcoming events and the past ones are the same list with another
 * scope. Every card opens the event; a card with a join or a leave still on its way says "Waiting to send".
 */
export function EventsList({ scope, header, empty, errorTitle, testID }: EventsListProps) {
  const go = useGo();
  const pending = usePendingChanges();

  return (
    <CursorList<EventItem>
      testID={testID}
      queryKey={eventListKey(scope)}
      fetchPage={(cursor, signal) => fetchEvents(scope, cursor, signal)}
      renderItem={({ item }) => <EventCard event={item} pending={pending.get(item.id)} onPress={() => go(eventRoute(item.id))} />}
      keyExtractor={(event) => String(event.id)}
      skeletonLeading="square"
      empty={empty}
      errorTitle={errorTitle}
      header={header}
    />
  );
}
