import React, { forwardRef } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/ui/Icon';
import { PressableScale, type PressableScaleProps } from '@/ui/primitives/PressableScale';
import { Text } from '@/ui/primitives/Text';
import { useTheme } from '@/ui/theme';

/** From the mockup's ".chip": at least 44 pt high, a 22 radius, 15 pt of side padding, 6 pt between icon and words. */
const MIN_HEIGHT = 44;
const PADDING_X = 15;
const GAP = 6;

export interface ChipProps extends Omit<PressableScaleProps, 'children' | 'style' | 'inert' | 'onPress' | 'accessibilityRole'> {
  /** The words, in sentence case. Also what a screen reader says unless accessibilityLabel is given. */
  label: string;
  /** Picked or not. Controlled: the caller keeps it. A picked chip is a solid lagoon fill with a check mark. */
  selected: boolean;
  /** Called when the chip is tapped. The caller decides what that does to `selected`. */
  onPress?: () => void;
  /**
   * What a screen reader says it is: "checkbox" (the default) for a chip that can be picked together with others,
   * "radio" for one of a set where exactly one is picked. ChipGroup sets this.
   */
  selectionRole?: 'checkbox' | 'radio';
  /** An icon before the words. It is hidden while the chip is picked: the check mark takes its place. */
  icon?: IconName;
  /** A small number after the words ("Drinks 12"), in tabular digits. A screen reader hears "Drinks, 12". */
  count?: number;
  /** Greyed out, and ignores taps. */
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * A pill you pick: a card fill with a faint ring when not picked, a solid lagoon fill with solid ink and a check mark
 * when picked (the check means the state is never colour alone). At least 44 pt high, it grows with the text.
 *
 * A screen reader hears a checkbox or radio button with its checked state. Picking plays a selection haptic.
 * Colours: lagoon on card, and solidInk on lagoon, both hold 4.5:1 in light and dark. Disabled, the chip is grey (fill)
 * with muted ink, which holds 4.5:1 on fill.
 */
export const Chip = forwardRef<View, ChipProps>(function Chip(
  { label, selected, onPress, selectionRole = 'checkbox', icon, count, disabled = false, style, accessibilityLabel, accessibilityState, ...rest },
  ref,
) {
  const theme = useTheme();
  const { color } = theme;

  const fill = disabled ? (selected ? color.fill2 : color.fill) : selected ? color.lagoon : color.card;
  const ink = disabled ? color.muted : selected ? theme.solidInk : color.lagoon;
  const tone = disabled ? 'muted' : selected ? 'solidInk' : 'lagoon';

  return (
    <PressableScale
      ref={ref}
      accessibilityRole={selectionRole}
      accessibilityLabel={accessibilityLabel ?? (typeof count === 'number' ? `${label}, ${count}` : label)}
      accessibilityState={{ ...accessibilityState, checked: selected, disabled }}
      disabled={disabled}
      haptic={selectionRole === 'radio' && selected ? undefined : 'selection'}
      onPress={onPress}
      style={[
        styles.root,
        { backgroundColor: fill, borderRadius: theme.radius.choice },
        // The faint ring of an unpicked chip, as the mockup's inset 1 pt box-shadow. A picked chip keeps the width but
        // draws it clear, so the chip does not change size when it is picked.
        { borderWidth: 1, borderColor: selected ? 'transparent' : color.sep },
        style,
      ]}
      {...rest}
    >
      {selected ? <Icon name="check" size={18} color={ink} strokeWidth="strong" /> : icon ? <Icon name={icon} size={18} color={ink} /> : null}
      <Text role="subhead" tone={tone} style={styles.label}>
        {label}
      </Text>
      {typeof count === 'number' ? (
        <Text role="subhead" tone={tone} tabular>
          {count}
        </Text>
      ) : null}
    </PressableScale>
  );
});

const styles = StyleSheet.create({
  root: {
    minHeight: MIN_HEIGHT,
    paddingHorizontal: PADDING_X,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: GAP,
  },
  label: { flexShrink: 1 },
});
