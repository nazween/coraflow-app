import React, { useRef, useState } from 'react';
import { View } from 'react-native';

import { Button, Pill, Text, useTheme } from '@/ui';

import { dismissRejection, useRejections, type Rejection } from '../rejections';
import type { Note, Room } from '../schemas';
import { AddNoteSheet } from './AddNoteSheet';
import { useRoomNotes, type NoteResult } from './hooks';

export interface NotesThreadProps {
  room: Room;
  /** When the rooms answer was last read: the notes answer wins only when it is newer. */
  roomsUpdatedAt: number;
  onAddNote: (text: string) => Promise<NoteResult>;
  testID?: string;
}

const NO_NOTES = 'No notes for this room yet. A note stays with the guest until check-out and is shared with the TV board.';

function noteMeta(note: Note): string {
  const when = note.time ? `${note.day ? `${note.day} ` : ''}${note.time}` : '';
  return when ? `${note.authorName} · ${when}` : note.authorName;
}

function NoteRow({ note }: { note: Note }) {
  const { space, color, radius } = useTheme();
  return (
    <View
      testID={`hk-note-${note.id}`}
      accessible
      accessibilityLabel={`${noteMeta(note)}. ${note.movedFrom ? `Moved from ${note.movedFrom}. ` : ''}${note.pending ? 'Waiting to be sent. ' : ''}${note.body}`}
      style={{ gap: space.xs, backgroundColor: color.fill, borderRadius: radius.field, paddingHorizontal: space.md, paddingVertical: space.sm }}
    >
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
        <Text role="subhead" tone="lagoon">
          {noteMeta(note)}
        </Text>
        {note.movedFrom ? <Pill label={`Moved from ${note.movedFrom}`} icon="arrow-r" tone="teal" /> : null}
        {note.pending ? <Pill label="Waiting to be sent" icon="clock" tone="sky" /> : null}
      </View>
      <Text role="subhead">{note.body}</Text>
    </View>
  );
}

function RefusedNote({ rejection, onEdit }: { rejection: Rejection; onEdit: (rejection: Rejection) => void }) {
  const { space, color, radius } = useTheme();
  return (
    <View
      testID={`hk-note-refused-${rejection.id}`}
      style={{ gap: space.sm, backgroundColor: color.dangerTint, borderRadius: radius.field, paddingHorizontal: space.md, paddingVertical: space.sm }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Pill label="Note not added" icon="alert" tone="danger" />
      </View>
      <Text role="subhead" tone="danger" accessibilityRole="alert">
        {rejection.message}
      </Text>
      {rejection.text ? <Text role="subhead">{rejection.text}</Text> : null}
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Button size="sm" variant="secondary" label="Edit note" onPress={() => onEdit(rejection)} />
        <Button size="sm" variant="secondary" label="Dismiss" accessibilityLabel="Dismiss refused note" onPress={() => dismissRejection(rejection.id)} />
      </View>
    </View>
  );
}

/**
 * The notes thread of an open card: the notes of the room for the board day (the TV box shares them, so a note written on the TV board
 * shows here within a minute), the ones waiting on the phone ("Waiting to be sent"), and a note the portal refused with its sentence.
 * "Add note" opens the sheet. Notes cannot be deleted or changed here: corrections are made on the TV board.
 */
export function NotesThread({ room, roomsUpdatedAt, onAddNote, testID = 'hk-notes' }: NotesThreadProps) {
  const { space } = useTheme();
  const { notes } = useRoomNotes(room, roomsUpdatedAt);
  const refused = useRejections({ room_no: room.room_no, kinds: ['note.add'] });
  const [sheetOpen, setSheetOpen] = useState(false);
  const [initialText, setInitialText] = useState('');
  const opener = useRef<View>(null);

  const open = (text: string) => {
    setInitialText(text);
    setSheetOpen(true);
  };

  return (
    <View testID={testID} style={{ gap: space.sm }}>
      <Text role="callout" tone="lagoon" accessibilityRole="header">
        {notes.length > 0 ? `Notes (${notes.length})` : 'Notes'}
      </Text>
      {notes.length === 0 && refused.length === 0 ? (
        <Text role="caption" tone="muted">
          {NO_NOTES}
        </Text>
      ) : null}
      {notes.map((note) => (
        <NoteRow key={note.id} note={note} />
      ))}
      {refused.map((rejection) => (
        <RefusedNote
          key={rejection.id}
          rejection={rejection}
          onEdit={(item) => {
            dismissRejection(item.id);
            open(item.text ?? '');
          }}
        />
      ))}
      <View ref={opener} collapsable={false}>
        <Button testID={`${testID}-add`} size="sm" variant="secondary" icon="plus" label="Add note" onPress={() => open('')} />
      </View>
      <AddNoteSheet
        visible={sheetOpen}
        roomNo={room.room_no}
        initialText={initialText}
        opener={opener}
        onClose={() => setSheetOpen(false)}
        onSubmit={onAddNote}
      />
    </View>
  );
}
