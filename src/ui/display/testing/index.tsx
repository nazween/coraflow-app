/** Helpers for the tests of the display and layout components: reading what an Icon drew. Not part of the app. */
import { screen } from '@testing-library/react-native';
import type { ReactTestRendererJSON } from 'react-test-renderer';

type Json = ReactTestRendererJSON;

const SHAPES = ['RNSVGPath', 'RNSVGCircle', 'RNSVGRect', 'RNSVGEllipse'];

/** react-native-svg hands the host an ARGB integer; null means "none". */
export function paintHex(paint: unknown): string | null {
  if (paint === null || paint === undefined) return null;
  const { payload } = paint as { payload: number };
  return `#${(payload & 0xffffff).toString(16).padStart(6, '0').toUpperCase()}`;
}

function walk(node: Json | Json[] | null, visit: (item: Json) => void): void {
  if (!node) return;
  for (const item of Array.isArray(node) ? node : [node]) {
    visit(item);
    for (const child of item.children ?? []) if (typeof child !== 'string') walk(child, visit);
  }
}

/** The host element of the nth Icon with this name that is on screen, hidden from screen readers or not. */
export function iconElement(name: string, nth = 0) {
  return screen.getAllByTestId(`icon-${name}`, { includeHiddenElements: true })[nth];
}

/** The shapes the nth Icon of this name drew, in order. */
export function iconShapes(name: string, nth = 0): Json[] {
  const icons: Json[] = [];
  walk(screen.toJSON(), (item) => {
    if (item.props?.testID === `icon-${name}`) icons.push(item);
  });
  const shapes: Json[] = [];
  walk(icons[nth] ?? null, (item) => {
    if (SHAPES.includes(item.type)) shapes.push(item);
  });
  return shapes;
}

/** The stroke colour of the first shape of an icon ("#RRGGBB"), which is the colour the Icon was given. */
export function iconInk(name: string, nth = 0): string | null {
  return paintHex(iconShapes(name, nth)[0]?.props.stroke);
}

/** The colour of the lines cut out of a filled icon: the stroke of its second shape. */
export function iconCutout(name: string, nth = 0): string | null {
  return paintHex(iconShapes(name, nth)[1]?.props.stroke);
}
