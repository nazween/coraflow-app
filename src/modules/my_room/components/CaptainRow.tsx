import React from 'react';

import { Card, IconCircle, Pill, Row, type IconName } from '@/ui';

import { CAPTAIN_WORD, captainDutyLine, captainTitle } from '../format';
import type { RoomCaptain } from '../types';

/**
 * The icon of the captain. The icon set (the mockup's sprite) has no crown, which the website uses, so the nearest one stands in:
 * the award of the week.
 */
export const CAPTAIN_ICON: IconName = 'trophy';

export interface CaptainRowProps {
  /** This week's captain, or null for a room that has none (a room of one or two beds): nothing is drawn then. */
  captain: RoomCaptain | null;
  /** The clock in epoch milliseconds, which fixes the week. Default: the real clock. */
  now?: number;
}

/**
 * This week's captain: one row with the badge (an icon and the word "Captain"). It says "You are this week's captain" when the
 * person is the captain, and names anybody else; under it, what the captain does and the week, Monday to Sunday. The row is plain
 * content (nothing opens) and reads as its two lines. A room without a captain has no such block at all, as on the website.
 *
 * The badge is the plain label of the kit (lagoon), not a warning colour: in this design coral means "needs a look", and the
 * captain is simply who is responsible this week.
 */
export function CaptainRow({ captain, now }: CaptainRowProps) {
  if (captain === null) return null;

  return (
    <Card>
      <Row
        testID="my-room-captain"
        leading={<IconCircle icon={CAPTAIN_ICON} tone="fill" />}
        title={captainTitle(captain)}
        subtitle={captainDutyLine(now)}
        trailing={<Pill tone="lagoon" icon={CAPTAIN_ICON} label={CAPTAIN_WORD} />}
        chevron={false}
      />
    </Card>
  );
}
