import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { IconName } from '@/ui/Icon';
import { Button, Glass, type ButtonVariant } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';

import { ACTION_BAR_BOTTOM, ACTION_BAR_SIDE } from './metrics';

export interface BarAction {
  label: string;
  onPress: () => void;
  icon?: IconName;
  /** Default: "primary" for the main action, "secondary" for the other. */
  variant?: ButtonVariant;
  loading?: boolean;
  loadingLabel?: string;
  disabled?: boolean;
}

export interface FloatingActionBarProps {
  /** The main action: the right-hand button, wider, coral by default ("Approve", "Save"). */
  primary: BarAction;
  /** The other action: the left-hand button ("Reject", "Back"). Leave it out for a bar with one action. */
  secondary?: BarAction;
  /**
   * Distance from the bottom of the screen. Default 28 pt, or the bottom inset less 6 pt where that is more. A screen
   * with no tab bar below it uses the default; one inside the tab bar's clearance passes its own.
   */
  bottom?: number;
  /** Places the bar: the default is absolute, 12 pt in from both sides, over the content. */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** The right button is 1.45 times as wide as the left, as the mockup's ".au-bar" (the approvals bar is a fixed 116 pt left). */
const PRIMARY_FLEX = 1.45;

/**
 * The glass bar that floats at the bottom of a detail screen with its one or two actions: "Reject" and "Approve",
 * "Back" and "Next". It sits over the content, so the screen pads its scroll area by the bar's height. Both actions are
 * Buttons (54 pt, coral primary with black ink), with their own loading and disabled states.
 */
export function FloatingActionBar({ primary, secondary, bottom, style, testID = 'floating-action-bar' }: FloatingActionBarProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const offset = bottom ?? Math.max(ACTION_BAR_BOTTOM, insets.bottom - 6);

  const render = (action: BarAction, fallback: ButtonVariant, flex: number, id: string) => (
    <View testID={`${testID}-${id}-slot`} style={{ flex }}>
      <Button
        testID={`${testID}-${id}`}
        label={action.label}
        variant={action.variant ?? fallback}
        icon={action.icon}
        loading={action.loading}
        loadingLabel={action.loadingLabel}
        disabled={action.disabled}
        onPress={action.onPress}
        block
      />
    </View>
  );

  return (
    <Glass
      variant="bar"
      radius={theme.radius.bar}
      accessibilityRole="toolbar"
      testID={testID}
      style={[styles.bar, { left: ACTION_BAR_SIDE, right: ACTION_BAR_SIDE, bottom: offset }, style]}
      contentStyle={styles.content}
    >
      {secondary ? render(secondary, 'secondary', 1, 'secondary') : null}
      {render(primary, 'primary', secondary ? PRIMARY_FLEX : 1, 'primary')}
    </Glass>
  );
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', zIndex: 30 },
  content: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8 },
});
