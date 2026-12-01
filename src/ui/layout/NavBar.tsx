import React, { useCallback, useLayoutEffect, useState } from 'react';
import { Platform, StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Extrapolation,
  ReduceMotion,
  interpolate,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { withAlpha } from '@/ui/display/withAlpha';
import { Icon, type IconName } from '@/ui/Icon';
import { Badge } from '@/ui/primitives/Badge';
import { Glass } from '@/ui/primitives/Glass';
import { PressableScale } from '@/ui/primitives/PressableScale';
import { Text } from '@/ui/primitives/Text';
import { duration, easing, useTheme } from '@/ui/theme';

import { useScreenScroll } from './Screen';

/** The bar under the status bar: the mockup's nav is 100 pt with a 54 pt top, so 46 pt of bar. */
export const NAV_BAR_HEIGHT = 46;

/** How far the content must scroll before the glass and the inline title appear (the mockup's 60 pt). */
export const NAV_BAR_THRESHOLD = 60;

/** How far the large title scrolls before it has faded out. */
const LARGE_TITLE_FADE_DISTANCE = 44;

/** The soft edge under the glass, from the mockup's ".nav::before{inset:0 0 -18px 0}". */
const EDGE_FADE = 18;

const SIDE = 12;
const GAP = 8;
/** The inline title keeps clear of one 44 pt button on each side (the mockup's left and right 76). */
const MIN_TITLE_INSET = 76;

/** The fades are fades, so they keep playing under Reduce Motion (nothing travels). */
const FADE = { duration: duration.fade, easing: easing.ease, reduceMotion: ReduceMotion.Never };

/**
 * A button of the bar, drawn here from an icon so that a screen needs nothing else for the common cases (back, a
 * bell with a count, "Mark all read"). For anything richer, pass your own element as `leading` or `trailing`.
 */
export interface NavBarAction {
  /** What a screen reader says: the button has no words of its own when it has an icon. "Back", "Notifications, 3 unread". */
  label: string;
  /** The glyph. Without one the button shows its label as sky-coloured text ("Mark all read"). */
  icon?: IconName;
  onPress: () => void;
  /** A coral count on the corner of the button. */
  badge?: number;
  disabled?: boolean;
  testID?: string;
}

/** What goes at either end of the bar: your own element, one action, or a list of actions. */
export type NavBarSlot = React.ReactNode | NavBarAction | readonly NavBarAction[];

export interface NavBarProps {
  /** The screen's title. It is announced as a header. */
  title: string;
  /**
   * Shows the title big (34 pt Quiche Sans) under the bar. It scrolls with the content, and once it has gone the title
   * appears in the middle of the bar. Without it the title is in the middle of the bar from the start.
   */
  largeTitle?: boolean;
  /** A muted line under the large title. */
  subtitle?: string;
  leading?: NavBarSlot;
  trailing?: NavBarSlot;
  /** How far the content scrolls before the glass appears (default 60). */
  threshold?: number;
  testID?: string;
}

function isAction(value: unknown): value is NavBarAction {
  return typeof value === 'object' && value !== null && !React.isValidElement(value) && 'onPress' in value && 'label' in value;
}

/** The title block's height at the default text size, so that the first frame is close before the real size is measured. */
function estimateHeight(top: number, large: boolean, subtitle: boolean): number {
  // 6 above the title and its 39 pt line, then either 4, the 20 pt subtitle and 16 below it, or just 16.
  const titleBlock = large ? 6 + 39 + (subtitle ? 4 + 20 + 16 : 16) : 0;
  return top + NAV_BAR_HEIGHT + titleBlock;
}

function NavActionButton({ action }: { action: NavBarAction }) {
  const { color } = useTheme();
  const text = action.icon === undefined;

  return (
    <View testID={action.testID ?? 'nav-action'}>
      <PressableScale
        accessibilityLabel={action.label}
        disabled={action.disabled}
        onPress={action.onPress}
        scaleTo={0.92}
      >
        <Glass
          variant="soft"
          radius={22}
          style={{ minWidth: 44, height: 44 }}
          contentStyle={{ alignItems: 'center', justifyContent: 'center', paddingHorizontal: text ? 16 : 0 }}
        >
          {action.icon ? (
            <Icon name={action.icon} size={24} color={action.disabled ? color.muted : color.lagoon} />
          ) : (
            <Text role="subhead" tone={action.disabled ? 'muted' : 'skyInk'}>
              {action.label}
            </Text>
          )}
        </Glass>
      </PressableScale>
      {action.badge ? (
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{ position: 'absolute', top: -3, right: -5 }}
        >
          <Badge count={action.badge} />
        </View>
      ) : null}
    </View>
  );
}

function Slot({ value }: { value: NavBarSlot }) {
  if (value === undefined || value === null || value === false) return null;
  if (isAction(value)) return <NavActionButton action={value} />;
  if (Array.isArray(value) && value.length > 0 && value.every(isAction)) {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: GAP }}>
        {(value as readonly NavBarAction[]).map((action) => (
          <NavActionButton key={action.label} action={action} />
        ))}
      </View>
    );
  }
  return <>{value as React.ReactNode}</>;
}

/**
 * The top bar of a screen: a leading end, a title, a trailing end. Inside a Screen it floats over the content. With
 * `largeTitle` the title is big and scrolls away; once the content has scrolled past 60 pt a glass bar fades in
 * behind the buttons and the title moves into the middle of the bar. Outside a Screen (or on a screen that does not
 * scroll) it is a plain bar in the layout. The title is announced as a header, once, and always the copy that is on
 * screen: with a large title, the large one is the header until the content scrolls past the threshold, and then the
 * bar's copy is. Once the glass shows, the bar takes the touches on it, as a native bar does; at the top it lets them
 * through, so a pull to refresh can start on the large title.
 */
export function NavBar({ title, largeTitle = false, subtitle, leading, trailing, threshold = NAV_BAR_THRESHOLD, testID = 'nav-bar' }: NavBarProps) {
  const theme = useTheme();
  const { color, space } = theme;
  const insets = useSafeAreaInsets();
  const screen = useScreenScroll();
  const floating = screen !== null;
  const fallbackScroll = useSharedValue(0);
  const scrollY = screen?.scrollY ?? fallbackScroll;
  const reportNavHeight = screen?.reportNavHeight;

  const barBottom = insets.top + NAV_BAR_HEIGHT;
  const estimate = estimateHeight(insets.top, largeTitle, Boolean(subtitle));

  // Tell the Screen how much room the bar takes before the first paint, then correct it once it is measured.
  useLayoutEffect(() => {
    reportNavHeight?.(estimate);
  }, [reportNavHeight, estimate]);
  const onLayout = useCallback(
    (event: LayoutChangeEvent) => {
      reportNavHeight?.(event.nativeEvent.layout.height);
    },
    [reportNavHeight],
  );

  // The two ends can be any width; the inline title keeps clear of the wider one on both sides.
  const [leadingWidth, setLeadingWidth] = useState(0);
  const [trailingWidth, setTrailingWidth] = useState(0);
  const titleInset = Math.max(MIN_TITLE_INSET, SIDE + Math.max(leadingWidth, trailingWidth) + GAP);

  const scrolled = useDerivedValue(() => (scrollY.value > threshold ? 1 : 0));
  // The same state on the JS side, for what a screen reader can reach and for the touches on the bar.
  const [collapsed, setCollapsed] = useState(false);
  useAnimatedReaction(
    () => scrolled.value === 1,
    (now, previous) => {
      if (now !== previous) scheduleOnRN(setCollapsed, now);
    },
  );
  // With a large title, the copy on screen is the header: the large one at the top, the bar's once scrolled.
  const inlineIsHeader = !largeTitle || (floating && collapsed);
  // An opaque surface (Android, Reduce Transparency) is the page colour, so the bar and the fade under it are one
  // colour (the mockup's opaque --bg fallback, design review M6). The blurred one keeps the glass fill.
  const opaque = theme.reduceTransparency || Platform.OS !== 'ios';
  const glassStyle = useAnimatedStyle(() => ({ opacity: withTiming(scrolled.value, FADE) }));
  const inlineTitleStyle = useAnimatedStyle(() => ({ opacity: largeTitle ? withTiming(scrolled.value, FADE) : 1 }));
  const largeTitleStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [0, LARGE_TITLE_FADE_DISTANCE], [1, 0], Extrapolation.CLAMP),
    // The big title moves with the content, down while it is pulled and up while it is scrolled.
    transform: [{ translateY: -scrollY.value }],
  }));

  const container: StyleProp<ViewStyle> = [
    { paddingTop: barBottom },
    floating ? { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 20 } : null,
  ];

  return (
    <View testID={testID} pointerEvents="box-none" onLayout={floating ? onLayout : undefined} style={container}>
      {largeTitle ? (
        <Animated.View
          testID="nav-bar-large-title"
          pointerEvents="none"
          accessibilityElementsHidden={inlineIsHeader}
          importantForAccessibility={inlineIsHeader ? 'no-hide-descendants' : 'auto'}
          style={[{ paddingTop: 6, paddingHorizontal: 20 }, floating ? largeTitleStyle : null]}
        >
          <Text role="largeTitle" tone="lagoon" accessibilityRole={inlineIsHeader ? undefined : 'header'}>
            {title}
          </Text>
          {subtitle ? (
            <Text role="subhead" tone="muted" style={{ marginTop: 4, paddingBottom: space.lg }}>
              {subtitle}
            </Text>
          ) : (
            <View style={{ height: space.lg }} />
          )}
        </Animated.View>
      ) : null}

      {floating ? (
        <Animated.View
          testID="nav-bar-edge"
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[{ position: 'absolute', top: 0, left: 0, right: 0, height: barBottom + EDGE_FADE }, glassStyle]}
        >
          {/* A sheet-weight glass: it has no hairline, so nothing is drawn under the buttons (design review M6). */}
          <Glass
            testID="nav-bar-glass"
            variant="sheet"
            radius={0}
            shadow={false}
            style={[{ height: barBottom }, opaque ? { backgroundColor: color.bg } : null]}
          />
          <LinearGradient
            testID="nav-bar-fade"
            pointerEvents="none"
            colors={[withAlpha(color.bg, 0.8), withAlpha(color.bg, 0)]}
            style={{ height: EDGE_FADE }}
          />
        </Animated.View>
      ) : null}

      {floating ? (
        // Under the buttons: catches the touches on the scrolled bar so they do not press the row hidden under it.
        <View
          testID="nav-bar-shield"
          pointerEvents={collapsed ? 'auto' : 'none'}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{ position: 'absolute', top: 0, left: 0, right: 0, height: barBottom }}
        />
      ) : null}

      <View
        testID="nav-bar-row"
        pointerEvents="box-none"
        style={{
          position: 'absolute',
          top: insets.top,
          left: 0,
          right: 0,
          height: NAV_BAR_HEIGHT,
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: SIDE,
          gap: GAP,
        }}
      >
        <View testID="nav-bar-leading" pointerEvents="box-none" onLayout={(event) => setLeadingWidth(event.nativeEvent.layout.width)}>
          <Slot value={leading} />
        </View>
        <View style={{ flex: 1 }} pointerEvents="none" />
        <View testID="nav-bar-trailing" pointerEvents="box-none" onLayout={(event) => setTrailingWidth(event.nativeEvent.layout.width)}>
          <Slot value={trailing} />
        </View>
        <Animated.View
          testID="nav-bar-title"
          pointerEvents="none"
          accessibilityElementsHidden={!inlineIsHeader}
          importantForAccessibility={inlineIsHeader ? 'auto' : 'no-hide-descendants'}
          style={[
            StyleSheet.absoluteFill,
            { left: titleInset, right: titleInset, alignItems: 'center', justifyContent: 'center' },
            inlineTitleStyle,
          ]}
        >
          <Text role="body" weight="semibold" numberOfLines={1} accessibilityRole={inlineIsHeader ? 'header' : undefined}>
            {title}
          </Text>
        </Animated.View>
      </View>
    </View>
  );
}
