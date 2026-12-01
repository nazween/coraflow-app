import React from 'react';
import { View } from 'react-native';

import { IconCircle, PressableScale, Switch, Text, useTheme, type IconName } from '@/ui';

import type { SaveStatus } from '../hooks';

import { SaveMark } from './SaveMark';

/** From the kit's row: 10 pt above and below, 16 before, 14 after (the mockup's ".row"), so it lines up with a `Row` in a Card. */
const PAD_V = 10;
const PAD_END = 14;

export interface SwitchRowProps {
  title: string;
  subtitle?: string;
  icon?: IconName;
  value: boolean;
  /** Gets the value the person asked for. */
  onToggle: (next: boolean) => void;
  disabled?: boolean;
  status?: SaveStatus;
  testID?: string;
}

/**
 * A list row that is one switch (the mockup's `button.row[role=switch]`): the whole row is the control and the track on
 * the right is the picture of it. The on mark and the off ring on the track say the state as well as its colour. At least
 * 58 pt high, and taller as the text grows.
 */
export function SwitchRow({ title, subtitle, icon, value, onToggle, disabled = false, status = 'idle', testID = 'switch-row' }: SwitchRowProps) {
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
      {icon ? <IconCircle icon={icon} /> : null}
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text role="callout">{title}</Text>
        {subtitle ? (
          <Text role="caption" tone="muted">
            {subtitle}
          </Text>
        ) : null}
      </View>
      <SaveMark status={status} />
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Switch value={value} onChange={() => undefined} accessibilityLabel={title} disabled={disabled} />
      </View>
    </PressableScale>
  );
}
