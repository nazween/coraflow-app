import React, { forwardRef } from 'react';
import { View } from 'react-native';

import { Icon, IconCircle, PressableScale, Skeleton, Text, useTheme, type IconName } from '@/ui';

import { rowStyle } from './rowLayout';

export interface SettingsRowProps {
  title: string;
  icon: IconName;
  /** The live sub-line under the title. */
  subtitle?: string | null;
  /** The sub-line is on its way: a grey bar the size of a line stands in for it (the mockup's `.skel` 150 x 12). */
  loading?: boolean;
  /** Before the chevron: a Pill. */
  trailing?: React.ReactNode;
  /** What a screen reader says after the title; default is the sub-line. */
  accessibilityHint?: string;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
}

/**
 * One row of the top list (the mockup's `button.row`): an IconCircle, the title, a sub-line that is a skeleton while it loads,
 * an optional capsule and the chevron. The whole row is the button; it turns grey while held and is at least 58 pt high.
 */
export const SettingsRow = forwardRef<View, SettingsRowProps>(function SettingsRow(
  { title, icon, subtitle, loading = false, trailing, accessibilityHint, onPress, disabled = false, testID = 'settings-row' },
  ref,
) {
  const { color, space } = useTheme();
  return (
    <PressableScale
      ref={ref}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={accessibilityHint ?? subtitle ?? undefined}
      accessibilityState={{ disabled, busy: loading }}
      disabled={disabled}
      scaleTo={1}
      pressedOpacity={1}
      onPress={onPress}
      style={({ pressed }) => [rowStyle(space, disabled), pressed ? { backgroundColor: color.pressed } : null]}
    >
      <IconCircle icon={icon} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text role="callout">{title}</Text>
        {loading ? (
          <Skeleton testID={`${testID}-skeleton`} width={150} height={12} style={{ marginTop: 3 }} />
        ) : subtitle ? (
          <Text role="caption" tone="muted">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing ? <View style={{ flexShrink: 0 }}>{trailing}</View> : null}
      <Icon name="chev-r" size={18} color={color.chevron} strokeWidth="strong" />
    </PressableScale>
  );
});
