import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { IconCircle, PressableScale, Switch, Text, haptic, toast, useTheme, type IconName } from '@/ui';

import { SAVED_TICK_MS, switchFailureMessage } from '../hooks';

import { SavedTick, type SaveStatus } from './SavedTick';
import { rowStyle } from './rowLayout';

interface CommonProps {
  title: string;
  subtitle?: string;
  icon?: IconName;
  /** The value the data holds now (from the cache, or the form). */
  value: boolean;
  disabled?: boolean;
  testID?: string;
}

export interface SaveOnFlipRowProps extends CommonProps {
  /**
   * Saves the new value: resolve when the server accepted it, throw when it did not. The switch moves at once, a spinner shows
   * while the request is out and then the "Saved" tick; when the save fails the switch springs back to `value` with an
   * error haptic and the toast "Couldn't save. Check your connection." (wave-D.md 4.3 rule 4).
   */
  onSave: (next: boolean) => Promise<unknown>;
  onChange?: undefined;
  /** Draw the row's own "Saved" tick. The Mobile menu turns it off and shows one tick for the whole list. Default true. */
  tick?: boolean;
}

export interface FormRowProps extends CommonProps {
  /** A switch that belongs to a form: it only reports the new value, and a "Save" elsewhere sends it. */
  onChange: (next: boolean) => void;
  onSave?: undefined;
  tick?: undefined;
}

export type SwitchRowProps = SaveOnFlipRowProps | FormRowProps;

/**
 * A list row that is one switch (the mockup's `button.row[role=switch]`): the whole row is the control, the track on the
 * right is the picture of it, and status is shown by the track's on-mark as well as its colour. At least 58 pt high, and
 * taller as the text grows.
 *
 * Two kinds, by the props: with `onSave` it saves as it is flipped; with `onChange` it is a field of a form.
 */
export function SwitchRow(props: SwitchRowProps) {
  const { title, subtitle, icon, value, disabled = false, testID = 'switch-row' } = props;
  const { space } = useTheme();
  const [wanted, setWanted] = useState<boolean | null>(null);
  const [status, setStatus] = useState<SaveStatus>('idle');
  const mounted = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current !== null) clearTimeout(timer.current);
    };
  }, []);

  const busy = status === 'saving';

  const flip = async () => {
    const next = !(wanted ?? value);
    if (props.onChange) {
      props.onChange(next);
      return;
    }
    const onSave = props.onSave;
    if (timer.current !== null) clearTimeout(timer.current);
    setWanted(next);
    setStatus('saving');
    try {
      await onSave(next);
      if (!mounted.current) return;
      setWanted(null);
      setStatus('saved');
      timer.current = setTimeout(() => {
        if (mounted.current) setStatus('idle');
      }, SAVED_TICK_MS);
    } catch (error) {
      // The haptic and the toast are global, so they play even when the person has left the screen: a failed save is never
      // silent. Only the row's own state needs the row.
      haptic('error');
      toast({ message: switchFailureMessage(error), tone: 'danger' });
      if (!mounted.current) return;
      setWanted(null);
      setStatus('idle');
    }
  };

  const shown = wanted ?? value;
  const showTick = props.onSave !== undefined && props.tick !== false;

  return (
    <PressableScale
      testID={testID}
      accessibilityRole="switch"
      accessibilityLabel={title}
      accessibilityHint={subtitle}
      accessibilityState={{ checked: shown, disabled, busy }}
      disabled={disabled}
      inert={busy}
      scaleTo={1}
      pressedOpacity={1}
      haptic="selection"
      onPress={() => void flip()}
      style={rowStyle(space, disabled)}
    >
      {icon ? <IconCircle icon={icon} /> : null}
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text role="callout">{title}</Text>
        {subtitle ? (
          <Text role="caption" tone="muted">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {showTick ? <SavedTick status={status} testID={`${testID}-tick`} /> : null}
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {/* No `disabled` here: the row already dims to half, and a second dim would leave the on/off state hard to read. */}
        <Switch testID={`${testID}-track`} value={shown} onChange={() => undefined} accessibilityLabel={title} />
      </View>
    </PressableScale>
  );
}
