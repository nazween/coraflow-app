import React from 'react';
import { type StyleProp, type ViewStyle } from 'react-native';

import { type IconName } from '@/ui/Icon';
import { PressableScale } from '@/ui/primitives/PressableScale';
import { Text } from '@/ui/primitives/Text';
import { useTheme } from '@/ui/theme';

import { AccentSquare } from './AccentSquare';
import { DEFAULT_ACCENT, accentForIcon, type AccentName } from './accents';

/** The mockup's ".tile": at least 98 pt high; its icon square is 56 pt with a 27 pt icon. */
const MIN_HEIGHT = 98;
const ICON_BOX = 56;
const ICON_RADIUS = 17;
const ICON_SIZE = 27;
/**
 * A held tile shrinks a little (to 94 %, in the press timing of PressableScale) and its square glows. The mockup faded the
 * tile to 55 % instead; the owner wanted a gentler, livelier press. Under Reduce Motion nothing shrinks: PressableScale
 * fades the tile to 70 % and the glow stays.
 */
export const TILE_PRESS_SCALE = 0.94;

/**
 * Where the search term sits in a label, as [start, end): the first word of the query, found anywhere in the label
 * without regard to case (the mockup underlines the first match of the first term). Null when there is none.
 */
export function matchRange(label: string, query: string | undefined): readonly [number, number] | null {
  const term = query?.trim().toLowerCase().split(/\s+/)[0];
  if (!term) return null;
  const at = label.toLowerCase().indexOf(term);
  return at < 0 ? null : [at, at + term.length];
}

export interface TileProps {
  icon: IconName;
  /**
   * The brand accent of the square. Default: the one listed for the icon (accentForIcon), else the lagoon accent. The
   * launcher passes the module's own (resolveAccent), so an app wears one colour wherever it shows.
   */
  accent?: AccentName;
  /** The app's name, under the icon. It wraps to two lines and grows with the text size. */
  label: string;
  /** The search text: the part of the label that matches it is underlined in sky blue. */
  query?: string;
  onPress?: () => void;
  onLongPress?: () => void;
  disabled?: boolean;
  /** Default: the label. */
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /** Placement: margins and width (the grid gives it a quarter of the row). */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * A launcher tile: a 56 pt rounded icon square in the app's brand accent (a soft tint with the glyph in the stronger shade
 * of the same hue) and the app's name under it. It shrinks a little and glows while held (nothing moves under Reduce Motion).
 * With a search `query`, the matching part of the name is underlined. It is one button for a screen reader, named by the
 * label (the colour and the underline are only for the eyes).
 */
export function Tile({
  icon,
  accent,
  label,
  query,
  onPress,
  onLongPress,
  disabled = false,
  accessibilityLabel,
  accessibilityHint,
  style,
  testID = 'tile',
}: TileProps) {
  const { color } = useTheme();
  const range = matchRange(label, query);
  const tint = accent ?? accentForIcon(icon) ?? DEFAULT_ACCENT;

  return (
    <PressableScale
      testID={testID}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      disabled={disabled}
      onPress={onPress}
      onLongPress={onLongPress}
      scaleTo={TILE_PRESS_SCALE}
      style={[{ minHeight: MIN_HEIGHT, alignItems: 'center', gap: 7, paddingTop: 6, paddingBottom: 8, paddingHorizontal: 2, opacity: disabled ? 0.5 : 1 }, style]}
    >
      {({ pressed }) => (
        <>
          <AccentSquare
            testID={`${testID}-icon`}
            icon={icon}
            accent={tint}
            size={ICON_BOX}
            radius={ICON_RADIUS}
            iconSize={ICON_SIZE}
            strokeWidth="tile"
            pressed={pressed}
            lifted
          />
          <Text role="caption" tone="text" style={{ textAlign: 'center', letterSpacing: -0.13 }}>
            {range ? (
              <>
                {label.slice(0, range[0])}
                <Text
                  role="caption"
                  tone="text"
                  testID={`${testID}-match`}
                  style={{ textDecorationLine: 'underline', textDecorationColor: color.skyInk, textDecorationStyle: 'solid' }}
                >
                  {label.slice(range[0], range[1])}
                </Text>
                {label.slice(range[1])}
              </>
            ) : (
              label
            )}
          </Text>
        </>
      )}
    </PressableScale>
  );
}
