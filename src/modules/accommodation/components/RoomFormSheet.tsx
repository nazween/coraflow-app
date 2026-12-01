import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';

import { isApiError } from '@/lib/api';
import { useIsOnline } from '@/lib/net';
import { Button, Field, Sheet, Stepper, Switch, Text, TextArea, useTheme, type SheetProps } from '@/ui';

import { roomName } from '../format';
import type { WriteResult } from '../hooks';
import {
  CAPACITY_MAX,
  CAPACITY_MIN,
  NOTES_MAX,
  ROOM_NUMBER_MAX,
  roomFormSchema,
  type Room,
  type RoomFormValues,
} from '../schemas';

export interface RoomFormSheetProps {
  visible: boolean;
  /** The room being edited. */
  room: Room | null;
  onClose: () => void;
  /** Saves the changes. Resolves `ok` when the server took them, else with what it refused them with. */
  onSave: (room: Room, values: RoomFormValues) => Promise<WriteResult>;
  busy?: boolean;
  opener?: SheetProps['opener'];
}

/**
 * Edit a room, as the website's edit dialog does: its number, how many beds it has (never fewer than the people in it), notes,
 * and whether it is exempt from the weekly captain rotation (an exempt room has no captain, and saving the exemption clears the
 * captain it has now).
 */
export function RoomFormSheet({ visible, room, onClose, onSave, busy = false, opener }: RoomFormSheetProps) {
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={room ? `Edit ${roomName(room)}` : 'Edit room'}
      subtitle="Number, beds and notes."
      detents={['large']}
      opener={opener}
    >
      {room ? <RoomForm key={room.id} room={room} onClose={onClose} onSave={onSave} busy={busy} /> : null}
    </Sheet>
  );
}

/** The fields of the form a refusal may name. */
const FIELDS = ['room_number', 'capacity', 'notes', 'captain_exempt'] as const;

function RoomForm({ room, onClose, onSave, busy }: { room: Room; onClose: () => void; onSave: RoomFormSheetProps['onSave']; busy: boolean }) {
  const { space } = useTheme();
  const online = useIsOnline();
  const sending = useRef(false);
  const [working, setWorking] = useState(false);
  const { control, handleSubmit, setError } = useForm<RoomFormValues>({
    resolver: zodResolver(roomFormSchema),
    defaultValues: {
      room_number: room.room_number,
      capacity: room.capacity,
      notes: room.notes ?? '',
      captain_exempt: room.captain_exempt,
    },
  });
  // The server refuses fewer beds than people, so the stepper stops there.
  const fewest = Math.max(CAPACITY_MIN, room.occupants.length);

  const save = handleSubmit(async (values) => {
    const result = await onSave(room, values);
    if (result.ok) {
      onClose();
      return;
    }
    // The server's words go under the field they are about (plan 9.6); the toast has said them too, and goes away.
    const { error } = result;
    if (!isApiError(error)) return;
    for (const field of FIELDS) {
      const message = error.fieldError(field);
      if (message) setError(field, { type: 'server', message });
    }
  });

  /** One request at a time: a second press while the first is out sends nothing. */
  const run = async () => {
    if (sending.current) return;
    sending.current = true;
    setWorking(true);
    try {
      await save();
    } finally {
      sending.current = false;
      setWorking(false);
    }
  };

  return (
    <View style={{ gap: space.md }}>
      <Controller
        control={control}
        name="room_number"
        render={({ field, fieldState }) => (
          <Field
            ref={field.ref}
            testID="accommodation-room-number-field"
            label="Room number"
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            maxLength={ROOM_NUMBER_MAX}
            autoCapitalize="characters"
            autoCorrect={false}
          />
        )}
      />
      <Controller
        control={control}
        name="capacity"
        render={({ field, fieldState }) => (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
            <View style={{ flex: 1 }}>
              <Text role="body">Beds in the room</Text>
              {room.occupants.length > 0 ? (
                <Text role="caption" tone="muted">
                  {`At least ${fewest}: ${room.occupants.length === 1 ? 'one person lives' : `${room.occupants.length} people live`} here.`}
                </Text>
              ) : null}
              {fieldState.error?.message ? (
                <Text testID="accommodation-capacity-error" role="caption" tone="danger" accessibilityLiveRegion="polite">
                  {fieldState.error.message}
                </Text>
              ) : null}
            </View>
            <Stepper testID="accommodation-capacity" label="Beds" value={field.value} onChange={field.onChange} min={fewest} max={CAPACITY_MAX} />
          </View>
        )}
      />
      <Controller
        control={control}
        name="notes"
        render={({ field, fieldState }) => (
          <TextArea
            ref={field.ref}
            testID="accommodation-room-notes-field"
            label="Notes (optional)"
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            maxLength={NOTES_MAX}
            minHeight={80}
          />
        )}
      />
      <Controller
        control={control}
        name="captain_exempt"
        render={({ field, fieldState }) => (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
            <View style={{ flex: 1 }}>
              <Text role="body">Exempt from captain rotation</Text>
              <Text role="caption" tone="muted">
                No captain is chosen for this room, and its current captain is cleared.
              </Text>
              {fieldState.error?.message ? (
                <Text role="caption" tone="danger" accessibilityLiveRegion="polite">
                  {fieldState.error.message}
                </Text>
              ) : null}
            </View>
            <Switch
              testID="accommodation-captain-exempt"
              accessibilityLabel="Exempt from captain rotation"
              value={field.value}
              onChange={field.onChange}
            />
          </View>
        )}
      />
      {!online ? (
        <Text role="caption" tone="muted">
          Needs a connection.
        </Text>
      ) : null}
      <Button
        testID="accommodation-room-save"
        label="Save room"
        block
        loading={working}
        loadingLabel="Saving..."
        disabled={!online || busy || working}
        onPress={() => void run()}
      />
    </View>
  );
}
