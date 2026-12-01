import React from 'react';

import { Card, Row } from '@/ui';

import { peopleMentions, type BatchSummary } from '../schemas';

export interface BatchRowProps {
  batch: BatchSummary;
  /** No card of its own: the row sits in a card the caller draws (the recent batches under the log form). */
  bare?: boolean;
  onPress: (batch: BatchSummary) => void;
  testID?: string;
}

/**
 * The second line of a batch: its period label, and who logged it. A batch without a label shows only who logged it,
 * because its month is already the row's title.
 */
export function batchSubtitle(batch: BatchSummary): string {
  const author = batch.created_by ? `Logged by ${batch.created_by.name}` : 'Logged by Unknown';
  return batch.period_label ? `${batch.period_label} · ${author}` : author;
}

/**
 * One batch in a list: the month it is for, its period and who logged it, and how many people and mentions it holds.
 * The whole row is the button that opens the batch. In a list of its own the row sits on a card; `bare` leaves the
 * card to the caller.
 */
export const BatchRow = React.memo(function BatchRow({ batch, bare = false, onPress, testID }: BatchRowProps) {
  const row = (
    <Row
      testID={testID}
      icon="starbubble"
      iconTone="sand"
      title={batch.month_label}
      subtitle={batchSubtitle(batch)}
      value={peopleMentions(batch.entries_count, batch.total_mentions)}
      accessibilityHint="Opens the batch"
      onPress={() => onPress(batch)}
    />
  );
  return bare ? row : <Card>{row}</Card>;
});
