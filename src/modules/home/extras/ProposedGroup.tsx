import React from 'react';

import { Group, Section, Text, Widget, WidgetGrid, useTheme } from '@/ui';

import { cardLook, routeOf } from '../api';
import type { HomeCard } from '../types';

export const PROPOSED_NOTE = "The web dashboard doesn't show these numbers yet.";

export interface ProposedGroupProps {
  /** The server's title: "Proposed — not on the web today". */
  title: string;
  /** The proposed cards whose module is installed. Nothing is drawn for an empty list. */
  cards: readonly HomeCard[];
  /** The name of the screen a card opens, for the screen reader ("Opens Housekeeping"). */
  opensLabel: (module: string) => string | undefined;
  onOpen: (card: HomeCard) => void;
  /** Called for a card that could not load: its own retry. */
  onRetry: (card: HomeCard) => void;
}

/**
 * The proposed count cards (wave A plan D12, owner decision (a)): numbers the web dashboard does not show today, kept out of the
 * main grid. Their own group under the server's title, in two columns, in the quieter dashed variant of `Widget` (no fill,
 * smaller numbers). A screen reader hears "Proposed, not on the web today." first on every card, so the quieter look is never the
 * only signal. A card that could not load shows the same en dash and "Couldn't load · tap to retry" as the main grid, and a tap
 * asks for that one card again.
 */
export function ProposedGroup({ title, cards, opensLabel, onOpen, onRetry }: ProposedGroupProps) {
  const { space } = useTheme();
  if (cards.length === 0) return null;

  return (
    <Group testID="home-proposed">
      <Section title={title} variant="small">
        <Text role="caption" tone="muted" style={{ marginHorizontal: space.xs, marginBottom: space.sm }}>
          {PROPOSED_NOTE}
        </Text>
        <WidgetGrid>
          {cards.map((card) => {
            const failed = card.state === 'error';
            const openable = routeOf(card.route) !== null;
            const look = cardLook(card);
            return (
              <Widget
                key={card.id}
                testID={`home-proposed-card-${card.id}`}
                proposed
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
