/**
 * The two controls of these screens that open a sheet and keep a ref to themselves: a button of the bar, and the "Add" row of a
 * card. A sheet gives screen reader focus back to the control that opened it (plan section 10), and for that it needs a ref to
 * it; the bar's own action and a Section heading's action take none.
 */
import React from 'react';
import { View } from 'react-native';

import { Glass, Icon, IconCircle, PressableScale, Text, useTheme, type IconName } from '@/ui';

/** A ref to the control that opened a sheet: the screen keeps it and gives it to the sheet as its `opener`. */
export type SheetOpener = React.RefObject<View | null>;

export interface BarActionProps {
  /** What a screen reader says: the button shows an icon only. */
  label: string;
  icon: IconName;
  onPress: () => void;
  opener: SheetOpener;
  testID?: string;
}

/** A glass button of the bar, drawn as the bar draws its own actions, that keeps a ref to itself (`opener.current`). */
export function BarAction({ label, icon, onPress, opener, testID }: BarActionProps) {
  const { color } = useTheme();
  return (
    // Not collapsable: the view has to exist on the native side for the focus to land on it.
    <View ref={opener} collapsable={false} testID={testID}>
      <PressableScale accessibilityLabel={label} onPress={onPress} scaleTo={0.92}>
        <Glass variant="soft" radius={22} style={{ minWidth: 44, height: 44 }} contentStyle={{ alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={icon} size={24} color={color.lagoon} />
        </Glass>
      </PressableScale>
    </View>
  );
}

export interface AddRowProps {
  /** The words on the row, which a screen reader also says. */
  label: string;
  /** Default "plus". */
  icon?: IconName;
  onPress: () => void;
  opener: SheetOpener;
  /** Dims the row to half and ignores presses, and says "dimmed" to a screen reader. */
  disabled?: boolean;
  testID?: string;
}

/** A row of a card that starts something new ("Add team member"): an icon circle and sky-coloured words, 56 pt high at least. */
export function AddRow({ label, icon = 'plus', onPress, opener, disabled = false, testID }: AddRowProps) {
  const { space } = useTheme();
  return (
    <PressableScale
      ref={opener}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={disabled ? { disabled: true } : undefined}
      disabled={disabled}
      onPress={onPress}
      scaleTo={0.99}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, minHeight: 56, opacity: disabled ? 0.5 : 1 }}
    >
      <IconCircle icon={icon} />
      <Text role="callout" tone="skyInk">
        {label}
      </Text>
    </PressableScale>
  );
}
