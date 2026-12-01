import React from 'react';
import { View } from 'react-native';

import { formatDay } from '@/features/datetime';
import { Banner, Button, Pill, Text, useTheme } from '@/ui';

import type { FsmsEntry } from '../../schemas';
import { clock } from '../dates';
import { flagLook } from '../status';

export interface EntryLineProps {
  entry: FsmsEntry;
  /** The day of the record (`Y-m-d`). A line entered on another day says which day it was entered on, as the website does. */
  recordDate?: string | null;
  /** Offers Change (the person may fill the form in and the record is not locked). */
  onChange?: (entry: FsmsEntry) => void;
  /** Offers Delete (an FSMS admin, or the author; the server also keeps the author to 15 minutes). */
  onDelete?: (entry: FsmsEntry) => void;
  testID?: string;
}

/**
 * One line of a record: its flag as an icon and a word, what it says (the server's one-line summary), who took it and when, a note
 * when it was entered late or changed, the corrective action, and the buttons the person may use on it.
 */
export function EntryLine({ entry, recordDate = null, onChange, onDelete, testID = `fsms-line-${entry.id}` }: EntryLineProps) {
  const { space } = useTheme();
  const look = flagLook(entry.flag);
  const otherDay = recordDate !== null && entry.entered_on !== '' && entry.entered_on !== recordDate ? formatDay(entry.entered_on) : '';
  const entered = entry.entered_at ? `entered ${entry.entered_at}${otherDay ? ` on ${otherDay}` : ''}` : otherDay ? `entered on ${otherDay}` : null;
  const meta = [entry.by, entry.check_time ? `done at ${clock(entry.check_time)}` : null, entered]
    .filter((part): part is string => typeof part === 'string' && part !== '')
    .join(' · ');

  return (
    <View testID={testID} style={{ gap: space.sm, padding: space.lg }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
        <Pill testID={`${testID}-flag`} label={look.label} icon={look.icon} tone={look.tone} />
        {entry.is_late ? <Pill testID={`${testID}-late`} label="Entered late" icon="clock" tone="coral" /> : null}
      </View>
      {entry.summary ? (
        <Text role="callout" tone="text" tabular testID={`${testID}-summary`}>
          {entry.summary}
        </Text>
      ) : null}
      <Text role="subhead" tone="muted">
        {meta}
      </Text>
      {entry.edited ? (
        <Text role="caption" tone="muted">
          {entry.edited_by ? `Changed by ${entry.edited_by}` : 'Changed after it was entered'}
        </Text>
      ) : null}
      {entry.corrective_action ? <Banner tone="warn" icon="alert" title="Corrective action" message={entry.corrective_action} /> : null}
      {onChange || onDelete ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {onChange ? <Button testID={`${testID}-change`} label="Change" accessibilityLabel={`Change the line ${entry.summary || entry.check_time || entry.id}`} icon="pencil" size="sm" variant="secondary" onPress={() => onChange(entry)} /> : null}
          {onDelete ? <Button testID={`${testID}-delete`} label="Delete entry" accessibilityLabel={`Delete the line ${entry.summary || entry.check_time || entry.id}`} icon="x" size="sm" variant="tinted" onPress={() => onDelete(entry)} /> : null}
        </View>
      ) : null}
    </View>
  );
}
