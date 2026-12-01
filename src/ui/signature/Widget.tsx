import React from 'react';
import { View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/ui/Icon';
import { withAlpha } from '@/ui/display/withAlpha';
import { Skeleton } from '@/ui/feedback/Skeleton';
import { PressableScale } from '@/ui/primitives/PressableScale';
import { Text } from '@/ui/primitives/Text';
import { useTheme } from '@/ui/theme';

import { CountUp, formatCount } from './CountUp';

export type WidgetState = 'ready' | 'loading' | 'error';

/** The mockup's ".wg": at least 132 pt high with 14 pt of padding; the proposed variant is 112 and 12. */
const MIN_HEIGHT = { solid: 132, proposed: 112 } as const;
const PADDING = { solid: 14, proposed: 12 } as const;
const ICON_BOX = 28;
const ICON_SIZE = 17;
const ICON_RADIUS = 9;
/** The proposed variant's outline (".wgrid.prop .wg": 1.5 pt dashed, lagoon at 34 %) and its icon's ring (1 pt, 18 %). */
const DASH_WIDTH = 1.5;
const DASH_ALPHA = 0.34;
const ICON_RING_ALPHA = 0.18;
const BAR_HEIGHT = 6;
/** The system text size from which a WidgetGrid falls to one column ("the largest text sizes"). */
export const WIDGET_ONE_COLUMN_FROM = 1.3;
/** The error card's caption, and the screen reader's version of it. */
export const WIDGET_ERROR_CAPTION = "Couldn't load · tap to retry";

export interface WidgetProps {
  icon: IconName;
  /** The card's name ("Exit passes"). One line, shortened with an ellipsis. */
  label: string;
  /**
   * The big number or word. A number counts up in 500 ms; text ("Semifinal", "B-214") is shown as it is. Leave it out
   * while `state` is "loading" or "error".
   */
  value?: number | string;
  /** Writes a number while it counts and when it is done: money, ranks. Default: whole numbers with thousands commas. */
  formatValue?: (value: number) => string;
  /** A small unit after the number, like "%". */
  unit?: string;
  /** What a screen reader says for the value when the digits read badly: "61 percent". Default: the value and the unit. */
  spokenValue?: string;
  /** The small line under the number ("leaving today"). One line, shortened with an ellipsis. */
  caption?: string;
  /** From 0 to 1: draws a 6 pt progress bar under the caption, for a share of something done. */
  progress?: number;
  /** A warm icon square: this card has something that needs a look. Default: the quiet grey one. */
  attention?: boolean;
  /** The quieter variant for cards that are only proposed: a dashed outline, no fill, smaller numbers. */
  proposed?: boolean;
  /** "loading" shows skeletons with the real label; "error" shows an en dash and "Couldn't load · tap to retry". */
  state?: WidgetState;
  /** Where it goes, for the screen reader: "Opens Exit passes". */
  opens?: string;
  /** Makes the card a button. For an "error" card it is the retry. */
  onPress?: () => void;
  /** Default: the label, the value, the caption and "Opens ..." read as one sentence (see widgetLabel). */
  accessibilityLabel?: string;
  /** Placement. The card is at least 132 pt high and fills the cell it is in (see WidgetGrid). */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * The sentence a screen reader says for a card: "Exit passes: 3, waiting for you. Opens Exit passes." A proposed card
 * starts with "Proposed, not on the web today." A card that is loading or failed says that instead of a value.
 */
export function widgetLabel({
  label,
  value,
  caption,
  opens,
  proposed = false,
  state = 'ready',
}: {
  label: string;
  /** The value as it is said ("61 percent"). */
  value?: string;
  caption?: string;
  opens?: string;
  proposed?: boolean;
  state?: WidgetState;
}): string {
  const prefix = proposed ? 'Proposed, not on the web today. ' : '';
  if (state === 'loading') return `${prefix}${label}: loading.`;
  if (state === 'error') return `${prefix}${label}: couldn't load. Tap to try again.`;
  const parts = [value, caption].filter((part): part is string => typeof part === 'string' && part !== '');
  const body = parts.length > 0 ? `${label}: ${parts.join(', ')}.` : `${label}.`;
  return `${prefix}${body}${opens ? ` Opens ${opens}.` : ''}`;
}

/**
 * The size of the number (the mockup's ".wg-n", ".sm" and ".xs"): 40 pt for a count, 32 for a formatted amount or a
 * word, and 27 when that is nine characters or more. The proposed variant is smaller: 30, 24 and 24.
 */
function numeralSize(isText: boolean, length: number, proposed: boolean): number {
  if (!isText) return proposed ? 30 : 40;
  if (proposed) return 24;
  return length >= 9 ? 27 : 32;
}

/**
 * A card of the Admin and Home screens: an icon and a name on top, a big number at the bottom, a caption and
 * optionally a progress bar. The number counts up when the card appears and again when it changes. It presses to 0.97
 * in 140 ms and, given an `onPress`, is one button for a screen reader whose label reads the name, the value, the
 * caption and where it opens. A card that failed to load shows an en dash and "Couldn't load · tap to retry", and its
 * press is the retry. Put cards in a WidgetGrid.
 */
export function Widget({
  icon,
  label,
  value,
  formatValue,
  unit,
  spokenValue,
  caption,
  progress,
  attention = false,
  proposed = false,
  state = 'ready',
  opens,
  onPress,
  accessibilityLabel,
  style,
  testID = 'widget',
}: WidgetProps) {
  const theme = useTheme();
  const { color } = theme;
  const loading = state === 'loading';
  const failed = state === 'error';
  const kind = proposed ? 'proposed' : 'solid';

  const isNumber = typeof value === 'number';
  const written = isNumber ? (formatValue ?? ((n: number) => formatCount(n)))(value) : (value ?? '');
  const size = numeralSize(!isNumber || formatValue !== undefined, written.length, proposed);
  // flexShrink lets the number shrink to fit (adjustsFontSizeToFit) instead of pushing past the card.
  const numeral = { fontSize: size, lineHeight: Math.round(size * 1.1), flexShrink: 1 };

  const iconFill = attention ? color.sand : proposed ? 'transparent' : color.fill;
  const iconInk = attention ? color.coralInk : color.lagoon;
  const iconCutout = attention ? color.sand : proposed ? color.bg : color.fill;

  const unitWords = unit === undefined ? '' : unit === '%' ? ' percent' : ` ${unit}`;
  const spoken = value === undefined ? undefined : (spokenValue ?? `${written}${unitWords}`);
  const spokenLabel = accessibilityLabel ?? widgetLabel({ label, value: spoken, caption, opens, proposed, state });

  const surface: ViewStyle = proposed
    ? { borderRadius: theme.radius.card, borderWidth: DASH_WIDTH, borderStyle: 'dashed', borderColor: withAlpha(color.lagoon, DASH_ALPHA) }
    : { borderRadius: theme.radius.card, backgroundColor: color.card, ...theme.shadow.card };
  const layout: ViewStyle = { minHeight: MIN_HEIGHT[kind], padding: PADDING[kind], alignItems: 'flex-start', flexGrow: 1 };

  const content = (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, width: '100%' }}>
        <View
          style={{
            width: ICON_BOX,
            height: ICON_BOX,
            borderRadius: ICON_RADIUS,
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            backgroundColor: iconFill,
            ...(proposed && !attention ? { borderWidth: 1, borderColor: withAlpha(color.lagoon, ICON_RING_ALPHA) } : null),
          }}
        >
          <Icon name={icon} size={ICON_SIZE} color={iconInk} cutoutColor={iconCutout} />
        </View>
        <Text role="subhead" numberOfLines={1} style={{ flex: 1 }}>
          {label}
        </Text>
      </View>

      <View style={{ flex: 1, minHeight: 8 }} />

      {loading ? (
        <>
          <Skeleton width={64} height={36} />
          <Skeleton width={96} height={12} style={{ marginTop: 8 }} />
        </>
      ) : (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
            {failed ? (
              <Text role="numeralL" tone="muted" style={numeral}>
                –
              </Text>
            ) : isNumber ? (
              <CountUp value={value} format={formatValue} style={numeral} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} />
            ) : value !== undefined ? (
              <Text role="numeralL" tone="lagoon" style={numeral} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
                {value}
              </Text>
            ) : null}
            {unit && !failed ? (
              <Text role="body" tone="muted" style={{ marginLeft: 3, fontSize: proposed ? 15 : 17 }}>
                {unit}
              </Text>
            ) : null}
          </View>
          {failed || caption ? (
            <Text role="caption" tone="muted" numberOfLines={1} style={{ marginTop: 4 }}>
              {failed ? WIDGET_ERROR_CAPTION : caption}
            </Text>
          ) : null}
          {!failed && progress !== undefined ? (
            <View style={{ width: '100%', height: BAR_HEIGHT, marginTop: 6, borderRadius: BAR_HEIGHT / 2, backgroundColor: color.fill2, overflow: 'hidden' }}>
              <View
                testID={`${testID}-bar`}
                style={{
                  width: `${Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0)) * 100}%`,
                  height: '100%',
                  borderRadius: BAR_HEIGHT / 2,
                  backgroundColor: color.tealInk,
                }}
              />
            </View>
          ) : null}
        </>
      )}
    </>
  );

  if (!onPress) {
    return (
      <View
        testID={testID}
        accessible
        accessibilityRole="text"
        accessibilityLabel={spokenLabel}
        accessibilityState={loading ? { busy: true } : undefined}
        style={[surface, layout, style]}
      >
        {content}
      </View>
    );
  }

  return (
    <PressableScale
      testID={testID}
      accessibilityLabel={spokenLabel}
      accessibilityState={loading ? { busy: true } : undefined}
      onPress={onPress}
      style={({ pressed }) => [surface, layout, pressed ? { backgroundColor: proposed ? color.glassSoft : color.pressedCard } : null, style]}
    >
      {content}
    </PressableScale>
  );
}

export interface WidgetGridProps {
  children?: React.ReactNode;
  /** Columns on a normal text size (default 2). */
  columns?: number;
  /** The space between cards (default 10, the mockup's ".wgrid"). */
  gap?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * A grid of Widgets: two columns with 10 pt between them, every card as tall as the tallest in its row. At the
 * largest text sizes (a system font scale of 1.3 or more) it falls to one column, so a number is never squeezed.
 */
export function WidgetGrid({ children, columns = 2, gap = 10, style, testID = 'widget-grid' }: WidgetGridProps) {
  const { fontScale } = useWindowDimensions();
  const crowded = fontScale >= WIDGET_ONE_COLUMN_FROM;
  const count = crowded ? 1 : Math.max(1, Math.floor(columns));
  const items = React.Children.toArray(children);
  return (
    <View testID={testID} style={[{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -gap / 2 }, style]}>
      {items.map((child, index) => (
        <View key={React.isValidElement(child) && child.key !== null ? child.key : index} style={{ width: `${100 / count}%`, paddingHorizontal: gap / 2, paddingBottom: gap }}>
          {child}
        </View>
      ))}
    </View>
  );
}
