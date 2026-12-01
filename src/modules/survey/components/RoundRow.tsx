import React from 'react';

import { Pill, Row } from '@/ui';

import { answersLabel, linksLabel } from '../format';
import type { Round } from '../schemas';

export interface RoundRowProps {
  round: Round;
  onPress: (round: Round) => void;
}

/** "Started 23 Nov 2026", from the round's ISO date, or nothing when the server sent none. Written by hand, so every phone agrees. */
export function createdLabel(createdAt: string | null): string | null {
  if (!createdAt) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(createdAt);
  if (!match) return null;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const month = months[Number(match[2]) - 1];
  if (!month) return null;
  return `Started ${Number(match[3])} ${month} ${match[1]}`;
}

/**
 * One round: its title, how many answers and department links it has, when it started, and whether it takes answers.
 * The status is a Pill with an icon and a word, never a colour alone. Tapping the row opens the round.
 */
export function RoundRow({ round, onPress }: RoundRowProps) {
  const open = round.status === 'open';
  const started = createdLabel(round.created_at);
  const subtitle = [answersLabel(round.responses_count), linksLabel(round.links_count), started].filter(Boolean).join(' · ');

  return (
    <Row
      testID={`round-row-${round.id}`}
      icon="chart"
      title={round.title || 'Untitled round'}
      subtitle={subtitle}
      trailing={
        <Pill
          testID={`round-status-${round.id}`}
          label={open ? 'Open' : 'Closed'}
          icon={open ? 'check-circle' : 'slash'}
          tone={open ? 'teal' : 'grey'}
        />
      }
      chevron
      onPress={() => onPress(round)}
      accessibilityHint="Opens this round"
    />
  );
}
