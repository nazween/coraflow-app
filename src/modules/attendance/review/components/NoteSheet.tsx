/**
 * The note for send back or return for correction. At most 500 characters, and empty is refused here, before confirm.
 */
import React, { useRef, useState } from 'react';
import { View } from 'react-native';

import { Button, Sheet, Text, TextArea, useTheme, type SheetProps } from '@/ui';

import { NOTE_MAX, noteProblem, noteToSend } from '../api';

type OpenerRef = NonNullable<SheetProps['opener']>;

export interface NoteSheetProps {
  visible: boolean;
  /** Send back, or HR returning an approved sheet. */
  kind: 'send_back' | 'return';
  busy: boolean;
  /** The server's sentence, when the note was refused. */
  error: string | null;
  opener?: OpenerRef;
  onClose: () => void;
  /** `asker` is this sheet's submit button, for the confirmation to give focus back to. */
  onSubmit: (note: string, asker: OpenerRef) => void;
}

export function NoteSheet({ visible, kind, busy, error, opener, onClose, onSubmit }: NoteSheetProps) {
  const { space } = useTheme();
  const [note, setNote] = useState('');
  const submitRef = useRef<View>(null);
  const [local, setLocal] = useState<string | null>(null);
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (!visible) {
      setNote('');
      setLocal(null);
    }
  }
  const returning = kind === 'return';
  const shown = local ?? error;

  const submit = () => {
    if (busy) return;
    const problem = noteProblem(note);
    if (problem) {
      setLocal(problem);
      return;
    }
    setLocal(null);
    onSubmit(noteToSend(note), submitRef);
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={returning ? 'Return for correction' : 'Send back'}
      subtitle={
        returning
          ? 'The sheet becomes a draft and the HOD signature is removed.'
          : 'The staff member sees your note on the sheet.'
      }
      detents={['large']}
      initialDetent="large"
      dismissible={!busy}
      opener={opener}
    >
      <View testID="attendance-review-note" style={{ gap: space.lg }}>
        <Text role="subhead" tone="muted">
          {returning
            ? 'An HOD has to sign the sheet again after the staff member corrects it.'
            : 'Say what needs to change. The sheet goes back as a draft.'}
        </Text>
        <TextArea
          testID="attendance-review-note-field"
          label="Note for the staff member"
          value={note}
          onChange={(value) => {
            setNote(value);
            setLocal(null);
          }}
          maxLength={NOTE_MAX}
          hint="Up to 500 characters."
          error={shown ?? undefined}
        />
        <Button
          ref={submitRef}
          testID="attendance-review-note-submit"
          label={returning ? 'Return for correction' : 'Send back'}
          icon="undo"
          block
          loading={busy}
          loadingLabel={returning ? 'Returning' : 'Sending back'}
          onPress={submit}
        />
      </View>
    </Sheet>
  );
}
