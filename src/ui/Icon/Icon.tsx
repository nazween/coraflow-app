import React, { memo } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Svg, { Circle, Ellipse, Path, Rect } from 'react-native-svg';

import { useTheme } from '@/ui/theme';

import { DEFAULT_STROKE, ICON_GRID, iconShapes, type IconName, type IconPaint, type IconShape } from './paths';

/**
 * The stroke widths the mockup uses, by the place an icon sits in. The default is "regular"; the rest are the
 * widths its CSS sets for one context ("chevrons and toasts", "launcher tiles and keypad keys", and so on).
 * Widths are in grid units, so they scale with the icon: a 2.2 chevron drawn at 18 pt is a 1.65 pt line.
 */
export const iconStroke = {
  /** Large artwork in a sheet (42 pt). */
  art: 1.5,
  /** Launcher tiles (27 pt) and keypad keys (30 pt). */
  tile: 1.6,
  /** Everything else: toolbar, rows, buttons, tab bar. */
  regular: DEFAULT_STROKE,
  /** Pills and the small hint glyphs (15 pt). */
  pill: 2,
  /** Chevrons, toasts, timeline dots and choice icons. */
  strong: 2.2,
  /** The remove-photo cross (15 pt) and the saved tick. */
  heavy: 2.4,
  /** The tiny glyph on an avatar's badge (12 pt). */
  badge: 2.6,
} as const;

export type IconStroke = keyof typeof iconStroke;

export interface IconProps {
  /** One of the mockup's icon names. A name that does not exist is a type error. */
  name: IconName;
  /** Side in points. Default 24, the size of the grid. */
  size?: number;
  /** The icon colour. Default: the theme's text colour. */
  color?: string;
  /**
   * Stroke width in grid units, or the name of one of the mockup's widths (see iconStroke). Default 1.75.
   * Shapes that carry their own width (the cross of "x-circle") keep it.
   */
  strokeWidth?: number | IconStroke;
  /**
   * The colour of the lines cut out of a filled icon ("feed-f", "inbox-f", the cross of "x-circle"): the surface the
   * icon sits on. Default: the theme's card colour, which is white in light.
   */
  cutoutColor?: string;
  /**
   * What a screen reader says. Leave it out for an icon next to a word or on a labelled control: it is then
   * hidden from the screen reader.
   */
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

function paint(value: IconPaint | undefined, fallback: 'ink' | 'none', ink: string, cutout: string): string {
  const resolved = value ?? fallback;
  if (resolved === 'ink') return ink;
  if (resolved === 'cutout') return cutout;
  return resolved;
}

function dashArray(dash: string): number[] {
  return dash.split(/\s+/).map(Number);
}

interface ShapeProps {
  shape: IconShape;
  ink: string;
  cutout: string;
  width: number;
}

function Shape({ shape, ink, cutout, width }: ShapeProps) {
  const common = {
    fill: paint(shape.fill, 'none', ink, cutout),
    stroke: paint(shape.stroke, 'ink', ink, cutout),
    strokeWidth: shape.strokeWidth ?? width,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    ...(shape.dash ? { strokeDasharray: dashArray(shape.dash) } : {}),
  };
  switch (shape.type) {
    case 'path':
      return <Path d={shape.d} {...common} />;
    case 'circle':
      return <Circle cx={shape.cx} cy={shape.cy} r={shape.r} {...common} />;
    case 'rect':
      return <Rect x={shape.x} y={shape.y} width={shape.width} height={shape.height} rx={shape.rx} {...common} />;
    case 'ellipse':
      return <Ellipse cx={shape.cx} cy={shape.cy} rx={shape.rx} ry={shape.ry} {...common} />;
  }
}

/**
 * An icon of the mockup's set, drawn with react-native-svg in the icon colour. It is decorative unless it has an
 * accessibilityLabel: put the label on the control, not on the icon, wherever a word does not already name it.
 */
function IconBase({ name, size = ICON_GRID, color, strokeWidth, cutoutColor, accessibilityLabel, style, testID }: IconProps) {
  const theme = useTheme();
  const ink = color ?? theme.color.text;
  const cutout = cutoutColor ?? theme.color.card;
  const width = typeof strokeWidth === 'string' ? iconStroke[strokeWidth] : (strokeWidth ?? DEFAULT_STROKE);
  const shapes: readonly IconShape[] = iconShapes[name];

  const a11y = accessibilityLabel
    ? ({ accessible: true, accessibilityRole: 'image', accessibilityLabel } as const)
    : ({ accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const);

  return (
    <Svg
      width={size}
      height={size}
      viewBox={`0 0 ${ICON_GRID} ${ICON_GRID}`}
      style={style}
      testID={testID ?? `icon-${name}`}
      {...a11y}
    >
      {shapes.map((shape, index) => (
        <Shape key={index} shape={shape} ink={ink} cutout={cutout} width={width} />
      ))}
    </Svg>
  );
}

export const Icon = memo(IconBase);
Icon.displayName = 'Icon';
