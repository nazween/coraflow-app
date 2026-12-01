/**
 * How far a rendered element sits from the left edge of the screen, from the styles alone: its own left margin plus the left
 * margin and padding of every native view around it. The tests use it to check that the
 * cards of a screen line up in one gutter; there is no layout pass in Jest, so widths and flex are not counted.
 */
import { StyleSheet, type ViewStyle } from 'react-native';

interface HostNode {
  type: unknown;
  props: Record<string, unknown>;
  parent: HostNode | null;
}

function num(value: unknown): number {
  return typeof value === 'number' ? value : 0;
}

function marginLeft(style: ViewStyle): number {
  return num(style.marginLeft ?? style.marginStart ?? style.marginHorizontal ?? style.margin);
}

function paddingLeft(style: ViewStyle): number {
  return num(style.paddingLeft ?? style.paddingStart ?? style.paddingHorizontal ?? style.padding);
}

function styleOf(value: unknown): ViewStyle {
  return (StyleSheet.flatten(value as ViewStyle) ?? {}) as ViewStyle;
}

/** The left inset of `node` in points. */
export function leftInset(node: unknown): number {
  const start = node as HostNode;
  let total = marginLeft(styleOf(start.props.style));
  for (let parent = start.parent; parent; parent = parent.parent) {
    // Only the native views: a component passes its style down to one, so counting both would count it twice. A scroll view's
    // content padding is on the native view that holds the content.
    if (typeof parent.type !== 'string') continue;
    const style = styleOf(parent.props.style);
    total += marginLeft(style) + paddingLeft(style);
  }
  return total;
}
