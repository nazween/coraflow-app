import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Extrapolation,
  ReduceMotion,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, isIconName, type IconName } from '@/ui/Icon';
import { Badge, Glass, PressableScale, Text } from '@/ui/primitives';
import { duration, easing, useTheme } from '@/ui/theme';

import { withAlpha } from '@/ui/feedback/alpha';

import { TAB_BAR_HEIGHT, TAB_BAR_PADDING, TAB_BAR_SIDE, tabBarBottom } from './metrics';
import { emitScrollToTop } from './tabBarEvents';

/** The mockup's lens: a 28 pt radius, lagoon at 8 percent; the tab's own bloom is the sky tint at 28 pt. */
const LENS_RADIUS = 28;
const LENS_ALPHA = 0.08;
const ICON_SIZE = 25;
/** The label is the caption role (13 pt Roboto Medium). A glyph is about 0.55 of its size wide on average, and the caption's tracking adds a little: 0.6 keeps a margin. */
const GLYPH_WIDTH = 0.6;
const LABEL_FONT_CAP = 1.6;
/** Room a label keeps on each side inside its tab before it counts as not fitting. */
const LABEL_SPARE = 8;
/** The bloom when a tab is pressed (".tab.press::before": .32 s). */
const BLOOM_MS = duration.morph;

export interface TabBarTab {
  /** The route name: "home", "feed", "apps", "inbox", "me". Also what the scroll to top event names. */
  key: string;
  label: string;
  /** The outline icon; the filled "<name>-f" one is used for the current tab when the set has it. */
  icon: IconName;
  /** A count on the corner of the icon (the Inbox's single badge). 0 or less shows nothing. */
  badge?: number;
  /** What a screen reader says instead of the label. A badge is added to it: "Inbox, 4 new". */
  accessibilityLabel?: string;
}

export interface TabBarViewProps {
  tabs: readonly TabBarTab[];
  /** The key of the current tab. */
  activeKey: string;
  /** A tab other than the current one was pressed. */
  onTabPress: (key: string) => void;
  /** The current tab was pressed again. The "scroll to top" event is sent as well; this is for anything more. */
  onActiveTabPress?: (key: string) => void;
  onTabLongPress?: (key: string) => void;
  /** Distance from the bottom of the screen. Default: 22 pt, or the bottom inset less 12 pt where that is more. */
  bottom?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** The filled icon of a tab's current state, when the icon set has one. */
export function activeIconFor(icon: IconName): IconName {
  const filled = `${icon}-f`;
  return isIconName(filled) ? filled : icon;
}

/** What a screen reader says for a tab: its label, and the count when there is one. */
export function tabSpokenLabel(tab: Pick<TabBarTab, 'label' | 'badge' | 'accessibilityLabel'>): string {
  const base = tab.accessibilityLabel ?? tab.label;
  return tab.badge && tab.badge > 0 ? `${base}, ${tab.badge > 99 ? 'more than 99' : tab.badge} new` : base;
}

/**
 * Whether every label fits its tab at the current text size. The label is 13 pt and grows with the phone's text size
 * up to 1.6 times; when the widest one would be wider than its tab, all labels are hidden together and the icons stay.
 */
export function labelsFit(labels: readonly string[], tabWidth: number, fontScale: number, fontSize: number): boolean {
  if (tabWidth <= 0 || labels.length === 0) return true;
  const widest = Math.max(...labels.map((label) => label.length));
  const size = fontSize * Math.min(Math.max(fontScale, 1), LABEL_FONT_CAP);
  return widest * size * GLYPH_WIDTH <= tabWidth - LABEL_SPARE;
}

interface TabButtonProps {
  tab: TabBarTab;
  active: boolean;
  showLabel: boolean;
  onPress: () => void;
  onLongPress?: () => void;
}

function TabButton({ tab, active, showLabel, onPress, onLongPress }: TabButtonProps) {
  const theme = useTheme();
  const bloom = useSharedValue(0);
  const tone = active ? 'lagoon' : 'muted';
  const ink = theme.color[tone];

  const bloomStyle = useAnimatedStyle(() => ({
    opacity: interpolate(bloom.value, [0, 0.35, 1], [0, 1, 0], Extrapolation.CLAMP),
    transform: [{ scale: interpolate(bloom.value, [0, 0.35, 1], [0.8, 1.06, 1.12], Extrapolation.CLAMP) }],
  }));

  const handlePress = () => {
    if (!theme.reduceMotion) {
      bloom.set(0);
      bloom.set(withTiming(1, { duration: BLOOM_MS, easing: easing.ease, reduceMotion: ReduceMotion.Never }));
    }
    onPress();
  };

  return (
    <PressableScale
      testID={`tab-${tab.key}`}
      accessibilityRole="tab"
      accessibilityLabel={tabSpokenLabel(tab)}
      accessibilityState={{ selected: active }}
      scaleTo={1}
      onPress={handlePress}
      onLongPress={onLongPress}
      style={styles.tab}
    >
      {/* The sky bloom behind the tab when it is pressed. */}
      <Animated.View
        testID={`tab-${tab.key}-bloom`}
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { borderRadius: LENS_RADIUS, backgroundColor: theme.color.skyTint }, bloomStyle]}
      />
      <Icon name={active ? activeIconFor(tab.icon) : tab.icon} size={ICON_SIZE} color={ink} />
      {showLabel ? (
        <Text role="caption" tone={tone} numberOfLines={1} maxFontSizeMultiplier={LABEL_FONT_CAP} style={styles.label}>
          {tab.label}
        </Text>
      ) : null}
      <Badge count={tab.badge} style={styles.badge} testID={`tab-${tab.key}-badge`} />
    </PressableScale>
  );
}

/**
 * The floating glass tab bar: five tabs in a pill 66 pt high, 14 pt in from the sides, with a lens that slides under the
 * current tab, a filled icon for it, an optional badge on any tab, and a sky bloom on press. Pressing the tab you are on
 * sends the "scroll to top" event (see useScrollToTopOnTabPress). When the phone's text size makes the labels too wide
 * for their tabs, they are hidden together and the icons stay; every tab keeps its accessibility label.
 */
export function TabBarView({
  tabs,
  activeKey,
  onTabPress,
  onActiveTabPress,
  onTabLongPress,
  bottom,
  style,
  testID = 'tab-bar',
}: TabBarViewProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const measured = useRef(false);
  const lens = useSharedValue(0);

  const count = Math.max(1, tabs.length);
  const index = Math.max(0, tabs.findIndex((tab) => tab.key === activeKey));
  const tabWidth = width > 0 ? (width - TAB_BAR_PADDING * 2) / count : 0;
  const showLabels = labelsFit(
    tabs.map((tab) => tab.label),
    tabWidth,
    fontScale,
    theme.type.caption.fontSize,
  );

  // The lens follows the current tab: it slides in 340 ms on the ease curve, and jumps under Reduce Motion or on first layout.
  useEffect(() => {
    if (tabWidth <= 0) return;
    const to = index * tabWidth;
    if (!measured.current || theme.reduceMotion) {
      lens.value = to;
      measured.current = true;
      return;
    }
    lens.value = withTiming(to, { duration: duration.standard, easing: easing.ease, reduceMotion: ReduceMotion.Never });
  }, [index, tabWidth, theme.reduceMotion, lens]);

  const lensStyle = useAnimatedStyle(() => ({ transform: [{ translateX: lens.value }] }));

  const press = (tab: TabBarTab) => {
    if (tab.key === activeKey) {
      emitScrollToTop(tab.key);
      onActiveTabPress?.(tab.key);
    } else {
      onTabPress(tab.key);
    }
  };

  return (
    <Glass
      variant="bar"
      radius={theme.radius.tabbar}
      testID={testID}
      accessibilityRole="tablist"
      accessibilityLabel="Tab bar"
      style={[
        styles.bar,
        { left: TAB_BAR_SIDE, right: TAB_BAR_SIDE, bottom: bottom ?? tabBarBottom(insets.bottom), height: TAB_BAR_HEIGHT },
        style,
      ]}
      contentStyle={styles.content}
      onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
    >
      <Animated.View
        testID={`${testID}-lens`}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.lens,
          { width: tabWidth, borderRadius: LENS_RADIUS, backgroundColor: withAlpha(theme.color.lagoon, LENS_ALPHA) },
          lensStyle,
        ]}
      />
      {tabs.map((tab) => (
        <TabButton
          key={tab.key}
          tab={tab}
          active={tab.key === activeKey}
          showLabel={showLabels}
          onPress={() => press(tab)}
          onLongPress={onTabLongPress ? () => onTabLongPress(tab.key) : undefined}
        />
      ))}
    </Glass>
  );
}

// ------------------------------------------------------------------------------------------------ expo-router

/** The icon of each of the five tabs, by route name. A route with no entry here shows a dashed circle. */
export const TAB_ICONS: Readonly<Record<string, IconName>> = {
  home: 'home',
  feed: 'feed',
  apps: 'apps',
  inbox: 'inbox',
  me: 'me',
};

/**
 * The part of the navigator's tab bar props that TabBar reads. BottomTabBarProps from React Navigation (which expo-router's
 * Tabs passes to `tabBar`) fits it as it is; spelling it out keeps this folder free of navigation imports.
 */
export interface TabBarProps {
  state: { index: number; routes: readonly { key: string; name: string; params?: object }[] };
  descriptors: Readonly<
    Record<
      string,
      {
        options: {
          title?: string;
          tabBarLabel?: unknown;
          tabBarBadge?: number | string;
          tabBarAccessibilityLabel?: string;
        };
      }
    >
  >;
  navigation: {
    // The answer is typed loosely because React Navigation's depends on the event; `wasPrevented` reads what is needed.
    emit(event: { type: 'tabPress' | 'tabLongPress'; target?: string; canPreventDefault?: boolean }): unknown;
    navigate(name: string, params?: object): void;
  };
  /** Distance from the bottom of the screen; see TabBarView. */
  bottom?: number;
  style?: StyleProp<ViewStyle>;
}

function wasPrevented(event: unknown): boolean {
  return typeof event === 'object' && event !== null && (event as { defaultPrevented?: boolean }).defaultPrevented === true;
}

function badgeNumber(value: number | string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const n = typeof value === 'number' ? value : Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * The drop-in tab bar for expo-router's Tabs. The routes are the tabs, in order; each takes its label from
 * `options.title` (or `tabBarLabel` when that is a string), its count from `options.tabBarBadge` and its icon from
 * TAB_ICONS by route name.
 *
 *   <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false }}>
 *     <Tabs.Screen name="home" options={{ title: 'Home' }} />
 *     <Tabs.Screen name="inbox" options={{ title: 'Inbox', tabBarBadge: inboxCount }} />
 *   </Tabs>
 *
 * It does what the system tab bar does: pressing a tab sends React Navigation's `tabPress` (a screen may cancel it),
 * and pressing the current tab does not navigate but sends the "scroll to top" event. The bar floats over the screens,
 * so scrolling screens pad their bottom by tabBarClearance().
 */
export function TabBar({ state, descriptors, navigation, bottom, style }: TabBarProps) {
  const tabs: TabBarTab[] = state.routes.map((route) => {
    const options = descriptors[route.key]?.options ?? {};
    return {
      key: route.name,
      label: typeof options.tabBarLabel === 'string' ? options.tabBarLabel : (options.title ?? route.name),
      icon: TAB_ICONS[route.name] ?? 'circle-dash',
      badge: badgeNumber(options.tabBarBadge),
      accessibilityLabel: options.tabBarAccessibilityLabel,
    };
  });
  const active = state.routes[state.index];

  const routeOf = (key: string) => state.routes.find((route) => route.name === key);

  return (
    <TabBarView
      tabs={tabs}
      activeKey={active?.name ?? ''}
      bottom={bottom}
      style={style}
      onTabPress={(key) => {
        const route = routeOf(key);
        if (!route) return;
        const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
        if (!wasPrevented(event)) navigation.navigate(route.name, route.params);
      }}
      onActiveTabPress={(key) => {
        const route = routeOf(key);
        // The navigator's own listeners (React Navigation's useScrollToTop) get the same event.
        if (route) navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
      }}
      onTabLongPress={(key) => {
        const route = routeOf(key);
        if (route) navigation.emit({ type: 'tabLongPress', target: route.key });
      }}
    />
  );
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', zIndex: 30 },
  content: { flexDirection: 'row', padding: TAB_BAR_PADDING },
  lens: { position: 'absolute', top: TAB_BAR_PADDING, bottom: TAB_BAR_PADDING, left: TAB_BAR_PADDING },
  tab: {
    flex: 1,
    minHeight: 44,
    borderRadius: LENS_RADIUS,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    zIndex: 1,
  },
  label: { textAlign: 'center' },
  badge: { position: 'absolute', top: 2, left: '50%', marginLeft: 4, transform: [{ scale: 0.92 }] },
});
