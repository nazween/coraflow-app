import React from 'react';
import { View, type LayoutChangeEvent, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';

import { type IconName } from '@/ui/Icon';
import { Badge } from '@/ui/primitives/Badge';
import { PressableScale } from '@/ui/primitives/PressableScale';
import { Text } from '@/ui/primitives/Text';
import { useTheme } from '@/ui/theme';

import { AccentSquare } from './AccentSquare';
import { DEFAULT_ACCENT, accentForIcon, type AccentName } from './accents';

/** The mockup's ".qa-tile": 94 pt high at the default text size, an icon square of 42 pt above a 13 pt name. */
export const QUICK_ACTION_MIN_HEIGHT = 94;
const ICON_BOX = 42;
const ICON_RADIUS = 13;
const ICON_SIZE = 24;
/** The space above and below the icon and name inside the card. */
const PAD_V = 8;

export interface QuickActionTileProps extends Pick<PressableProps, 'accessibilityActions' | 'onAccessibilityAction' | 'accessibilityHint'> {
  icon: IconName;
  /**
   * The brand accent of the icon square. Default: the one listed for the icon (accentForIcon: the server's quick actions
   * use the launcher's icons), else the lagoon accent, so an action wears the colour of its app.
   */
  accent?: AccentName;
  /** The action's name, under the icon. Wraps to two lines and grows with the text size. */
  label: string;
  /** A count on the corner of the tile. */
  badge?: number;
  onPress?: () => void;
  disabled?: boolean;
  /** Default: the label. */
  accessibilityLabel?: string;
  /** Placement. Inside a QuickActionGrid the grid sizes it. */
  style?: StyleProp<ViewStyle>;
  /**
   * Told the height the tile needs for its icon and name at the current text size, whatever height it is given. A
   * QuickActionGrid uses it to make every tile as tall as the one that needs the most.
   */
  onNaturalHeight?: (height: number) => void;
  testID?: string;
}

/**
 * One quick action of the Home screen: a white card with an icon square in the app's brand accent and the action's name. It
 * turns to the pressed card colour and its square glows while held, and is a button for a screen reader. To let people rearrange a row of them, put
 * them in a QuickActionGrid; the tile itself knows nothing about dragging, it only passes the accessibility actions
 * ("Move left", "Move right") on to its button.
 */
export function QuickActionTile({
  icon,
  accent,
  label,
  badge,
  onPress,
  disabled = false,
  accessibilityLabel,
  accessibilityHint,
  accessibilityActions,
  onAccessibilityAction,
  style,
  onNaturalHeight,
  testID = 'quick-action-tile',
}: QuickActionTileProps) {
  const theme = useTheme();
  const { color } = theme;
  const tint = accent ?? accentForIcon(icon) ?? DEFAULT_ACCENT;

  return (
    <View style={[{ minHeight: QUICK_ACTION_MIN_HEIGHT }, style]}>
      <PressableScale
        testID={testID}
        accessibilityLabel={accessibilityLabel ?? (badge && badge > 0 ? `${label}, ${badge}` : label)}
        accessibilityHint={accessibilityHint}
        accessibilityActions={accessibilityActions}
        onAccessibilityAction={onAccessibilityAction}
        disabled={disabled}
        onPress={onPress}
        scaleTo={1}
        style={({ pressed }) => ({
          flex: 1,
          minHeight: QUICK_ACTION_MIN_HEIGHT,
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          paddingVertical: PAD_V,
          paddingHorizontal: 4,
          borderRadius: theme.radius.card,
          backgroundColor: pressed ? color.pressedCard : color.card,
          opacity: disabled ? 0.5 : 1,
          ...theme.shadow.card,
        })}
      >
        {({ pressed }) => (
          <>
            {/* The icon and name at their own height (not stretched by the card), which is what the tile needs. */}
            <View
              testID={`${testID}-content`}
              onLayout={onNaturalHeight ? (event: LayoutChangeEvent) => onNaturalHeight(event.nativeEvent.layout.height + 2 * PAD_V) : undefined}
              style={{ alignSelf: 'stretch', alignItems: 'center', gap: 8 }}
            >
              <AccentSquare
                testID={`${testID}-icon`}
                icon={icon}
                accent={tint}
                size={ICON_BOX}
                radius={ICON_RADIUS}
                iconSize={ICON_SIZE}
                pressed={pressed}
              />
              <Text role="caption" tone="lagoon" style={{ textAlign: 'center' }}>
                {label}
              </Text>
            </View>
            {badge ? (
              <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', top: -4, right: -3 }}>
                <Badge count={badge} />
              </View>
            ) : null}
          </>
        )}
      </PressableScale>
    </View>
  );
}
