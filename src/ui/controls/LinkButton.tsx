import React, { forwardRef } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/ui/Icon';
import { PressableScale, type PressableScaleProps } from '@/ui/primitives/PressableScale';
import { Text, toneColor } from '@/ui/primitives/Text';
import { useTheme } from '@/ui/theme';

/** ".link:active{opacity:.55}". */
const PRESSED_OPACITY = 0.55;
/** The mockup's link: 44 pt high, 12 pt of side padding, a 14 radius, 6 pt between the icon and the words. */
const PADDING_X = 12;
const RADIUS = 14;
const GAP = 6;

export interface LinkButtonProps extends Omit<PressableScaleProps, 'children' | 'style' | 'inert' | 'scaleTo' | 'pressedOpacity'> {
  /** The words, in sentence case. Also what a screen reader says unless accessibilityLabel is given. */
  label: string;
  /** "md" is the 17 pt of the mockup's ".link"; "sm" the 15 pt of its smaller uses (".review .link"). */
  size?: 'md' | 'sm';
  /** An icon after the words, such as the chevron of "See it in Apps". */
  icon?: IconName;
  /** Muted ink, and ignores presses. */
  disabled?: boolean;
  /** Where the link sits: margins, alignment. It hugs its content unless this says otherwise. */
  style?: StyleProp<ViewStyle>;
}

/**
 * A text button in sky ink with no fill: "Use password instead", "Not now", "Send a new code". Built on
 * PressableScale: it does not scale, it fades to 0.55 while pressed. At least 44 pt high. A screen reader hears a
 * button, or a link when `accessibilityRole="link"` is given for something that opens a page.
 *
 * Sky ink holds 4.5:1 on bg, card, fill and fill2 in both colour schemes; disabled it is muted, which holds the same.
 */
export const LinkButton = forwardRef<View, LinkButtonProps>(function LinkButton(
  { label, size = 'md', icon, disabled = false, style, accessibilityLabel, accessibilityState, ...rest },
  ref,
) {
  const theme = useTheme();
  const tone = disabled ? 'muted' : 'skyInk';
  return (
    <PressableScale
      ref={ref}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ ...accessibilityState, disabled }}
      disabled={disabled}
      scaleTo={1}
      pressedOpacity={PRESSED_OPACITY}
      style={[styles.root, style]}
      {...rest}
    >
      <Text role={size === 'md' ? 'body' : 'subhead'} weight="medium" tone={tone} style={styles.label}>
        {label}
      </Text>
      {icon ? <Icon name={icon} size={size === 'md' ? 20 : 18} color={toneColor(theme, tone)} strokeWidth="strong" /> : null}
    </PressableScale>
  );
});

const styles = StyleSheet.create({
  root: {
    minHeight: 44,
    paddingHorizontal: PADDING_X,
    borderRadius: RADIUS,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: GAP,
    alignSelf: 'flex-start',
  },
  label: { flexShrink: 1 },
});
