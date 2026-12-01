import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Keyboard,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
  type AccessibilityActionEvent,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type Text as NativeText,
} from 'react-native';
import { Gesture, GestureDetector, ScrollView as GestureScrollView } from 'react-native-gesture-handler';
import Animated, {
  Extrapolation,
  ReduceMotion,
  cancelAnimation,
  interpolate,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { Icon } from '@/ui/Icon';
import { Glass, PressableScale, Text } from '@/ui/primitives';
import { duration, easing, useTheme } from '@/ui/theme';

import { useKeyboardHeight } from './keyboard';
import { SHEET_GAP } from './metrics';
import { FOCUS_INTO_SHEET_MS, focusNode, type SheetDetent, type SheetEntry } from './overlayStore';
import { SheetContext } from './Sheet';

/** From the mockup's drag rules: a drag of 100 pt below the lowest detent, or a flick faster than 0.9 pt/ms, closes. */
export const CLOSE_DRAG = 100;
export const CLOSE_VELOCITY = 900;
/** An upward flick faster than 0.5 pt/ms goes to the large detent. */
const FLICK_UP = 500;
/** How far a pull on the content must go before it takes over from the scroll (the mockup's 8 pt). */
const BODY_SLOP = 8;
/** The mockup's grabber: a 160 x 44 touch area holding a 38 x 5 bar, overlapping the header by 12 pt. */
const GRABBER_WIDTH = 160;
const GRABBER_HEIGHT = 44;
const GRABBER_OVERLAP = 12;
const GRABBER_BAR_WIDTH = 38;
const GRABBER_BAR_HEIGHT = 5;
/** Opacity of the grabber bar: the mockup's lagoon at 30 percent. */
const GRABBER_OPACITY = 0.3;
/** Header padding from the mockup's ".sheet-head" (0 14 10 22) and the body's (6 20 30). */
const HEAD_LEFT = 22;
const HEAD_RIGHT = 14;
const HEAD_BOTTOM = 10;
const BODY_TOP = 6;
const BODY_SIDE = 20;
const BODY_BOTTOM = 30;
/** The sheet starts this far below the screen edge so its shadow is out of sight too (the mockup's "+ 12"). */
const HIDE_MARGIN = 12;
/** VoiceOver is sent into the sheet once the rise is nearly done (the mockup focuses at 320 ms). */
export { FOCUS_INTO_SHEET_MS };

const FIT = 0;
const LARGE = 1;

const timing = { duration: duration.sheet, easing: easing.sheet, reduceMotion: ReduceMotion.Never };
const fadeTiming = { duration: duration.fade, easing: easing.ease, reduceMotion: ReduceMotion.Never };

export interface SheetSurfaceProps {
  entry: SheetEntry;
  /** The exit is playing. */
  closing: boolean;
  /** A request from code to move to a detent. */
  snap: { id: number; detent: SheetDetent; n: number } | null;
  /** The person closed it: scrim, swipe, close button, accessibility escape. */
  onClose: () => void;
  /**
   * Whether this layer is the modal view for screen readers. Default true; the host turns it off while an action sheet is
   * open above it, so that only the top layer is modal.
   */
  modal?: boolean;
}

/**
 * One open sheet: the scrim and the glass panel with its grabber, header and scrolling content. The panel is as tall
 * as the screen allows (under the status bar, 8 pt from the other edges) and is moved down with a transform, so a
 * "fit" sheet shows only its content and a "large" one all of it; dragging the grabber or the header moves it between
 * the detents or off the screen, and so does pulling down on the content while it is scrolled to the top.
 *
 * Reduce Motion: no travel; the sheet fades in and out where it is. The keyboard lifts the sheet by its own height as
 * far as the top allows and is shortened by the same height, so its content always ends above the keyboard and what
 * does not fit there scrolls.
 */
export function SheetSurface({ entry, closing, snap, onClose, modal = true }: SheetSurfaceProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const { reduceMotion } = theme;

  const top = insets.top + SHEET_GAP;
  const maxHeight = Math.max(0, windowHeight - top - SHEET_GAP);
  const closedY = maxHeight + HIDE_MARGIN;

  const canFit = entry.detents.includes('fit');
  const canLarge = entry.detents.includes('large');
  const resizable = canFit && canLarge;
  const dismissible = entry.dismissible;
  const draggable = dismissible || resizable;

  const keyboard = useKeyboardHeight();
  // Where the panel's top edge is, below its highest position: 0 is the large detent, closedY is off screen.
  const position = useSharedValue(closedY);
  const fade = useSharedValue(reduceMotion ? 0 : 1);
  const headerHeight = useSharedValue(0);
  const contentHeight = useSharedValue(0);
  const scrollY = useSharedValue(0);
  const detent = useSharedValue(entry.initialDetent === 'large' ? LARGE : FIT);
  const isClosing = useSharedValue(false);
  const dragging = useSharedValue(false);
  const engaged = useSharedValue(false);
  const dragBase = useSharedValue(0);
  const dragOrigin = useSharedValue(0);
  const [detentName, setDetentName] = useState<SheetDetent>(entry.initialDetent);
  const scrollRef = useRef<GestureScrollView>(null);
  const titleRef = useRef<NativeText>(null);
  const grabberRef = useRef<View>(null);
  const closeRef = useRef<View>(null);

  // What the content needs when nothing is scrolled: header plus content, never more than the screen allows. 0 until both
  // have been measured, so the panel waits below the screen instead of rising to a wrong height.
  const fitHeight = useDerivedValue(() =>
    headerHeight.value > 0 && contentHeight.value > 0 ? Math.min(maxHeight, headerHeight.value + contentHeight.value) : 0,
  );

  const move = (to: number) => {
    'worklet';
    position.set(reduceMotion ? to : withTiming(to, timing));
  };

  const goTo = (name: SheetDetent) => {
    'worklet';
    const large = name === 'large';
    detent.set(large ? LARGE : FIT);
    move(large ? 0 : Math.min(maxHeight, Math.max(0, maxHeight - fitHeight.value)));
  };

  // Called from the gestures' worklets. The host passes an onClose that only changes with the sheet, so the gestures are
  // not rebuilt on every render.
  const requestClose = useCallback(() => onClose(), [onClose]);

  // Rise when opened.
  useEffect(() => {
    if (reduceMotion) fade.set(withTiming(1, fadeTiming));
    goTo(entry.initialDetent);
    // Once, when the sheet appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Screen reader focus goes into the sheet once it has risen, to the first thing that can be read: the title, else the
  // grabber (when it can resize the sheet), else the close button. A sheet with none of them leaves focus to the system.
  // A sheet that starts to close before then does not take focus.
  useEffect(() => {
    if (closing) return undefined;
    const timer = setTimeout(() => {
      if (titleRef.current) focusNode(titleRef);
      else if (resizable) focusNode(grabberRef);
      else focusNode(closeRef);
    }, FOCUS_INTO_SHEET_MS);
    return () => clearTimeout(timer);
    // Only when it appears and when it starts to close.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closing]);

  // The content grew or shrank (or was measured for the first time) while resting on the fit detent: follow it.
  useAnimatedReaction(
    () => fitHeight.value,
    (now, previous) => {
      if (now === previous || dragging.value || isClosing.value) return;
      if (detent.value === FIT) goTo('fit');
    },
    [maxHeight, reduceMotion],
  );

  // Exit.
  useEffect(() => {
    if (!closing) return;
    isClosing.set(true);
    Keyboard.dismiss();
    if (reduceMotion) fade.set(withTiming(0, fadeTiming));
    else position.set(withTiming(closedY, timing));
    // Only when the closing flag turns on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closing]);

  // A request from code to change detent: the name the grabber reports follows it at once, and the panel moves after.
  const [handledSnap, setHandledSnap] = useState(snap?.n ?? 0);
  if (snap && snap.id === entry.id && snap.n !== handledSnap) {
    setHandledSnap(snap.n);
    setDetentName(snap.detent);
  }
  useEffect(() => {
    if (!snap || snap.id !== entry.id) return;
    goTo(snap.detent);
    // Only when a new request arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap]);

  const settle = (velocityY: number) => {
    'worklet';
    const y = position.value;
    const fitY = Math.min(maxHeight, Math.max(0, maxHeight - fitHeight.value));
    const lowest = canFit ? fitY : 0;
    if (dismissible && (y > lowest + CLOSE_DRAG || velocityY > CLOSE_VELOCITY)) {
      scheduleOnRN(requestClose);
      return;
    }
    const large = !canFit || (canLarge && (velocityY < -FLICK_UP || y < fitY / 2));
    detent.set(large ? LARGE : FIT);
    scheduleOnRN(setDetentName, large ? 'large' : 'fit');
    move(large ? 0 : lowest);
  };

  const drag = (translationY: number) => {
    'worklet';
    const highest = canLarge ? 0 : Math.min(maxHeight, Math.max(0, maxHeight - fitHeight.value));
    let next = dragBase.value + translationY - dragOrigin.value;
    // Rubber band past the highest detent, as the mockup does.
    if (next < highest) next = highest - Math.sqrt(highest - next) * 3;
    // A sheet that cannot be closed does not follow the finger down past its lowest detent.
    if (!dismissible) {
      const lowest = canFit ? Math.min(maxHeight, Math.max(0, maxHeight - fitHeight.value)) : 0;
      if (next > lowest) next = lowest + Math.sqrt(next - lowest) * 3;
    }
    position.set(next);
  };

  // One pan for the grabber and header, one for the content. Both move the same panel.
  const headerPan = useMemo(
    () =>
      Gesture.Pan()
        .withTestId('sheet-header-pan')
        .enabled(draggable)
        .activeOffsetY([-4, 4])
        .onStart(() => {
          cancelAnimation(position);
          dragBase.value = position.value;
          dragOrigin.value = 0;
          engaged.value = true;
          dragging.value = true;
        })
        .onUpdate((event) => {
          if (engaged.value) drag(event.translationY);
        })
        .onFinalize((event) => {
          if (engaged.value) settle(event.velocityY);
          engaged.value = false;
          dragging.value = false;
        }),
    // The worklets close over the values below; rebuild the gesture when one changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draggable, dismissible, canFit, canLarge, maxHeight, reduceMotion, requestClose],
  );

  const bodyPan = useMemo(
    () =>
      Gesture.Pan()
        .withTestId('sheet-body-pan')
        .enabled(draggable)
        // The gesture keeps the ref object and reads it later, when it attaches to the scroll view; it is not read in render.
        // eslint-disable-next-line react-hooks/refs
        .simultaneousWithExternalGesture(scrollRef)
        // Only a downward pull activates it, so scrolling up and sideways never reaches the sheet.
        .activeOffsetY(BODY_SLOP)
        .onUpdate((event) => {
          if (!engaged.value) {
            // Take over from the scroll only from its very top.
            if (scrollY.value > 0) return;
            cancelAnimation(position);
            dragBase.value = position.value;
            dragOrigin.value = event.translationY;
            engaged.value = true;
            dragging.value = true;
          }
          drag(event.translationY);
        })
        .onFinalize((event) => {
          if (engaged.value) settle(event.velocityY);
          engaged.value = false;
          dragging.value = false;
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draggable, dismissible, canFit, canLarge, maxHeight, reduceMotion, requestClose],
  );

  const panelStyle = useAnimatedStyle(() => {
    const y = position.value;
    const covered = keyboard.value;
    // The keyboard lifts the panel by its height, as far as the top allows, and shortens it by the same height. When the
    // whole keyboard fits above (y >= keyboard) the lift alone keeps a fit sheet's content above the keyboard, and the
    // shorter panel is still at least as tall as that content. When it does not (y < keyboard, which includes the large
    // detent), the panel rises only by y; the shortening then ends its scroll view 8 pt above the keyboard, so the rest of
    // the content scrolls there instead of sitting behind the keyboard.
    const lift = Math.min(covered, Math.max(0, y));
    return {
      opacity: fade.value,
      paddingBottom: covered,
      transform: [{ translateY: y - lift }],
    };
  });

  const scrimStyle = useAnimatedStyle(() => {
    const fitY = Math.min(maxHeight, Math.max(0, maxHeight - fitHeight.value));
    const lowest = canFit ? fitY : 0;
    return { opacity: interpolate(position.value, [lowest, closedY], [1, 0], Extrapolation.CLAMP) * fade.value };
  });

  const toggle = () => {
    if (!resizable) return;
    const next: SheetDetent = detentName === 'large' ? 'fit' : 'large';
    setDetentName(next);
    goTo(next);
  };

  const onGrabberAction = (event: AccessibilityActionEvent) => {
    const name = event.nativeEvent.actionName;
    if (name !== 'increment' && name !== 'decrement') return;
    const next: SheetDetent = name === 'increment' ? 'large' : 'fit';
    setDetentName(next);
    goTo(next);
  };

  const label = entry.title ?? entry.accessibilityLabel ?? 'Sheet';
  const hasHeaderText = Boolean(entry.title || entry.subtitle);
  const scrimTap = dismissible ? onClose : undefined;

  return (
    <View
      testID="sheet-layer"
      style={StyleSheet.absoluteFill}
      // While it leaves, touches go through to the app, and nothing in the leaving sheet can be pressed a second time.
      pointerEvents={closing ? 'none' : 'auto'}
      // iOS: VoiceOver ignores the views behind this one while it is on screen.
      accessibilityViewIsModal={modal && !closing}
      onAccessibilityEscape={dismissible ? onClose : undefined}
    >
      <Pressable
        testID="sheet-scrim"
        accessible={false}
        importantForAccessibility="no"
        onPress={scrimTap}
        style={StyleSheet.absoluteFill}
      >
        <Animated.View
          testID="sheet-scrim-fill"
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: theme.color.scrim }, scrimStyle]}
        />
      </Pressable>

      <Animated.View
        testID="sheet-panel"
        accessibilityLabel={label}
        style={[
          {
            position: 'absolute',
            top,
            left: SHEET_GAP,
            right: SHEET_GAP,
            height: maxHeight,
          },
          panelStyle,
        ]}
      >
        <Glass variant="sheet" radius={theme.radius.sheet} style={styles.fill} contentStyle={styles.fill}>
          <View
            testID="sheet-header"
            onLayout={(event: LayoutChangeEvent) => {
              headerHeight.value = event.nativeEvent.layout.height;
            }}
          >
            <GestureDetector gesture={headerPan}>
              <View collapsable={false}>
                <Pressable
                  ref={grabberRef}
                  testID="sheet-grabber"
                  accessible={resizable}
                  accessibilityRole="adjustable"
                  accessibilityLabel="Resize sheet"
                  accessibilityValue={{ text: detentName === 'large' ? 'Large' : 'Fit to content' }}
                  accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                  onAccessibilityAction={onGrabberAction}
                  onPress={toggle}
                  style={styles.grabber}
                >
                  <View
                    style={[styles.grabberBar, { backgroundColor: theme.color.lagoon, opacity: GRABBER_OPACITY }]}
                  />
                </Pressable>
                <View style={styles.header}>
                  <View style={styles.headerText}>
                    {entry.title ? (
                      <Text ref={titleRef} role="title2" tone="lagoon" accessibilityRole="header" accessible>
                        {entry.title}
                      </Text>
                    ) : null}
                    {entry.subtitle ? (
                      <Text role="subhead" tone="muted" style={entry.title ? { marginTop: theme.space.xs } : null}>
                        {entry.subtitle}
                      </Text>
                    ) : null}
                  </View>
                  {entry.closeButton ? (
                    <PressableScale
                      ref={closeRef}
                      accessibilityLabel="Close"
                      onPress={onClose}
                      style={styles.closeHit}
                      testID="sheet-close"
                    >
                      <Glass
                        variant="soft"
                        radius={theme.radius.btnSm}
                        style={styles.closeGlass}
                        contentStyle={styles.closeContent}
                      >
                        <Icon name="x" size={20} color={theme.color.text} />
                      </Glass>
                    </PressableScale>
                  ) : null}
                </View>
              </View>
            </GestureDetector>
          </View>

          <GestureDetector gesture={bodyPan}>
            <GestureScrollView
              ref={scrollRef}
              testID="sheet-body"
              style={styles.fill}
              contentContainerStyle={{
                paddingTop: hasHeaderText || entry.closeButton ? BODY_TOP : theme.space.md,
                paddingHorizontal: BODY_SIDE,
                paddingBottom: Math.max(BODY_BOTTOM, insets.bottom),
              }}
              bounces={false}
              overScrollMode="never"
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              scrollEventThrottle={16}
              onScroll={(event: NativeSyntheticEvent<NativeScrollEvent>) => {
                scrollY.value = event.nativeEvent.contentOffset.y;
              }}
              onContentSizeChange={(_width: number, height: number) => {
                contentHeight.value = height;
              }}
            >
              <SheetContext.Provider value={entry.id}>{entry.children}</SheetContext.Provider>
            </GestureScrollView>
          </GestureDetector>
        </Glass>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  grabber: {
    width: GRABBER_WIDTH,
    height: GRABBER_HEIGHT,
    alignSelf: 'center',
    alignItems: 'center',
    paddingTop: 9,
    marginBottom: -GRABBER_OVERLAP,
    zIndex: 1,
  },
  grabberBar: { width: GRABBER_BAR_WIDTH, height: GRABBER_BAR_HEIGHT, borderRadius: 3 },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingLeft: HEAD_LEFT,
    paddingRight: HEAD_RIGHT,
    paddingBottom: HEAD_BOTTOM,
  },
  headerText: { flex: 1, minWidth: 0, paddingTop: 12 },
  closeHit: { width: 44, height: 44, marginTop: 4 },
  closeGlass: { width: 44, height: 44 },
  closeContent: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
