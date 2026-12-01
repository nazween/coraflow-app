import React, { useState } from 'react';
import { View } from 'react-native';

import { PressableScale, Switch, Text, haptic, toast, useTheme } from '@/ui';

import { writeFailureMessage } from '../api';
import type { FlagInfo } from '../schemas';

import { SavedTick, useSaveStatus } from './SavedTick';

/** The padding of a list row: the kit's own numbers (the mockup's ".row": 10 above and below, 16 before, 14 after). */
const PAD_V = 10;
const PAD_END = 14;

export interface FlagSwitchRowProps {
  flag: FlagInfo;
  /** The value the data holds now (from the cache). */
  value: boolean;
  /** Offline, or someone else's save is running: the row is grey and ignores taps. */
  disabled?: boolean;
  /**
   * Saves the new value: resolve when the server accepted it, throw when it did not. The switch moves at once, a spinner
   * shows while the request is out and then the "Saved" tick. When the save fails the switch springs back to `value` with an
   * error haptic and a toast: the server's own sentence for a refusal (403, 422), or "Couldn't save. Check your connection."
   */
  onSave: (next: boolean) => Promise<unknown>;
  testID?: string;
}

/**
 * One of the 18 permission flags as a list row that is a switch (the mockup's `button.row[role=switch]`): the whole row is the
 * control, the label is the flag's name and the description is its hint. Saves as it is flipped, with a boolean. At least
 * 58 pt high, and taller as the text grows.
 */
export function FlagSwitchRow({ flag, value, disabled = false, onSave, testID = `flag-row-${flag.key}` }: FlagSwitchRowProps) {
  const { space } = useTheme();
  const [wanted, setWanted] = useState<boolean | null>(null);
  const save = useSaveStatus();
  const busy = save.status === 'saving';
  const shown = wanted ?? value;

  const flip = async () => {
    const next = !shown;
    setWanted(next);
    const result = await save.run(() => onSave(next));
    if (!save.isMounted()) return;
    setWanted(null);
    if (!result.ok) {
      haptic('error');
      toast({ message: writeFailureMessage(result.error), tone: 'danger' });
    }
  };

  return (
    <PressableScale
      testID={testID}
      accessibilityRole="switch"
      accessibilityLabel={flag.label}
      accessibilityHint={flag.description || undefined}
      accessibilityState={{ checked: shown, disabled, busy }}
      disabled={disabled}
      inert={busy}
      scaleTo={1}
      pressedOpacity={1}
      haptic="selection"
      onPress={() => void flip()}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        minHeight: space.rowMinHeight,
        paddingTop: PAD_V,
        paddingBottom: PAD_V,
        paddingStart: space.lg,
        paddingEnd: PAD_END,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text role="callout">{flag.label}</Text>
        {flag.description ? (
          <Text role="caption" tone="muted">
            {flag.description}
          </Text>
        ) : null}
      </View>
      <SavedTick status={save.status} testID={`${testID}-tick`} />
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Switch value={shown} onChange={() => undefined} accessibilityLabel={flag.label} disabled={disabled} />
      </View>
    </PressableScale>
  );
}
