import React, { useMemo } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import genMatrix from 'react-native-qrcode-svg/src/genMatrix';

import { Text, useTheme } from '@/ui';

/**
 * A scanner reads a dark code on a light page in both colour schemes, so the code is black on white even in dark mode.
 * These two are the only colours in the kit that do not come from the theme, and they must not.
 */
export const QR_INK = '#000000';
export const QR_PAPER = '#FFFFFF';
/** The standard asks for a quiet zone of four modules (the little squares of the code) on every side. */
export const QUIET_ZONE_MODULES = 4;
/** The error correction level: "M" restores about 15 % of the code, the library's default. */
const ERROR_CORRECTION = 'M';
/** The white plate's padding outside the quiet zone, and the default side of the code. */
const PLATE_PADDING = 12;
const DEFAULT_SIZE = 220;
/** Without a module count (an unreadable value) the quiet zone is this share of the side. */
const FALLBACK_QUIET_SHARE = 0.08;

export interface QrCardProps {
  /** What the code holds: a pass number, a code to scan at the gate. It is also shown as text under the code. */
  value: string;
  /** What the code is for, for a screen reader: "QR code for Gate pass GP-0001". */
  label: string;
  /** The side of the code in points, quiet zone included. Default 220; the code is drawn on whole points per module. */
  size?: number;
  /** A muted line under the value: "Show this at the gate". */
  caption?: string;
  /** Placement. The card centres itself and is as wide as the code plus its plate. */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** How many modules one side of the code for `value` has, or null when it cannot be drawn. */
export function moduleCount(value: string): number | null {
  try {
    const count = genMatrix(value, ERROR_CORRECTION).length;
    return count > 0 ? count : null;
  } catch {
    return null;
  }
}

/**
 * The numbers that draw a code with a four-module quiet zone inside `size` points: whole points per module, so the edges stay
 * sharp. `side` is the width of the whole drawing; `quietZone` is the margin the library adds, in its own units.
 */
export function qrGeometry(modules: number | null, size: number): { side: number; quietZone: number; module: number } {
  if (modules === null) return { side: size, quietZone: size * FALLBACK_QUIET_SHARE, module: 0 };
  const across = modules + 2 * QUIET_ZONE_MODULES;
  const module = Math.max(1, Math.floor(size / across));
  const side = module * across;
  // The library draws the code in `side` units and adds `quietZone` on each side before scaling the lot into `side` points.
  return { side, quietZone: (QUIET_ZONE_MODULES * side) / modules, module };
}

/**
 * A QR code on a white card, with its value in text under it. The code is black on white with a four-module quiet zone
 * in light and in dark mode, so any scanner reads it. It is drawn locally by `react-native-qrcode-svg`, so it works with no
 * connection. A screen reader hears "QR code for <label>" once (the picture); the value is a separate piece of text.
 */
export function QrCard({ value, label, size = DEFAULT_SIZE, caption, style, testID = 'qr-card' }: QrCardProps) {
  const { space } = useTheme();
  const modules = useMemo(() => moduleCount(value), [value]);
  const { side, quietZone } = qrGeometry(modules, size);

  return (
    <View testID={testID} style={[{ alignItems: 'center', gap: space.md }, style]}>
      {modules === null ? (
        <Text role="subhead" tone="muted" style={{ textAlign: 'center' }} testID={`${testID}-unreadable`}>
          We couldn&apos;t draw the code. Read out the number instead.
        </Text>
      ) : (
        <View
          testID={`${testID}-plate`}
          accessible
          accessibilityRole="image"
          accessibilityLabel={`QR code for ${label}`}
          style={{ backgroundColor: QR_PAPER, borderRadius: space.lg + 2, padding: PLATE_PADDING }}
        >
          <QRCode
            testID={`${testID}-code`}
            value={value}
            size={side}
            quietZone={quietZone}
            color={QR_INK}
            backgroundColor={QR_PAPER}
            ecl={ERROR_CORRECTION}
          />
        </View>
      )}
      <Text role="body" tone="lagoon" tabular selectable style={{ textAlign: 'center' }} testID={`${testID}-value`}>
        {value}
      </Text>
      {caption ? (
        <Text role="caption" tone="muted" style={{ textAlign: 'center' }}>
          {caption}
        </Text>
      ) : null}
    </View>
  );
}
