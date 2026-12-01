import React from 'react';
import { View } from 'react-native';

import { FactsCard, type Fact } from '@/features/workflow';
import { Button, Pill, Sheet, Text, useTheme } from '@/ui';

import { titleOf, whenText } from '../format';
import { isWaiting, type CalendarEntry } from '../types';

export interface EntrySheetProps {
  /** The entry to show. The sheet is open while this is set. */
  entry: CalendarEntry | null;
  onClose: () => void;
  /** The person holds `calendar.manage`. Edit and Delete also need the entry's own `can.manage`, which the server works out. */
  canManage: boolean;
  onEdit: (entry: CalendarEntry) => void;
  onDelete: (entry: CalendarEntry) => void;
  /** The row that opened the sheet, so screen reader focus goes back to it when the sheet closes. */
  opener?: React.RefObject<unknown>;
}

/**
 * The sheet an entry opens: what it is called, when it is, where, its description and, for a manager, who added it. A person who
 * manages the calendar also gets Edit and Delete (CAL-02, CAL-04, CAL-05); everybody else only reads. An entry that was added on
 * this phone and has not been sent yet shows "Waiting to send" and cannot be changed until the server has it.
 */
export function EntrySheet({ entry, onClose, canManage, onEdit, onDelete, opener }: EntrySheetProps) {
  return (
    <Sheet
      visible={entry !== null}
      onClose={onClose}
      title={entry ? titleOf(entry) : undefined}
      subtitle={entry ? whenText(entry) : undefined}
      detents={['fit', 'large']}
      opener={opener}
    >
      {entry ? <EntryBody entry={entry} canManage={canManage} onEdit={onEdit} onDelete={onDelete} /> : null}
    </Sheet>
  );
}

interface BodyProps {
  entry: CalendarEntry;
  canManage: boolean;
  onEdit: (entry: CalendarEntry) => void;
  onDelete: (entry: CalendarEntry) => void;
}

function EntryBody({ entry, canManage, onEdit, onDelete }: BodyProps) {
  const { space } = useTheme();
  const waiting = isWaiting(entry);
  const mayManage = canManage && entry.can.manage && !waiting;

  // No `key` on a fact: FactsCard spreads each fact into a row, and React warns about a key inside a spread. The label is the default key.
  const facts: Fact[] = [];
  if (entry.location) facts.push({ label: 'Where', value: entry.location, icon: 'pin' });
  if (entry.created_by_name) facts.push({ label: 'Added by', value: entry.created_by_name, icon: 'me' });

  return (
    <View testID="calendar-sheet" style={{ gap: space.md, paddingBottom: space.md }}>
      {waiting ? (
        <View style={{ flexDirection: 'row' }}>
          <Pill testID="calendar-sheet-waiting" icon="clock" tone="grey" label="Waiting to send" />
        </View>
      ) : null}
      {facts.length > 0 ? <FactsCard testID="calendar-sheet-facts" facts={facts} style={{ marginHorizontal: 0, marginBottom: 0 }} /> : null}
      {entry.description ? (
        <Text role="body" light testID="calendar-sheet-description">
          {entry.description}
        </Text>
      ) : null}
      {mayManage ? (
        <View testID="calendar-sheet-manage" style={{ gap: space.sm }}>
          <Button testID="calendar-sheet-edit" label="Edit" icon="pencil" variant="secondary" block onPress={() => onEdit(entry)} />
          <Button testID="calendar-sheet-delete" label="Delete" variant="danger" block onPress={() => onDelete(entry)} />
        </View>
      ) : null}
    </View>
  );
}
