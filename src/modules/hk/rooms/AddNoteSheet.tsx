import React, { useState } from 'react';
import { View } from 'react-native';

import { Button, Sheet, Text, TextArea, useTheme, type SheetProps } from '@/ui';

import type { NoteResult } from './hooks';

/** The most a note may hold: the portal's own limit. */
export const NOTE_MAX_LENGTH = 300;

export const NOTE_HINT = 'A note stays with the guest until check-out and is shared with the TV board. Please do not write guest names.';

export interface AddNoteSheetProps {
  visible: boolean;
  roomNo: string;
  onClose: () => void;
  /** Sends the note. The sheet closes when it answers `ok`; a refusal is shown under the field in the server's words. */
  onSubmit: (text: string) => Promise<NoteResult>;
  /** The words to start with: a refused note that is being edited. */
  initialText?: string;
  opener?: SheetProps['opener'];
  testID?: string;
}

/**
 * "Add note": a sheet with one text field (at most 300 characters) and the button. The field keeps the words and shows the server's
 * sentence when the note is refused, for instance for the guest-name rule ("Notes must not contain guest names. Describe the request
 * instead."), so the person can change them and try again.
 */
export function AddNoteSheet({ visible, roomNo, onClose, onSubmit, initialText = '', opener, testID = 'hk-add-note' }: AddNoteSheetProps) {
  const { space } = useTheme();
  const [text, setText] = useState(initialText);
  const [error, setError] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  // A sheet that opens again starts with its own words (or none): state adjusted while rendering, React's way to reset it.
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setText(initialText);
      setError(undefined);
      setBusy(false);
    }
  }

  const trimmed = text.trim();

  const submit = async () => {
    if (trimmed === '' || busy) return;
    setBusy(true);
    setError(undefined);
    const result = await onSubmit(trimmed);
    setBusy(false);
    if (result.ok) {
      setText('');
      onClose();
    } else {
      setError(result.message);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={`Note for room ${roomNo}`} subtitle="Shared with the TV board." opener={opener} detents={['fit', 'large']}>
      <View testID={testID} style={{ gap: space.md, paddingBottom: space.sm }}>
        <TextArea
          testID={`${testID}-field`}
          label="Note"
          accessibilityLabel="New note for this room"
          placeholder="Add a note (no guest names)"
          value={text}
          onChange={(value) => {
            setText(value.slice(0, NOTE_MAX_LENGTH));
            if (error) setError(undefined);
          }}
          maxLength={NOTE_MAX_LENGTH}
          error={error}
          hint={error ? undefined : NOTE_HINT}
          minHeight={96}
        />
        <Text role="caption" tone="muted" tabular accessibilityLabel={`${text.length} of ${NOTE_MAX_LENGTH} characters`}>
          {text.length} / {NOTE_MAX_LENGTH}
        </Text>
        <Button testID={`${testID}-submit`} label="Add note" icon="plus" block disabled={trimmed === ''} loading={busy} onPress={() => void submit()} />
      </View>
    </Sheet>
  );
}
