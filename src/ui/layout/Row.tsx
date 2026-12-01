import React, { forwardRef } from 'react';
import { View, type AccessibilityRole, type AccessibilityState, type StyleProp, type ViewStyle } from 'react-native';

import { IconCircle, type IconCircleTone } from '@/ui/display/IconCircle';
import { Icon, type IconName } from '@/ui/Icon';
import { PressableScale } from '@/ui/primitives/PressableScale';
import { Text } from '@/ui/primitives/Text';
import { useTheme } from '@/ui/theme';

export interface RowProps {
  /** The first line. It wraps: a row grows with the text size and never cuts its words. */
  title: string;
  /** The second line, small and muted. */
  subtitle?: string;
  /** A value on the right ("3 of 3", "Today"), in lagoon with equal-width digits. */
  value?: string;
  /** Shorthand for a leading IconCircle. */
  icon?: IconName;
  /** The IconCircle's colour when `icon` is used (default "fill"). */
  iconTone?: IconCircleTone;
  /** A leading IconCircle or Avatar of your own; wins over `icon`. */
  leading?: React.ReactNode;
  /** Before the chevron: a Pill, a Badge, a Switch or a small button. */
  trailing?: React.ReactNode;
  /** The chevron at the end. Default: on when the row can be pressed. Turn it off for a row with a switch. */
  chevron?: boolean;
  /** Makes the row a button. */
  onPress?: () => void;
  onLongPress?: () => void;
  /** Dims the row to half and ignores presses, and says "dimmed" to a screen reader. */
  disabled?: boolean;
  /** For "Sign out" and "Delete": the title is red and the row presses to the card colour (red does not hold 4.5:1 on the grey press). */
  destructive?: boolean;
  /**
   * Where the line above this row starts when it sits in a Card. Default: 64 for a row with an icon or a leading
   * part, 16 for one without. A row with a 44 pt Avatar needs 72.
   */
  separatorInset?: number;
  /** Default: the title, subtitle and value, as read by the screen reader. */
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /** Default "button" when the row can be pressed, none otherwise. A row that is a switch says "switch". */
  accessibilityRole?: AccessibilityRole;
  accessibilityState?: AccessibilityState;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** The row's padding and gaps, from ".row": 10 14 10 16, gap 12. */
const PAD_V = 10;
const PAD_START = 16;
const PAD_END = 14;
const GAP = 12;

/** True when the row has something before its text, which decides where its separator starts. */
export function rowHasLeading(props: Pick<RowProps, 'icon' | 'leading'>): boolean {
  return props.leading !== undefined || props.icon !== undefined;
}

/**
 * One line of a list: an optional icon or avatar, a title with a subtitle, a value, a trailing part and a chevron.
 * At least 58 pt high and taller as the text grows. Put rows in a Card, which draws the separators. With `onPress`
 * it is a button that turns grey while it is held; without it, it is plain content. A row with a switch or other
 * control of its own should have no `onPress`, or the control and the row compete for the touch.
 */
export const Row = forwardRef<View, RowProps>(function Row(
  {
    title,
    subtitle,
    value,
    icon,
    iconTone = 'fill',
    leading,
    trailing,
    chevron,
    onPress,
    onLongPress,
    disabled = false,
    destructive = false,
    accessibilityLabel,
    accessibilityHint,
    accessibilityRole,
    accessibilityState,
    style,
    testID = 'row',
  },
  ref,
) {
  const { color, space } = useTheme();
  const pressable = onPress !== undefined || onLongPress !== undefined;
  const showChevron = chevron ?? pressable;
  const lead = leading ?? (icon ? <IconCircle icon={icon} tone={iconTone} /> : null);

  const layout: ViewStyle = {
    flexDirection: 'row',
    alignItems: 'center',
    gap: GAP,
    minHeight: space.rowMinHeight,
    paddingTop: PAD_V,
    paddingBottom: PAD_V,
    paddingStart: PAD_START,
    paddingEnd: PAD_END,
    opacity: disabled ? 0.5 : 1,
  };

  const text = (
    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
      <Text role="callout" tone={destructive ? 'danger' : 'text'}>
        {title}
      </Text>
      {subtitle ? (
        <Text role="caption" tone="muted">
          {subtitle}
        </Text>
      ) : null}
    </View>
  );
  const valueText = value ? (
    <Text role="subhead" tone="lagoon" tabular style={{ flexShrink: 0, maxWidth: '45%', textAlign: 'right' }}>
      {value}
    </Text>
  ) : null;
  const end = (
    <>
      {trailing ? <View style={{ flexShrink: 0, flexDirection: 'row', alignItems: 'center' }}>{trailing}</View> : null}
      {showChevron ? <Icon name="chev-r" size={18} color={color.chevron} strokeWidth="strong" /> : null}
    </>
  );

  if (!pressable) {
    // Plain content: the text and the value are read as one line, and a control in the trailing part stays reachable on its own.
    return (
      <View ref={ref} testID={testID} style={[layout, style]}>
        {lead}
        <View
          accessible
          accessibilityRole={accessibilityRole}
          accessibilityLabel={accessibilityLabel}
          accessibilityHint={accessibilityHint}
          accessibilityState={disabled ? { ...accessibilityState, disabled: true } : accessibilityState}
          style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: GAP }}
        >
          {text}
          {valueText}
        </View>
        {end}
      </View>
    );
  }

  return (
    <PressableScale
      ref={ref}
      testID={testID}
      // The row changes colour while it is held; it does not shrink.
      scaleTo={1}
      pressedOpacity={1}
      disabled={disabled}
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole={accessibilityRole ?? 'button'}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={accessibilityState}
      style={({ pressed }) => [layout, pressed ? { backgroundColor: destructive ? color.pressedCard : color.pressed } : null, style]}
    >
      {lead}
      {text}
      {valueText}
      {end}
    </PressableScale>
  );
});
