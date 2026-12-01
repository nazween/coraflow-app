import React, { useEffect } from 'react';
import { RefreshControl, ScrollView, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassButton, NAV_BAR_HEIGHT, Text, useTheme } from '@/ui';
import { duration, easing } from '@/ui/theme';

/** ".ap-dscroll": 140 pt of room under the scroll for the floating footer. */
export const FOOTER_ROOM = 140;
/** ".ap-inner": the detail grows from 0.97 to full size in 340 ms, and fades in over 220 ms after a 50 ms wait. */
const ZOOM_FROM = 0.97;
const FADE_MS = 220;
const FADE_DELAY_MS = 50;

/**
 * The options for the route that shows a `ModalDetail` (give them to its `Stack.Screen`): a full-screen modal with no
 * navigator header, faded in by the router (on iOS a cross-dissolve). A full-screen modal takes the screen behind it out of
 * what VoiceOver and TalkBack read, which a transparent one would not. The zoom (0.97 to 1, 340 ms) is drawn by
 * `ModalDetail` itself; under Reduce Motion it is a plain fade. The Android back button and the iOS swipe close the route as
 * for any modal. This file does not import expo-router, so the object is a plain constant.
 */
export const MODAL_DETAIL_SCREEN_OPTIONS = {
  headerShown: false,
  presentation: 'fullScreenModal',
  animation: 'fade',
} as const;

export interface ModalDetailProps {
  /** The title in the middle of the bar: "Exit pass". */
  title: string;
  /** The Close button (an x, not a back chevron) was pressed. Close the route here (`router.back()`). */
  onClose: () => void;
  /** What a screen reader says for the Close button. Default "Close"; the mockup says "Close exit pass". */
  closeLabel?: string;
  /** The detail: a PersonHeader, an OutBackCard, a FactsCard, an ApprovalRoute. It scrolls. */
  children?: React.ReactNode;
  /**
   * Floats over the bottom of the screen, usually an `ApproveBar`. It places itself (the bar is absolute); the scroll area
   * is padded by `footerRoom` so the last card can be scrolled clear of it.
   */
  footer?: React.ReactNode;
  /** Room left under the content for the footer. Default 140 pt (the mockup's). Without a footer: the bottom safe area. */
  footerRoom?: number;
  /** Pull to refresh. The spinner shows while the promise it returns is pending, or follows `refreshing`. */
  onRefresh?: () => void | Promise<unknown>;
  refreshing?: boolean;
  /** Turn the entrance zoom off (a story, a test). Default true. */
  animateIn?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * The mockup's ".ap-detail": a full-screen modal detail that a list row opens. It has a solid navigation bar with a Close
 * button on the left (an x: this is a short task, not a step deeper), the title in the middle, a scroll area with room under it
 * for a floating footer, and the footer itself. The row "zooms" to the detail: the route fades in and the content grows from
 * 0.97 to full size over 340 ms; under Reduce Motion it only fades.
 */
export function ModalDetail({
  title,
  onClose,
  closeLabel = 'Close',
  children,
  footer,
  footerRoom = FOOTER_ROOM,
  onRefresh,
  refreshing,
  animateIn = true,
  style,
  testID = 'modal-detail',
}: ModalDetailProps) {
  const { color, space, reduceMotion } = useTheme();
  const insets = useSafeAreaInsets();
  const zoom = useSharedValue(animateIn && !reduceMotion ? ZOOM_FROM : 1);
  const fade = useSharedValue(animateIn ? 0 : 1);
  const [pending, setPending] = React.useState(false);

  useEffect(() => {
    if (!animateIn) return;
    const timing = (ms: number) => ({ duration: ms, easing: easing.ease, reduceMotion: ReduceMotion.Never });
    if (reduceMotion) {
      zoom.set(1);
      fade.set(withTiming(1, timing(duration.fade)));
      return;
    }
    zoom.set(withTiming(1, timing(duration.standard)));
    fade.set(withDelay(FADE_DELAY_MS, withTiming(1, timing(FADE_MS))));
  }, [animateIn, reduceMotion, zoom, fade]);

  const entrance = useAnimatedStyle(() => ({ opacity: fade.value, transform: [{ scale: zoom.value }] }));

  const refresh = () => {
    const result = onRefresh?.();
    if (refreshing === undefined && result && typeof (result as Promise<unknown>).then === 'function') {
      setPending(true);
      const done = () => setPending(false);
      (result as Promise<unknown>).then(done, done);
    }
  };

  return (
    <Animated.View
      testID={testID}
      style={[{ flex: 1, backgroundColor: color.bg }, entrance, style]}
    >
      {/* A solid bar (the mockup's ".nav.solid"): the page colour all the way up through the status bar. */}
      <View
        testID={`${testID}-bar`}
        style={{
          paddingTop: insets.top,
          backgroundColor: color.bg,
          zIndex: 20,
        }}
      >
        <View style={{ height: NAV_BAR_HEIGHT, justifyContent: 'center', paddingHorizontal: space.gutter }}>
          <Text
            role="callout"
            tone="lagoon"
            accessibilityRole="header"
            numberOfLines={1}
            style={{ textAlign: 'center', marginHorizontal: space.hit + space.sm }}
          >
            {title}
          </Text>
          <View style={{ position: 'absolute', left: space.gutter, top: (NAV_BAR_HEIGHT - space.hit) / 2 }}>
            <GlassButton testID={`${testID}-close`} icon="x" accessibilityLabel={closeLabel} onPress={onClose} />
          </View>
        </View>
      </View>

      <ScrollView
        testID={`${testID}-scroll`}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={{ paddingTop: space.sm, paddingBottom: footer ? footerRoom : insets.bottom + space.xl }}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={refreshing ?? pending}
              onRefresh={refresh}
              tintColor={color.muted}
              colors={[color.skyInk]}
              progressBackgroundColor={color.card}
            />
          ) : undefined
        }
      >
        {children}
      </ScrollView>
      {footer}
    </Animated.View>
  );
}
