import React from 'react';
import { View } from 'react-native';

import { Button, Text, useTheme } from '@/ui';

export interface PictureActionsProps {
  testID: string;
  /** The kinds and size the server takes, said before the person chooses ("JPG, PNG or WebP, up to 4 MB."). */
  hint: string;
  pickLabel: string;
  /** Left out when there is nothing to remove. */
  removeLabel?: string;
  /** A request is out: the picture button shows its spinner. */
  busy?: boolean;
  /** No connection, or the picks are locked. */
  disabled?: boolean;
  onPick: () => void;
  onRemove?: () => void;
}

/** Choose a picture, and remove the current one: the two buttons under a logo or the trophy, with the size limit above them. */
export function PictureActions({ testID, hint, pickLabel, removeLabel, busy = false, disabled = false, onPick, onRemove }: PictureActionsProps) {
  const { space } = useTheme();
  return (
    <View testID={testID} style={{ gap: space.sm }}>
      <Text role="caption" tone="muted" testID={`${testID}-hint`}>
        {hint}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button testID={`${testID}-pick`} label={pickLabel} variant="tinted" size="sm" icon="camera" loading={busy} disabled={disabled || busy} onPress={onPick} />
        {removeLabel && onRemove ? (
          <Button testID={`${testID}-remove`} label={removeLabel} variant="secondary" size="sm" disabled={disabled || busy} onPress={onRemove} />
        ) : null}
      </View>
    </View>
  );
}
