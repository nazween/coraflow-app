import React from 'react';
import { View } from 'react-native';

import { Banner, Button, Pill, Text, useTheme } from '@/ui';

import { REFUSED_FALLBACK, type QueuedLine } from '../../outbox';
import type { FormDef, FsmsTile, StaffMember } from '../../schemas';
import { queuedLineWords } from '../format';
import { FIX_LABEL, WAITING_LABEL } from './TileGrid';

/** What a refused line says where a waiting one says "Waiting to send". */
export const REFUSED_LABEL = 'Not saved';

export interface QueuedLineRowProps {
  line: QueuedLine;
  /** The line's form and tile: they say what the line holds. */
  form: FormDef;
  tile: Pick<FsmsTile, 'has_display'>;
  /** The team of the outlet, to name the team member a line is about. */
  staff: readonly StaffMember[];
  /** The sentence the server gave for a refused line. */
  refusal: (entryId: string) => string | null;
  /** Offers "Fix and send again" (the person may fill the form in). */
  onFix?: (line: QueuedLine) => void;
  /** Throws the refused line away (the screen asks first). */
  onDismiss: (line: QueuedLine) => void;
  testID?: string;
}

/**
 * A line of a record that is still on the phone: waiting to be sent, or refused by the server. The server has not judged it yet, so
 * it has no flag and no summary: the row says what it holds and where it stands. It tells the person who has just saved it that the
 * line is safe and on its way, so it is not entered a second time.
 */
export function QueuedLineRow({ line, form, tile, staff, refusal, onFix, onDismiss, testID = `fsms-queued-${line.entry.id}` }: QueuedLineRowProps) {
  const { space } = useTheme();
  const words = queuedLineWords(form, tile, line.body.data, staff);
  return (
    <View testID={testID} style={{ gap: space.sm, padding: space.lg }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
        <Pill
          testID={`${testID}-status`}
          label={line.refused ? REFUSED_LABEL : WAITING_LABEL}
          icon={line.refused ? 'alert' : 'clock'}
          tone={line.refused ? 'danger' : 'sky'}
        />
      </View>
      {words.map((word, index) => (
        <Text key={`${index}-${word}`} role="subhead" tone="text" tabular testID={`${testID}-word-${index}`}>
          {word}
        </Text>
      ))}
      {line.refused ? (
        <>
          <Banner testID={`${testID}-refused`} tone="danger" icon="alert" title={refusal(line.entry.id) ?? REFUSED_FALLBACK} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {onFix ? <Button testID={`${testID}-fix`} label={FIX_LABEL} size="sm" variant="secondary" onPress={() => onFix(line)} /> : null}
            <Button testID={`${testID}-dismiss`} label="Dismiss" size="sm" variant="tinted" onPress={() => onDismiss(line)} />
          </View>
        </>
      ) : (
        <Text role="caption" tone="muted">
          Still on this phone. It is sent as soon as there is a connection.
        </Text>
      )}
    </View>
  );
}
