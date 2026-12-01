import React from 'react';
import { View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/ui/Icon';
import { PressableScale } from '@/ui/primitives/PressableScale';
import { Text } from '@/ui/primitives/Text';
import { useTheme } from '@/ui/theme';

export interface SectionAction {
  /** The words on the button, which a screen reader also says. */
  label: string;
  /** A small icon before the label, for "Refresh". */
  icon?: IconName;
  onPress: () => void;
  disabled?: boolean;
}

export interface SectionProps extends Omit<ViewProps, 'style'> {
  /** The heading. */
  title: string;
  /** A small muted note on the right of the heading ("as of 09:41", "Hold to reorder"). */
  aside?: string;
  /** A small sky-coloured button on the right of the heading. If both `action` and `aside` are given, the button wins. */
  action?: SectionAction;
  /**
   * "large" (default) is the 21 pt Roboto SemiBold heading of a screen's main sections. "small" is the 13 pt capitals
   * heading of a settings group (the mockup's ".sec-hs").
   */
  variant?: 'large' | 'small';
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/**
 * A heading with its content under it. The heading is announced as a header, so a screen reader user can jump
 * between sections. It sits in a Group (which has the side margins), and the content is usually a Card.
 */
export function Section({ title, aside, action, variant = 'large', children, style, ...rest }: SectionProps) {
  const { color, space } = useTheme();
  const large = variant === 'large';

  return (
    <View testID="section" {...rest} style={style}>
      <View
        testID="section-header"
        style={{
          flexDirection: 'row',
          // The title and a note share a baseline; a 44 pt button centres on the title instead, and its own height
          // stands in for the space under the heading.
          alignItems: action ? 'center' : 'baseline',
          justifyContent: 'space-between',
          gap: space.sm,
          marginHorizontal: space.xs,
          marginBottom: action ? 0 : large ? 10 : space.sm,
        }}
      >
        {large ? (
          <Text role="section" tone="lagoon" accessibilityRole="header" style={{ flexShrink: 1 }}>
            {title}
          </Text>
        ) : (
          <Text
            role="caption"
            tone="muted"
            accessibilityRole="header"
            style={{ flexShrink: 1, textTransform: 'uppercase', letterSpacing: 0.65 }}
          >
            {title}
          </Text>
        )}
        {action ? (
          <PressableScale
            accessibilityLabel={action.label}
            disabled={action.disabled}
            onPress={action.onPress}
            style={{ minHeight: space.hit, flexDirection: 'row', alignItems: 'center', gap: 6, paddingStart: 10, paddingEnd: 4 }}
          >
            {action.icon ? <Icon name={action.icon} size={16} color={action.disabled ? color.muted : color.skyInk} /> : null}
            <Text role="caption" tone={action.disabled ? 'muted' : 'skyInk'}>
              {action.label}
            </Text>
          </PressableScale>
        ) : aside ? (
          <Text role="caption" tone="muted" style={{ flexShrink: 0, marginEnd: space.xs }}>
            {aside}
          </Text>
        ) : null}
      </View>
      {children}
    </View>
  );
}
