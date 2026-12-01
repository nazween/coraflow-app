import React from 'react';
import { View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';

import { useTheme } from '@/ui/theme';

import { Row, rowHasLeading, type RowProps } from './Row';
import { SEPARATOR_INSET, Separator } from './Separator';

export interface CardProps extends Omit<ViewProps, 'style'> {
  children?: React.ReactNode;
  /**
   * Where the lines between the children start. Default 64, which lines up with the title of a row that has an icon.
   * A Row with no icon or leading part gets 16 by itself, and any child can name its own with a `separatorInset` prop.
   */
  separatorInset?: number;
  /** Adds 16 pt of padding all round, for a card that holds text or a form instead of rows. Such a card has no lines. */
  padded?: boolean;
  /** Placement: margins and width. */
  style?: StyleProp<ViewStyle>;
}

function insetFor(child: React.ReactNode, fallback: number): number {
  if (!React.isValidElement<Partial<RowProps>>(child)) return fallback;
  const own = child.props.separatorInset;
  if (typeof own === 'number') return own;
  if (child.type === Row && !rowHasLeading(child.props)) return 16;
  return fallback;
}

/**
 * The white (card-coloured) rounded surface of a grouped list: 18 pt corners, a hairline lift, and a clip so that a
 * row's pressed colour follows the corners. Rows put in it get a Separator between them. Empty children (false, null)
 * are skipped. A Fragment counts as one child, so list the rows directly.
 */
export function Card({ children, separatorInset = SEPARATOR_INSET, padded = false, style, ...rest }: CardProps) {
  const theme = useTheme();
  const items = padded ? [] : React.Children.toArray(children);

  return (
    <View
      testID="card"
      {...rest}
      style={[{ borderRadius: theme.radius.card, backgroundColor: theme.color.card }, theme.shadow.card, style]}
    >
      <View testID="card-clip" style={{ borderRadius: theme.radius.card, overflow: 'hidden', padding: padded ? theme.space.lg : 0 }}>
        {padded
          ? children
          : items.map((child, index) => (
              <React.Fragment key={React.isValidElement(child) && child.key !== null ? child.key : index}>
                {index > 0 ? <Separator inset={insetFor(child, separatorInset)} /> : null}
                {child}
              </React.Fragment>
            ))}
      </View>
    </View>
  );
}
