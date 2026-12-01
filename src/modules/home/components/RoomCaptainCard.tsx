import React from 'react';

import { formatDate } from '@/lib/format';
import { Avatar, Card, Group, IconCircle, Row, Section } from '@/ui';

import type { RoomCaptain } from '../types';

export const ROOM_CAPTAIN_TITLE = 'Room Captain of the Week';
export const CAPTAIN_WORD = 'Captain';
export const ROOMMATE_WORD = 'Roommate';

/** "Mon 16 Nov to Sun 22 Nov", or '' when the server's dates do not read. */
export function weekLabel(week: RoomCaptain['week']): string {
  const from = formatDate(week.from, { year: 'never', weekday: true });
  const to = formatDate(week.to, { year: 'never', weekday: true });
  if (from === '' || to === '') return '';
  return `${from} to ${to}`;
}

/** "Room B-214 · Block B": the room, and its block when it has one. */
export function roomTitle(card: RoomCaptain): string {
  return card.block === null ? `Room ${card.room_number}` : `Room ${card.room_number} · Block ${card.block}`;
}

export interface RoomCaptainCardProps {
  card: RoomCaptain;
  /** Opens the room screen. Left out when that module is not installed: the card still shows, but is not a button. */
  onOpen?: () => void;
}

/**
 * The "Room Captain of the Week" card (HOME-05): the room, its block, the week, and everyone in the room with the word
 * "Captain" or "Roommate" beside the name (never colour alone). Names only, as the website's card. The person's own row
 * says "(you)".
 */
export function RoomCaptainCard({ card, onOpen }: RoomCaptainCardProps) {
  const week = weekLabel(card.week);
  const title = roomTitle(card);

  return (
    <Group testID="home-room-captain">
      <Section title={ROOM_CAPTAIN_TITLE}>
        <Card>
          <Row
            testID="room-captain-header"
            leading={<IconCircle icon="bed" tone="sky" />}
            title={title}
            subtitle={week === '' ? undefined : week}
            chevron={onOpen !== undefined}
            onPress={onOpen}
            accessibilityLabel={week === '' ? title : `${title}, ${week}`}
          />
          {card.mates.map((mate, index) => (
            <Row
              key={`${index}-${mate.name}`}
              testID="room-mate"
              separatorInset={72}
              leading={<Avatar name={mate.name} />}
              title={mate.is_you ? `${mate.name} (you)` : mate.name}
              value={mate.is_captain ? CAPTAIN_WORD : ROOMMATE_WORD}
              chevron={false}
            />
          ))}
        </Card>
      </Section>
    </Group>
  );
}
