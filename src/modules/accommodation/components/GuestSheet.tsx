import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';

import { isApiError } from '@/lib/api';
import { useIsOnline } from '@/lib/net';
import { Button, Field, Sheet, Text, useTheme, type SheetProps } from '@/ui';

import { roomName } from '../format';
import type { WriteResult } from '../hooks';
import { GUEST_NAME_MAX, guestFormSchema, type GuestFormValues, type Room } from '../schemas';

export interface GuestSheetProps {
  visible: boolean;
  room: Room | null;
  onClose: () => void;
  /** Adds the guest. Resolves `ok` when the server took it, else with what it refused it with. */
  onAdd: (room: Room, name: string) => Promise<WriteResult>;
  busy?: boolean;
  opener?: SheetProps['opener'];
}

/** An external guest (a third-party worker with no CoraFlow account) by name. They are not told, and they are never captain. */
export function GuestSheet({ visible, room, onClose, onAdd, busy = false, opener }: GuestSheetProps) {
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={room ? `Add a guest to ${roomName(room)}` : 'Add a guest'}
      subtitle="For third-party staff who have no CoraFlow account."
      detents={['fit']}
      opener={opener}
    >
      {room ? <GuestForm key={room.id} room={room} onClose={onClose} onAdd={onAdd} busy={busy} /> : null}
    </Sheet>
  );
}

function GuestForm({ room, onClose, onAdd, busy }: { room: Room; onClose: () => void; onAdd: GuestSheetProps['onAdd']; busy: boolean }) {
  const { space } = useTheme();
  const online = useIsOnline();
  const sending = useRef(false);
  const [working, setWorking] = useState(false);
  const { control, handleSubmit, setError } = useForm<GuestFormValues>({
    resolver: zodResolver(guestFormSchema),
    defaultValues: { guest_name: '' },
  });

  const save = handleSubmit(async ({ guest_name }) => {
    const result = await onAdd(room, guest_name);
    if (result.ok) {
      onClose();
      return;
    }
    // The server's words go under the name (plan 9.6); the toast has said them too, and goes away.
    const message = isApiError(result.error) ? result.error.fieldError('guest_name') : undefined;
    if (message) setError('guest_name', { type: 'server', message });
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
        name="guest_name"
        render={({ field, fieldState }) => (
          <Field
            ref={field.ref}
            testID="accommodation-guest-field"
            label="Guest name"
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            maxLength={GUEST_NAME_MAX}
            autoCapitalize="words"
            autoCorrect={false}
            returnKeyType="done"
            onSubmitEditing={() => void run()}
          />
        )}
      />
      {!online ? (
        <Text role="caption" tone="muted">
          Needs a connection.
        </Text>
      ) : null}
      <Button
        testID="accommodation-guest-save"
        label="Add guest"
        block
        loading={working}
        loadingLabel="Adding..."
        disabled={!online || busy || working}
        onPress={() => void run()}
      />
    </View>
  );
}
