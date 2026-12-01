import React from 'react';
import { View } from 'react-native';

import { Icon, IconCircle, Pill, PressableScale, Text, useTheme, type IconName } from '@/ui';

import { pillsStyle, rowStyle } from './rowLayout';
import type { StatusPill } from './StatusPills';

export interface SourceRowProps {
  title: string;
  subtitle?: string;
  icon: IconName;
  /** The state, as capsules with an icon and a word: "On", "Key saved". */
  pills?: readonly StatusPill[];
  /** A value on the right, for a row that has one. */
  value?: string;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
}

/**
 * A row of the overview that opens a detail screen: an icon, the title, a sub-line, the state as capsules and a chevron.
 * The capsules wrap under the words, so a long state never squeezes the title at a large text size. It reads to a screen
 * reader as one button: "TripAdvisor, On, Key saved".
 */
export function SourceRow({ title, subtitle, icon, pills, value, onPress, disabled = false, testID = 'source-row' }: SourceRowProps) {
  const { color, space } = useTheme();
  const state = (pills ?? []).map((pill) => pill.label);
  const spoken = [title, ...state, value].filter((part): part is string => Boolean(part)).join(', ');

  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityHint={subtitle}
      disabled={disabled}
      scaleTo={1}
      pressedOpacity={1}
      onPress={onPress}
      style={({ pressed }) => [rowStyle(space, disabled), pressed ? { backgroundColor: color.pressed } : null]}
    >
      <IconCircle icon={icon} />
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
      {value ? (
        <Text role="subhead" tone="lagoon" tabular style={{ flexShrink: 0 }}>
          {value}
        </Text>
      ) : null}
      <Icon name="chev-r" size={18} color={color.chevron} strokeWidth="strong" />
    </PressableScale>
  );
}
