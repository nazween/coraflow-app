import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch } from 'react-hook-form';

import { useIsOnline } from '@/lib/net';
import { Button, Chip, Field, Sheet, Text, useTheme, type SheetProps } from '@/ui';

import { roomName } from '../format';
import { FLAG_MAX, FLAG_PRESETS, flagFormSchema, type FlagFormValues, type Room } from '../schemas';

export interface FlagSheetProps {
  visible: boolean;
  /** The room being flagged. */
  room: Room | null;
  /** The person closed the sheet, or the flag was saved. */
  onClose: () => void;
  /** Saves the label (null removes the flag). Resolves true when the server took it. */
  onSave: (room: Room, label: string | null) => Promise<boolean>;
  /** Another write is out: the buttons are grey. */
  busy?: boolean;
  opener?: SheetProps['opener'];
}

/**
 * The flag of a room: a short label such as "Needs maintenance", with the website's four quick labels, Save flag and, when the
 * room already has one, Remove flag. A blank label cannot be saved (Remove flag is the way to clear it).
 */
export function FlagSheet({ visible, room, onClose, onSave, busy = false, opener }: FlagSheetProps) {
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={room ? `Flag ${roomName(room)}` : 'Flag room'}
      subtitle="Say what needs doing. The flag shows on the room card."
      detents={['fit']}
      opener={opener}
    >
      {room ? <FlagForm key={room.id} room={room} onClose={onClose} onSave={onSave} busy={busy} /> : null}
    </Sheet>
  );
}

function FlagForm({ room, onClose, onSave, busy }: { room: Room; onClose: () => void; onSave: FlagSheetProps['onSave']; busy: boolean }) {
  const { space } = useTheme();
  const online = useIsOnline();
  const sending = useRef(false);
  const [working, setWorking] = useState(false);
  const { control, setValue, handleSubmit } = useForm<FlagFormValues>({
    resolver: zodResolver(flagFormSchema),
    defaultValues: { flag_label: room.flag_label ?? '' },
  });
  const typed = useWatch({ control, name: 'flag_label' });
  const label = typed.trim();

  const send = async (value: string | null) => {
    if (sending.current) return;
    sending.current = true;
    setWorking(true);
    try {
      if (await onSave(room, value)) onClose();
    } finally {
      sending.current = false;
      setWorking(false);
    }
  };

  /** Save flag: the label goes through the form's schema (trimmed, at most `FLAG_MAX` characters) before it is sent. */
  const save = () => handleSubmit(({ flag_label }) => send(flag_label))();

  const blocked = !online || busy || working;

  return (
    <View style={{ gap: space.md }}>
      <Controller
        control={control}
        name="flag_label"
        render={({ field, fieldState }) => (
          <Field
            ref={field.ref}
            testID="accommodation-flag-field"
            label="Flag"
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            maxLength={FLAG_MAX}
            placeholder="For example: AC broken"
            autoCapitalize="sentences"
            returnKeyType="done"
            onSubmitEditing={() => (label !== '' && !blocked ? void save() : undefined)}
            reserveHint={false}
          />
        )}
      />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {FLAG_PRESETS.map((preset) => (
          <Chip
            key={preset}
            testID={`accommodation-flag-preset-${preset.toLowerCase().replace(/\s+/g, '-')}`}
            label={preset}
            selected={label === preset}
            selectionRole="radio"
            onPress={() => setValue('flag_label', preset, { shouldDirty: true })}
          />
        ))}
      </View>
      {!online ? (
        <Text role="caption" tone="muted">
          Needs a connection.
        </Text>
      ) : null}
      <View style={{ gap: space.sm }}>
        <Button
          testID="accommodation-flag-save"
          label="Save flag"
          block
          loading={working}
          loadingLabel="Saving..."
          disabled={blocked || label === '' || label === room.flag_label}
          onPress={() => void save()}
        />
        {room.flag_label ? (
          <Button testID="accommodation-flag-remove" label="Remove flag" variant="secondary" block disabled={blocked} onPress={() => void send(null)} />
        ) : null}
      </View>
    </View>
  );
}
