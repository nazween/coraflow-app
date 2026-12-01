import React, { forwardRef } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/ui/Icon';
import { Badge } from '@/ui/primitives/Badge';
import { Glass } from '@/ui/primitives/Glass';
import { PressableScale, type PressableScaleProps } from '@/ui/primitives/PressableScale';
import { Text, toneColor } from '@/ui/primitives/Text';
import { useTheme } from '@/ui/theme';

/** From the mockup's ".gbtn": 44 pt high, at least 44 wide, a 22 radius; the text form has 16 pt of side padding. */
const SIZE = 44;
const RADIUS = 22;
const TEXT_PADDING = 16;
/** ".gbtn:active{transform:scale(.92)}". */
const PRESS_SCALE = 0.92;
/** ".gbtn .badge{top:-3px;right:-5px}". */
const BADGE_TOP = -3;
const BADGE_RIGHT = -5;
/** The icon of the round form: the 24 pt grid, as ".gbtn .i". */
const ICON_SIZE = 24;

interface GlassButtonCommon extends Omit<PressableScaleProps, 'children' | 'style' | 'inert' | 'scaleTo'> {
  /** Greyed out, and ignores presses. The ink stays muted at 4.5:1 or better on the glass. */
  disabled?: boolean;
  /** A count in a coral pill on the top right corner, such as the unread notifications. Zero hides it. */
  badge?: number;
  /** Where the button sits: margins, position. */
  style?: StyleProp<ViewStyle>;
}

/** The round form: an icon on a 44 pt glass circle. It has no text, so it needs an accessibilityLabel. */
export interface GlassIconButtonProps extends GlassButtonCommon {
  icon: IconName;
  accessibilityLabel: string;
  label?: undefined;
}

/** The text form: a glass pill with a short label in sky ink ("Mark all read", "Limit"). */
export interface GlassTextButtonProps extends GlassButtonCommon {
  label: string;
  icon?: undefined;
}

export type GlassButtonProps = GlassIconButtonProps | GlassTextButtonProps;

/**
 * A button on a glass surface, as the toolbar buttons of the mockup (".gbtn"): the 44 pt round icon form and the
 * text form. Built on PressableScale (it shrinks to 0.92 while pressed, or fades under Reduce Motion) and the soft
 * Glass surface, which is blurred, Liquid Glass or opaque depending on the phone.
 *
 * Disabled, the ink is `muted`, which holds 4.5:1 on the glass in both colour schemes. A screen reader hears the
 * accessibilityLabel (icon form) or the label (text form) as a button.
 */
export const GlassButton = forwardRef<View, GlassButtonProps>(function GlassButton(props, ref) {
  const { icon, label, badge, disabled = false, style, accessibilityLabel, accessibilityState, ...rest } = props;
  const theme = useTheme();
  const tone = disabled ? 'muted' : icon ? 'lagoon' : 'skyInk';
  const ink = toneColor(theme, tone);

  return (
    <PressableScale
      ref={ref}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ ...accessibilityState, disabled }}
      disabled={disabled}
      scaleTo={PRESS_SCALE}
      style={[styles.root, style]}
      {...rest}
    >
      <Glass variant="soft" radius={RADIUS} style={styles.glass} contentStyle={icon ? styles.iconContent : styles.textContent}>
        {icon ? (
          <Icon name={icon} size={ICON_SIZE} color={ink} />
        ) : (
          <Text role="subhead" tone={tone} style={styles.label}>
            {label}
          </Text>
        )}
      </Glass>
      {badge ? <Badge count={badge} style={styles.badge} /> : null}
    </PressableScale>
  );
});

const styles = StyleSheet.create({
  root: { minWidth: SIZE, minHeight: SIZE, alignSelf: 'flex-start' },
  glass: { minWidth: SIZE, minHeight: SIZE },
  iconContent: { minWidth: SIZE, minHeight: SIZE, alignItems: 'center', justifyContent: 'center' },
  textContent: {
    minWidth: SIZE,
    minHeight: SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: TEXT_PADDING,
  },
  label: { textAlign: 'center' },
  badge: { position: 'absolute', top: BADGE_TOP, right: BADGE_RIGHT },
});
