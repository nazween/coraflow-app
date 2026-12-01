import React, { useCallback, useMemo } from 'react';
import { StyleSheet, View, type AccessibilityActionEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { FadeIn, FadeOut, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { Icon, PressableScale, Text, haptic, useTheme, type IconName } from '@/ui';
import { duration, easing, space } from '@/ui/theme';

/**
 * How far the row travels when its action is fully shown, and how far the finger must pull to commit it. They are the same
 * number on purpose (review H6 of the mockup): at the point of commit the whole icon and the whole label lie inside the strip
 * that is revealed, so nothing is cut off at the moment that matters.
 */
export const COMMIT_DISTANCE = 84;
/** The width of the icon-and-label block of an action. It must fit in what is revealed at the point of commit. */
export const ACTION_WIDTH = 84;
/** How far the row may travel at most; past the commit point the finger meets resistance. */
export const MAX_TRAVEL = 120;
/** How far sideways a touch must move before it is a swipe, and how far up or down it may move first before it is a scroll. */
const ACTIVATE_X = 12;
const FAIL_Y = 14;
/** How much of the finger's movement past the commit point the row follows. */
const RESISTANCE = 0.35;
/** The icon grows a little once the swipe will commit (the mockup's 1.22). */
const ARMED_SCALE = 1.22;
/** Under Reduce Motion the row does not travel: it dims by up to this much while the finger pulls. */
const REDUCED_DIM = 0.35;

const settle = { duration: duration.morph, easing: easing.springSoft, reduceMotion: ReduceMotion.Never };
const armTiming = { duration: duration.fade, easing: easing.ease, reduceMotion: ReduceMotion.Never };

/** The distance the row shows for a pull of `distance` points: one to one up to the commit point, then with resistance. */
export function travelFor(distance: number): number {
  'worklet';
  if (distance <= COMMIT_DISTANCE) return distance;
  return Math.min(MAX_TRAVEL, COMMIT_DISTANCE + (distance - COMMIT_DISTANCE) * RESISTANCE);
}

export interface SwipeAction {
  /** The name VoiceOver and TalkBack know the action by. */
  name: string;
  /** The word under the icon. Short: "Read", "Open". */
  label: string;
  /** What a screen reader says for the action: "Mark read", "Open". */
  accessibilityLabel: string;
  icon: IconName;
  /** The fill of the strip: sky for a quiet change, teal for going somewhere. Both carry the theme's solid ink. */
  tone: 'sky' | 'teal';
  onCommit: () => void;
}

export interface SwipeRowProps {
  /** Names the gesture (`notification-swipe-<id>`) so tests can drive it. */
  id: string;
  /** What swiping LEFT commits. The strip appears at the right edge. Without it the row does not move left. */
  onSwipeLeft?: SwipeAction;
  /** What swiping RIGHT commits. The strip appears at the left edge. Without it the row does not move right. */
  onSwipeRight?: SwipeAction;
  /** A tap on the row. */
  onPress: () => void;
  /** What a screen reader says for the whole row. */
  accessibilityLabel: string;
  accessibilityHint?: string;
  /** Draws the soft highlight of a row a push pointed at. The caller decides how long. */
  highlighted?: boolean;
  children: React.ReactNode;
  testID?: string;
}

interface LayerProps {
  action: SwipeAction;
  side: 'left' | 'right';
  drag: SharedValue<number>;
  reduceMotion: boolean;
}

/** The coloured strip behind the row, full width, with its icon and word in a block at the outer edge. */
function ActionLayer({ action, side, drag, reduceMotion }: LayerProps) {
  const { color, solidInk } = useTheme();
  const fill = action.tone === 'teal' ? color.tealInk : color.skyInk;

  // The strip only shows on its own side: a pull to the left shows the right strip, and the other way round.
  const layerStyle = useAnimatedStyle(() => ({ opacity: (side === 'left' ? drag.value > 0 : drag.value < 0) ? 1 : 0 }));
  const iconStyle = useAnimatedStyle(() => {
    const armed = Math.abs(drag.value) >= COMMIT_DISTANCE;
    return { transform: [{ scale: reduceMotion ? 1 : withTiming(armed ? ARMED_SCALE : 1, armTiming) }] };
  });

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        StyleSheet.absoluteFill,
        { backgroundColor: fill, flexDirection: 'row', justifyContent: side === 'left' ? 'flex-start' : 'flex-end' },
        layerStyle,
      ]}
    >
      <View testID={`swipe-action-${action.name}`} style={{ width: ACTION_WIDTH, alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: space.xs }}>
        <Animated.View style={iconStyle}>
          <Icon name={action.icon} size={22} color={solidInk} />
        </Animated.View>
        <Text role="caption" tone="solidInk" numberOfLines={1} maxFontSizeMultiplier={1.3}>
          {action.label}
        </Text>
      </View>
    </Animated.View>
  );
}

/**
 * A row you can pull sideways: left to do one thing, right to do another (the mockup's notification row). The action's icon and
 * word sit in a block at the outer edge of a full-width strip, so at the commit point ({@link COMMIT_DISTANCE}) the label is
 * whole. A full pull commits with a light haptic and the row springs back; a short pull springs back and does nothing.
 *
 * It is one accessible element, a button for a tap, with the two actions offered to VoiceOver and TalkBack as custom actions
 * (the swipes cannot be made without a hand on the glass). Under Reduce Motion the row does not travel: it dims as it is pulled,
 * the commit and the accessible actions stay.
 *
 * A pull is a swipe only when it starts sideways: a mostly vertical touch is left to the scroll view.
 */
export function SwipeRow({ id, onSwipeLeft, onSwipeRight, onPress, accessibilityLabel, accessibilityHint, highlighted = false, children, testID = 'swipe-row' }: SwipeRowProps) {
  const theme = useTheme();
  const reduceMotion = theme.reduceMotion;
  const drag = useSharedValue(0);

  const canLeft = onSwipeLeft !== undefined;
  const canRight = onSwipeRight !== undefined;

  // A full pull commits the action of its side with a light haptic. The caller keeps its actions the same between renders (the
  // row memoizes them), so the gesture below is rebuilt only when the row's own item changes.
  const commit = useCallback(
    (direction: 'left' | 'right') => {
      const action = direction === 'left' ? onSwipeLeft : onSwipeRight;
      if (!action) return;
      void haptic('light');
      action.onCommit();
    },
    [onSwipeLeft, onSwipeRight],
  );

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .withTestId(`notification-swipe-${id}`)
        .activeOffsetX([-ACTIVATE_X, ACTIVATE_X])
        .failOffsetY([-FAIL_Y, FAIL_Y])
        .onUpdate((event) => {
          const raw = event.translationX;
          const distance = (raw < 0 ? canLeft : canRight) ? Math.abs(raw) : 0;
          const shown = travelFor(distance);
          drag.set(raw < 0 ? -shown : shown);
        })
        .onFinalize((event, success) => {
          const raw = event.translationX;
          const distance = (raw < 0 ? canLeft : canRight) ? Math.abs(raw) : 0;
          if (success && distance >= COMMIT_DISTANCE) scheduleOnRN(commit, raw < 0 ? 'left' : 'right');
          drag.set(withTiming(0, settle));
        }),
    [id, canLeft, canRight, commit, drag],
  );

  const contentStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: reduceMotion ? 0 : drag.value }],
    opacity: reduceMotion ? 1 - REDUCED_DIM * Math.min(1, Math.abs(drag.value) / COMMIT_DISTANCE) : 1,
  }));

  const accessibilityActions = [
    ...(onSwipeLeft ? [{ name: onSwipeLeft.name, label: onSwipeLeft.accessibilityLabel }] : []),
    ...(onSwipeRight ? [{ name: onSwipeRight.name, label: onSwipeRight.accessibilityLabel }] : []),
  ];
  const onAccessibilityAction = (event: AccessibilityActionEvent) => {
    const name = event.nativeEvent.actionName;
    if (onSwipeLeft && name === onSwipeLeft.name) onSwipeLeft.onCommit();
    else if (onSwipeRight && name === onSwipeRight.name) onSwipeRight.onCommit();
  };

  return (
    <View testID={testID} style={{ overflow: 'hidden' }}>
      {onSwipeRight ? <ActionLayer action={onSwipeRight} side="left" drag={drag} reduceMotion={reduceMotion} /> : null}
      {onSwipeLeft ? <ActionLayer action={onSwipeLeft} side="right" drag={drag} reduceMotion={reduceMotion} /> : null}
      <GestureDetector gesture={pan}>
        <Animated.View testID={`${testID}-content`} style={[{ backgroundColor: theme.color.card }, contentStyle]}>
          {highlighted ? (
            // Behind the row, so the words stay on top; the row's own background is clear until it is pressed.
            <Animated.View
              testID={`${testID}-highlight`}
              pointerEvents="none"
              entering={FadeIn.duration(duration.fade).reduceMotion(ReduceMotion.Never)}
              exiting={FadeOut.duration(duration.standard).reduceMotion(ReduceMotion.Never)}
              style={[StyleSheet.absoluteFill, { backgroundColor: theme.color.skyTint }]}
            />
          ) : null}
          <PressableScale
            testID={`${testID}-press`}
            // The row changes colour while held; it does not shrink.
            scaleTo={1}
            pressedOpacity={1}
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel}
            accessibilityHint={accessibilityHint}
            accessibilityActions={accessibilityActions}
            onAccessibilityAction={onAccessibilityAction}
            style={({ pressed }) => ({ backgroundColor: pressed ? theme.color.pressed : 'transparent' })}
          >
            {children}
          </PressableScale>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}
