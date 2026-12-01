import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { IconCircle, Pill, PressableScale, Switch, Text, haptic, toast, useTheme, type IconName } from '@/ui';
import { duration } from '@/ui/theme';

import { switchFailureMessage } from '../hooks';

import { SaveMark, type SaveStatus } from './SaveMark';
import { pillsStyle, rowStyle } from './rowLayout';
import type { StatusPill } from './StatusPills';

/** How long the "Saved" tick stays: three counts of the numerals' duration (token based, so it follows the theme). */
export const SAVED_TICK_MS = duration.countUp * 3;

export interface SwitchRowProps {
  title: string;
  subtitle?: string;
  icon?: IconName;
  value: boolean;
  /** Gets the value the person asked for. */
  onToggle: (next: boolean) => void;
  disabled?: boolean;
  status?: SaveStatus;
  /** Capsules under the words (On/Off), for rows on the overview. */
  pills?: readonly StatusPill[];
  testID?: string;
}

/**
 * A list row that is one switch (the mockup's `button.row[role=switch]`): the whole row is the control, the track on the
 * right is the picture of it. Status is shown by the track's on-mark and ring as well as its colour. The row is 58 pt
 * high at least and grows with the text.
 */
export function SwitchRow({
  title,
  subtitle,
  icon,
  value,
  onToggle,
  disabled = false,
  status = 'idle',
  pills,
  testID = 'switch-row',
}: SwitchRowProps) {
  const { space } = useTheme();
  const busy = status === 'saving';

  return (
    <PressableScale
      testID={testID}
      accessibilityRole="switch"
      accessibilityLabel={title}
      accessibilityHint={subtitle}
      accessibilityState={{ checked: value, disabled, busy }}
      disabled={disabled}
      inert={busy}
      scaleTo={1}
      pressedOpacity={1}
      haptic="selection"
      onPress={() => onToggle(!value)}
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
        {pills && pills.length > 0 ? (
          <View style={pillsStyle(space)}>
            {pills.map((pill) => (
              <Pill key={pill.label} label={pill.label} icon={pill.icon} tone={pill.tone} />
            ))}
          </View>
        ) : null}
      </View>
      <SaveMark status={status} />
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Switch value={value} onChange={() => undefined} accessibilityLabel={title} disabled={disabled} />
      </View>
    </PressableScale>
  );
}

export interface AutoSaveSwitchRowProps extends Omit<SwitchRowProps, 'onToggle' | 'status' | 'value'> {
  /** The value the server holds (from the cache). */
  value: boolean;
  /** Saves the new value. Resolve when the server accepted it; throw when it did not. */
  onSave: (next: boolean) => Promise<unknown>;
}

/**
 * A switch row that saves when it is flipped (wave-D.md 4.3 rule 4): the switch moves at once, a spinner shows while the
 * request runs, then a "Saved" tick. When the save fails the switch springs back to the server's value with an error
 * haptic and the toast "Couldn't save. Check your connection."
 */
export function AutoSaveSwitchRow({ value, onSave, ...rest }: AutoSaveSwitchRowProps) {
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

  const toggle = async (next: boolean) => {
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
      if (!mounted.current) return;
      setWanted(null);
      setStatus('idle');
      haptic('error');
      toast({ message: switchFailureMessage(error), tone: 'danger' });
    }
  };

  return <SwitchRow {...rest} value={wanted ?? value} status={status} onToggle={toggle} />;
}
