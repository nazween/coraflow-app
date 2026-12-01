import React from 'react';
import { View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';

import { Text } from '@/ui/primitives/Text';
import { useTheme } from '@/ui/theme';

export interface GroupProps extends Omit<ViewProps, 'style'> {
  children?: React.ReactNode;
  /** A note under the content, small and muted ("These come from HR records."). */
  footer?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * One block of a grouped screen (the mockup's ".group"): the 16 pt side margins every card sits in and 26 pt of space
 * below. Put a Section (heading) and a Card in it; `footer` adds the small note the mockup shows under some cards.
 */
export function Group({ children, footer, style, ...rest }: GroupProps) {
  const { space } = useTheme();
  return (
    <View testID="group" {...rest} style={[{ marginHorizontal: space.gutter, marginBottom: space.xxl }, style]}>
      {children}
      {footer ? (
        <Text role="caption" tone="muted" style={{ marginTop: space.sm, marginHorizontal: space.xs }}>
          {footer}
        </Text>
      ) : null}
    </View>
  );
}
