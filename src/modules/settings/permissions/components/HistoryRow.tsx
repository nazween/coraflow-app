import React from 'react';

import { formatDateTime } from '@/lib/format';
import { Row } from '@/ui';

import { changeText, sourceLabel, type HistoryEntry } from '../schemas';

/** Who made the change, where it came from and when: the second line of a history row. */
export function historyLine(entry: HistoryEntry): string {
  const who = entry.changed_by?.name.trim() ? entry.changed_by.name.trim() : 'Someone';
  const when = formatDateTime(entry.created_at, { year: 'auto' });
  return [who, sourceLabel(entry), when].filter((part) => part !== '').join(' · ');
}

/**
 * One line of a person's history: what changed ("Feed posting"), from what to what ("Off → On", on the right), and under it
 * who changed it, where from (one person, several people, a filter, a template) and when, in Maldives time.
 */
export function HistoryRow({ entry, testID = `history-row-${entry.id}` }: { entry: HistoryEntry; testID?: string }) {
  const change = changeText(entry);
  const what = entry.permission_label.trim() !== '' ? entry.permission_label : entry.permission;
  return (
    <Row
      testID={testID}
      title={what}
      value={change}
      subtitle={historyLine(entry)}
      accessibilityLabel={`${what}, ${change.replace('→', 'to')}. ${historyLine(entry)}`}
      separatorInset={16}
    />
  );
}
