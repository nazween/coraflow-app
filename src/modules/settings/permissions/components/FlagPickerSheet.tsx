import React, { useState } from 'react';
import { View } from 'react-native';

import { Button, Card, CheckRow, Segmented, Sheet, SkeletonRow, Text, useTheme } from '@/ui';

import { buildPermissions, permissionsCount, type FlagChoice, type FlagInfo } from '../schemas';

import type { OpenerRef } from './ChoiceSheet';

export interface FlagPickerSheetProps {
  visible: boolean;
  onClose: () => void;
  /** The 18 flags, in the server's order. */
  flags: readonly FlagInfo[];
  /** The flags are still on their way. */
  loading?: boolean;
  title: string;
  subtitle?: string;
  /** The words on the button: it does not change anything, it goes on to the "Change N people?" question. */
  submitLabel: string;
  /** Offline, or a change is running: the button is grey. */
  disabled?: boolean;
  /** Gets `{flag: boolean}` for the picked flags, every value a real boolean. */
  onSubmit: (permissions: Record<string, boolean>) => void;
  opener?: OpenerRef;
  testID?: string;
}

/**
 * The picker of a bulk or by-filter change: "Turn on" or "Turn off", then a tick for each permission to change. The flags
 * that are not ticked are not named in the request, so they stay as they are. Nothing is sent from here: the button hands the
 * choice to the screen, which asks "Change N people?" with the count before it writes.
 *
 * The sheet starts clean each time it opens.
 */
export function FlagPickerSheet({
  visible,
  onClose,
  flags,
  loading = false,
  title,
  subtitle,
  submitLabel,
  disabled = false,
  onSubmit,
  opener,
  testID = 'flag-picker',
}: FlagPickerSheetProps) {
  const { space } = useTheme();
  const [mode, setMode] = useState<FlagChoice>('on');
  const [picked, setPicked] = useState<readonly string[]>([]);

  // A sheet that opens starts clean: the reset happens in the render that sees `visible` turn true (the pattern React gives
  // for state that follows a prop), not in an effect, so the first frame of the open sheet is already empty.
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setMode('on');
      setPicked([]);
    }
  }

  const toggle = (key: string, on: boolean) => setPicked((current) => (on ? [...current.filter((k) => k !== key), key] : current.filter((k) => k !== key)));

  const submit = () => {
    // In the catalog's order, whatever order the person ticked them in, so the question and the body read the same each time.
    const choices: Record<string, FlagChoice> = {};
    for (const flag of flags) {
      if (picked.includes(flag.key)) choices[flag.key] = mode;
    }
    onSubmit(
      buildPermissions(
        choices,
        flags.map((flag) => flag.key),
      ),
    );
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={title} subtitle={subtitle} opener={opener} detents={['large']}>
      <View testID={testID} style={{ gap: space.md, paddingBottom: space.lg }}>
        <Segmented
          testID={`${testID}-mode`}
          accessibilityLabel="What to do with the permissions you pick"
          options={[
            { value: 'on', label: 'Turn on' },
            { value: 'off', label: 'Turn off' },
          ]}
          value={mode}
          onChange={(next) => setMode(next as FlagChoice)}
        />
        <Text role="caption" tone="muted">
          Pick the permissions to change. The ones you leave alone stay as they are.
        </Text>
        {loading && flags.length === 0 ? (
          <SkeletonRow count={5} leading="none" lines={2} card />
        ) : (
          <Card separatorInset={16}>
            {flags.map((flag) => (
              <CheckRow
                key={flag.key}
                testID={`${testID}-${flag.key}`}
                label={flag.label}
                description={flag.description || undefined}
                value={picked.includes(flag.key)}
                onChange={(on) => toggle(flag.key, on)}
                style={{ paddingHorizontal: space.lg, paddingVertical: space.sm }}
              />
            ))}
          </Card>
        )}
        <Text role="caption" tone="muted" accessibilityLiveRegion="polite" testID={`${testID}-summary`}>
          {picked.length === 0 ? 'Nothing picked yet.' : `${permissionsCount(picked.length)} to turn ${mode}.`}
        </Text>
        <Button testID={`${testID}-submit`} label={submitLabel} block disabled={disabled || picked.length === 0} onPress={submit} />
      </View>
    </Sheet>
  );
}
