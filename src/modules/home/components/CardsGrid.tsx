import React from 'react';

import { Group, Section, Widget, WidgetGrid } from '@/ui';

import { cardLook, routeOf } from '../api';
import type { HomeCard } from '../types';

export interface CardsGridProps {
  /** The server's title: "Resort today", "Your day". */
  title: string;
  /** "as of 09:41": when the numbers were computed. Left out when the server did not say. */
  asOf?: string;
  /** The cards whose module is installed. */
  cards: readonly HomeCard[];
  /** The name of the screen a card opens, for the screen reader ("Opens Employees"). */
  opensLabel: (module: string) => string | undefined;
  onOpen: (card: HomeCard) => void;
  /** Called for a card that could not load: the card's own retry, or a refresh of the screen. */
  onRetry: (card: HomeCard) => void;
}

/**
 * The count cards: two columns of `Widget`s under the server's title, with "as of HH:MM" beside it. A number counts up in
 * 500 ms (final value at once under Reduce Motion) and is read once, as its final value, by a screen reader. A card whose
 * number could not be computed shows an en dash and "Couldn't load", and pressing it asks for it again. A zero stays, with
 * its caption: "no departures today" is information. At the largest text sizes the grid falls to one column.
 */
export function CardsGrid({ title, asOf, cards, opensLabel, onOpen, onRetry }: CardsGridProps) {
  if (cards.length === 0) return null;

  return (
    <Group testID="home-cards">
      <Section title={title} aside={asOf}>
        <WidgetGrid>
          {cards.map((card) => {
            const failed = card.state === 'error';
            const openable = routeOf(card.route) !== null;
            const look = cardLook(card);
            return (
              <Widget
                key={card.id}
                testID={`home-card-${card.id}`}
                icon={card.icon}
                label={card.label}
                value={look.value}
                formatValue={look.formatValue}
                unit={look.unit}
                spokenValue={look.spokenValue}
                caption={card.caption === '' ? undefined : card.caption}
                progress={card.progress ?? undefined}
                attention={card.tone === 'warn'}
                state={card.state === 'ok' ? 'ready' : card.state}
                opens={opensLabel(card.module)}
                onPress={failed ? () => onRetry(card) : openable ? () => onOpen(card) : undefined}
              />
            );
          })}
        </WidgetGrid>
      </Section>
    </Group>
  );
}
