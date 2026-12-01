import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, StyleSheet, View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedScrollHandler, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/ui/theme';

/** The room a screen leaves under its content for the floating tab bar (the mockup's ".scroll{padding-bottom:124px}"). */
export const TAB_BAR_CLEARANCE = 124;

export type ScreenEdge = 'top' | 'bottom' | 'left' | 'right';

const ALL_EDGES: readonly ScreenEdge[] = ['top', 'bottom', 'left', 'right'];

/** How the Screen holds its content: it scrolls it (true), lays it out fixed (false), or leaves the scrolling to a list ("list"). */
export type ScreenScrollMode = boolean | 'list';

type Insets = { top: number; bottom: number; left: number; right: number };

/** Every padding key a style can carry; the Screen resolves them per edge and adds its insets. */
const PADDING_KEYS = [
  'padding',
  'paddingVertical',
  'paddingHorizontal',
  'paddingTop',
  'paddingBottom',
  'paddingLeft',
  'paddingRight',
  'paddingStart',
  'paddingEnd',
  'paddingBlock',
  'paddingBlockStart',
  'paddingBlockEnd',
  'paddingInline',
  'paddingInlineStart',
  'paddingInlineEnd',
] as const;

function addInset(inset: number, own: DimensionValue | undefined): DimensionValue {
  if (own === undefined || own === null) return inset;
  // A percentage or "auto" cannot be added to; the caller's value stands.
  return typeof own === 'number' ? inset + own : own;
}

/**
 * The caller's content style with the Screen's insets added to its padding. React Native lets a specific edge win over
 * paddingHorizontal and padding whatever the order, so the Screen cannot simply put its edges first: it resolves the
 * caller's padding for each edge (edge, then the axis, then padding) and writes the four edges with the inset added.
 */
function withInsets(style: StyleProp<ViewStyle>, insets: Insets): ViewStyle {
  const flat: ViewStyle = { ...(StyleSheet.flatten(style) ?? {}) };
  const own = flat as Record<(typeof PADDING_KEYS)[number], DimensionValue | undefined>;
  const top = own.paddingTop ?? own.paddingBlockStart ?? own.paddingVertical ?? own.paddingBlock ?? own.padding;
  const bottom = own.paddingBottom ?? own.paddingBlockEnd ?? own.paddingVertical ?? own.paddingBlock ?? own.padding;
  const left = own.paddingLeft ?? own.paddingStart ?? own.paddingInlineStart ?? own.paddingHorizontal ?? own.paddingInline ?? own.padding;
  const right = own.paddingRight ?? own.paddingEnd ?? own.paddingInlineEnd ?? own.paddingHorizontal ?? own.paddingInline ?? own.padding;
  for (const key of PADDING_KEYS) delete (flat as Record<string, unknown>)[key];
  return {
    ...flat,
    paddingTop: addInset(insets.top, top),
    paddingBottom: addInset(insets.bottom, bottom),
    paddingLeft: addInset(insets.left, left),
    paddingRight: addInset(insets.right, right),
  };
}

/** What a Screen shares with the NavBar in it, and with a list that scrolls for it. */
export interface ScreenScroll {
  /** How far the content is scrolled, in points; 0 at the top, negative while pulling down. Written on the UI thread. */
  scrollY: SharedValue<number>;
  /**
   * Pass it as `onScroll` of an Animated scroller (an Animated.FlatList, an animated FlashList) so that the NavBar
   * follows a list the Screen does not scroll itself.
   */
  scrollHandler: ReturnType<typeof useAnimatedScrollHandler>;
  /** The height of the NavBar floating over the content, 0 without a NavBar. A list gives it to its RefreshControl as `progressViewOffset`. */
  navHeight: number;
  /**
   * What a list that scrolls by itself (`scroll="list"`) pads its content by, so that its first row starts under the
   * bar and its last one clears the tab bar while the list itself runs under both: `top` is the NavBar's height (or
   * the top safe area without a bar), `bottom` is the bottom safe area plus `bottomInset`. Both follow `edges`. Add
   * them to the list's `contentContainerStyle` padding. In the other modes the Screen has already padded by them.
   */
  contentInset: { top: number; bottom: number };
  /** Called by the NavBar with the height it takes. */
  reportNavHeight: (height: number) => void;
}

const ScreenContext = createContext<ScreenScroll | null>(null);

/** The Screen around the caller, or null outside one (a NavBar then lays out as a plain bar). */
export function useScreenScroll(): ScreenScroll | null {
  return useContext(ScreenContext);
}

export interface ScreenProps {
  children?: React.ReactNode;
  /**
   * The bar at the top: a <NavBar />. It floats over the content, which starts under it, and it follows the scroll
   * (large title, glass after 60 pt). It also takes the top safe area, so the Screen does not pad the top for it.
   */
  navBar?: React.ReactNode;
  /**
   * How the content is held:
   *  - true (default): the Screen scrolls it, padded for the bar and the safe areas.
   *  - false: a fixed layout, padded the same way, that does not scroll.
   *  - "list": a list that scrolls by itself (an Animated.FlatList, an animated FlashList). The Screen pads only the
   *    sides, so the list runs under the NavBar and the tab bar; the list pads its own content by
   *    `useScreenScroll().contentInset` and passes `scrollHandler` as its `onScroll`. `onRefresh` is then the list's job.
   */
  scroll?: ScreenScrollMode;
  /**
   * Turns on pull to refresh. If it returns a promise and `refreshing` is not given, the spinner shows until the
   * promise settles. A rejection is the caller's business: the spinner just stops.
   */
  onRefresh?: () => void | Promise<unknown>;
  /** Controls the spinner yourself, for example from a query's isRefetching. */
  refreshing?: boolean;
  /** The safe-area edges to leave free (default all four). The top is left to the NavBar when there is one. */
  edges?: readonly ScreenEdge[];
  /** Extra room under the content, past the bottom safe area. Tab screens give TAB_BAR_CLEARANCE. Default 0. */
  bottomInset?: number;
  /**
   * Style of the content: gap, horizontal padding. Any padding here (padding, paddingHorizontal, paddingTop...) is
   * added to the room the Screen leaves for the bar and the safe areas, so `{ paddingHorizontal: 16 }` gives 16 pt
   * of gutter in portrait and 16 more than the notch in landscape. To drop a safe area, leave it out of `edges`.
   */
  contentContainerStyle?: StyleProp<ViewStyle>;
  /** Style of the screen itself, for a different background. */
  style?: StyleProp<ViewStyle>;
  /** For tests and "scroll to top" on a tab press. */
  scrollRef?: React.Ref<Animated.ScrollView>;
  testID?: string;
}

/**
 * The frame of every screen: the grouped-list background, the safe areas, an optional scroll with pull to refresh,
 * and the slot for the NavBar. The NavBar is drawn over the content and the content is padded by the bar's height, so
 * the first card starts below the title and slides up under the glass when the user scrolls.
 */
export function Screen({
  children,
  navBar,
  scroll = true,
  onRefresh,
  refreshing,
  edges = ALL_EDGES,
  bottomInset = 0,
  contentContainerStyle,
  style,
  scrollRef,
  testID = 'screen',
}: ScreenProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const scrollY = useSharedValue(0);
  const scrollHandler = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });
  const [reported, setReported] = useState(0);
  const reportNavHeight = useCallback((height: number) => {
    setReported((current) => (Math.abs(current - height) < 0.5 ? current : height));
  }, []);

  const hasNavBar = navBar !== undefined && navBar !== null && navBar !== false;
  const navHeight = hasNavBar ? reported : 0;
  const has = (edge: ScreenEdge) => edges.includes(edge);
  const topPadding = hasNavBar ? navHeight : has('top') ? insets.top : 0;
  const bottomPadding = (has('bottom') ? insets.bottom : 0) + bottomInset;

  // Pull to refresh: a promise from onRefresh drives the spinner unless the caller drives it.
  const [pending, setPending] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const handleRefresh = useCallback(() => {
    const result = onRefresh?.();
    if (refreshing === undefined && result && typeof (result as Promise<unknown>).then === 'function') {
      setPending(true);
      const done = () => {
        if (alive.current) setPending(false);
      };
      (result as Promise<unknown>).then(done, done);
    }
  }, [onRefresh, refreshing]);

  const value = useMemo<ScreenScroll>(
    () => ({ scrollY, scrollHandler, navHeight, contentInset: { top: topPadding, bottom: bottomPadding }, reportNavHeight }),
    [scrollY, scrollHandler, navHeight, topPadding, bottomPadding, reportNavHeight],
  );

  const list = scroll === 'list';
  const contentStyle = withInsets(contentContainerStyle, {
    // A list runs under the bar and the tab bar, so it pads its own content (contentInset) and the body only the sides.
    top: list ? 0 : topPadding,
    bottom: list ? 0 : bottomPadding,
    left: has('left') ? insets.left : 0,
    right: has('right') ? insets.right : 0,
  });

  return (
    <ScreenContext.Provider value={value}>
      <View testID={testID} style={[{ flex: 1, backgroundColor: theme.color.bg }, style]}>
        {/* The bar comes first so that a screen reader reads it first; its zIndex draws it over the content. */}
        {hasNavBar ? navBar : null}
        {scroll === true ? (
          <Animated.ScrollView
            ref={scrollRef}
            testID="screen-scroll"
            onScroll={scrollHandler}
            scrollEventThrottle={16}
            showsVerticalScrollIndicator={false}
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
            contentInsetAdjustmentBehavior="never"
            style={{ flex: 1 }}
            contentContainerStyle={contentStyle}
            refreshControl={
              onRefresh ? (
                <RefreshControl
                  refreshing={refreshing ?? pending}
                  onRefresh={handleRefresh}
                  tintColor={theme.color.muted}
                  colors={[theme.color.skyInk]}
                  progressBackgroundColor={theme.color.card}
                  progressViewOffset={navHeight}
                />
              ) : undefined
            }
          >
            {children}
          </Animated.ScrollView>
        ) : (
          <View testID="screen-body" style={[{ flex: 1 }, contentStyle]}>
            {children}
          </View>
        )}
      </View>
    </ScreenContext.Provider>
  );
}
