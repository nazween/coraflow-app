import React from 'react';
import { View } from 'react-native';

import { NEEDS_CONNECTION_MESSAGE, requireOnline, useIsOnline } from '@/lib/net';
import { Banner, Button, useTheme, toast } from '@/ui';

export interface SaveBarProps {
  /** The words on the Save button, in sentence case: "Save limits". */
  label: string;
  /** Sends the save. It is asked for only while the phone is online. */
  onPress: () => void;
  /** A Cancel button at the left; left out where there is nothing to cancel. */
  onCancel?: () => void;
  cancelLabel?: string;
  /** A save is on its way: both buttons grey out and Save shows its spinner. */
  busy?: boolean;
  /** Nothing has changed yet: Save is grey and says so. */
  nothingToSave?: boolean;
  /** A field above is not right yet: Save is grey and says to fix it first. */
  invalid?: boolean;
  /** The sentence of the server when it refused the save, shown above the buttons, where the save was asked for. */
  error?: string | null;
  testID?: string;
}

export const NOTHING_TO_SAVE_MESSAGE = 'Nothing has changed yet.';
export const FIX_FIELDS_MESSAGE = 'Fix the fields marked above first.';

/**
 * The explicit Save of a settings screen (every write here is online only and behind it), with the sentence of a refusal right
 * above it: the section that sent the write is the one that says why the server sent it back. Offline, Save is grey and a screen
 * reader hears why; a press at the very moment the connection drops says it in a toast instead of sending.
 */
export function SaveBar({
  label,
  onPress,
  onCancel,
  cancelLabel = 'Cancel',
  busy = false,
  nothingToSave = false,
  invalid = false,
  error = null,
  testID = 'fsms-admin-save',
}: SaveBarProps) {
  const { space } = useTheme();
  const online = useIsOnline();
  const dimmed = busy || nothingToSave || invalid || !online;
  const hint = !online ? NEEDS_CONNECTION_MESSAGE : invalid ? FIX_FIELDS_MESSAGE : nothingToSave ? NOTHING_TO_SAVE_MESSAGE : undefined;

  return (
    <View style={{ gap: space.md }} testID={testID}>
      {error ? <Banner tone="danger" icon="alert" title={error} testID={`${testID}-error`} /> : null}
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        {onCancel ? (
          <Button
            testID={`${testID}-cancel`}
            label={cancelLabel}
            variant="secondary"
            size="md"
            style={{ flex: 1 }}
            onPress={onCancel}
            disabled={busy}
          />
        ) : null}
        <Button
          testID={`${testID}-button`}
          label={label}
          variant="primary"
          size="md"
          style={{ flex: 2 }}
          loading={busy}
          loadingLabel="Saving..."
          disabled={dimmed && !busy}
          accessibilityHint={hint}
          onPress={() => requireOnline(onPress, { toast })}
        />
      </View>
    </View>
  );
}
