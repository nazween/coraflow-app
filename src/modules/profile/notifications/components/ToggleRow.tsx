import React from 'react';
import { View, type ViewStyle } from 'react-native';

import { IconCircle, PressableScale, Switch, Text, useTheme, type IconCircleTone, type IconName } from '@/ui';

const PAD_V = 10;
const PAD_END = 14;
const DISABLED_OPACITY = 0.5;

export interface ToggleRowProps {
  title: string;
  subtitle?: string;
  icon?: IconName;
  iconTone?: IconCircleTone;
  /** On or off. Controlled: the caller keeps the value and moves it at once (the save happens behind it). */
  value: boolean;
  onChange: (next: boolean) => void;
  /** Dimmed and ignores presses (offline). */
  disabled?: boolean;
  testID?: string;
}

/**
 * A list row that is one switch: the whole row is the control and the track on the right is the picture of it, so the state is
 * shown by the track's on-mark as well as its colour. At least 58 pt high, and taller as the text grows. A screen reader hears one
 * switch with the row's title as its label, the subtitle as its hint and the state as "on" or "off".
 *
 * Styled like the rows of the admin Notifications screen (`SwitchRow`), without that row's own save tick: here the save is
 * debounced behind the switch (see `usePreferencesEditor`).
 */
export function ToggleRow({ title, subtitle, icon, iconTone, value, onChange, disabled = false, testID = 'toggle-row' }: ToggleRowProps) {
  const { space } = useTheme();
  const rowStyle: ViewStyle = {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: space.rowMinHeight,
    paddingTop: PAD_V,
    paddingBottom: PAD_V,
    paddingStart: space.lg,
    paddingEnd: PAD_END,
    opacity: disabled ? DISABLED_OPACITY : 1,
  };

  return (
    <PressableScale
      testID={testID}
      accessibilityRole="switch"
      accessibilityLabel={title}
      accessibilityHint={subtitle}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      scaleTo={1}
      pressedOpacity={1}
      haptic="selection"
      onPress={() => onChange(!value)}
      style={rowStyle}
    >
      {icon ? <IconCircle icon={icon} tone={iconTone} /> : null}
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text role="callout">{title}</Text>
        {subtitle ? (
          <Text role="caption" tone="muted">
            {subtitle}
          </Text>
        ) : null}
      </View>
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Switch value={value} onChange={() => undefined} accessibilityLabel={title} />
      </View>
    </PressableScale>
  );
}
