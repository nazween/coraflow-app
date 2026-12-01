import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  ReduceMotion,
  cancelAnimation,
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import {
  ACTION_BAR_BOTTOM,
  ACTION_BAR_SIDE,
  Glass,
  PressableScale,
  Spinner,
  Text,
  haptic,
  useTheme,
} from '@/ui';
import { duration, easing } from '@/ui/theme';

/** ".ap-actions": 8 pt of padding inside the bar, 10 pt between the two buttons. */
const BAR_PADDING = 8;
const BUTTON_GAP = 10;
/** ".btn-reject": 116 pt wide. The buttons are 54 pt high; the approve button becomes a 54 pt circle. */
export const REJECT_WIDTH = 116;
export const BUTTON_HEIGHT = 54;
export const CIRCLE_SIZE = 54;
/** ".ckm path": the check is drawn after a 200 ms delay, in 240 ms (the morph itself is the theme's 320 ms). */
export const CHECK_DELAY_MS = 200;
export const CHECK_DRAW_MS = 240;
/** The mockup holds the finished check for 520 ms (400 ms under Reduce Motion) before it closes the detail (review M1). */
export const SETTLE_MS = 520;
export const SETTLE_REDUCED_MS = 400;
/** ".btn-reject": a 1.5 pt ring in the danger line colour, and 12 pt of room at the sides of its word. */
const REJECT_RING = 1.5;
const REJECT_PAD_X = 12;
/**
 * A label stays on one line: the buttons are 54 pt high, which holds one line of the body role at its largest text size
 * (24 pt line height at 1.6 times is about 38 pt) but not two. A long label ("Approve exit pass") at a large text size is
 * shrunk to fit, down to 80 % of its size, rather than spilling over the fill.
 */
const LABEL_LINES = 1;
const LABEL_MIN_SCALE = 0.8;
/** The label fades out in the first 140 ms of the 320 ms morph. */
const LABEL_FADE_UNTIL = 0.44;
const CHECK_SIZE = 30;
const CHECK_PATH = 'M5 12.5l4.5 4.5L19 7';
const CHECK_STROKE = 2.8;
/** The Reject label folds away in the first 60 % of the morph, a little ahead of its width (".btn-reject" opacity .2 s). */
const REJECT_FADE_UNTIL = 0.6;

/** What `doneAt` holds before Approve has been pressed: equal to no `resetKey`. */
const NOT_PRESSED = Symbol('not pressed');

export interface ApproveBarProps {
  /**
   * The person pressed Approve. It runs at once, in the same tick as the haptic, so the module applies its optimistic
   * change and enqueues the write without waiting for the animation (review M1: the list is usable as soon as it runs).
   */
  onApprove: () => void;
  /** The person pressed Reject. Open the `RejectSheet` here, with `opener={rejectRef}`. */
  onReject: () => void;
  /**
   * A ref to the Reject button. Pass the same ref to the `RejectSheet` as `opener`, so screen reader focus goes back to
   * Reject when the sheet closes (plan section 10).
   */
  rejectRef?: React.Ref<View>;
  /** A ref to the Approve button, for a sheet or a dialog that Approve opens. */
  approveRef?: React.Ref<View>;
  /**
   * The check has been drawn and held (520 ms after the press, 400 ms under Reduce Motion): close the detail here. The
   * bar blocks nothing of its own beyond that: it has no overlay, and only its two buttons ignore presses meanwhile.
   */
  onSettled?: () => void;
  /** Default "Approve". The mockup says "Approve exit pass"; give the full words where they help. */
  approveLabel?: string;
  /** What the approve button says (and what a screen reader reads) once it has become the check. Default "Approved". */
  approvedLabel?: string;
  /** Default "Reject". */
  rejectLabel?: string;
  approveDisabled?: boolean;
  rejectDisabled?: boolean;
  /** A spinner in place of the label, and the button ignores presses (the write is being saved). */
  approveBusy?: boolean;
  rejectBusy?: boolean;
  /** Change it to bring the bar back to its first state after an approve that did not close the screen. */
  resetKey?: unknown;
  /** Distance from the bottom edge. Default 28 pt, or the bottom inset less 6 pt where that is more. */
  bottom?: number;
  /** Places the bar: the default is absolute, 12 pt in from both sides, over the content. */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * The mockup's ".ap-actions": a glass bar over the bottom of a detail with Reject (outlined, danger ink, 116 pt) and
 * Approve (coral fill, black ink). Pressing Approve plays a haptic `success` once, calls `onApprove` at once, and morphs
 * the bar: Reject folds away (320 ms) while the approve button narrows to a centred 54 pt teal circle, and a check is
 * drawn in it (240 ms, after 200 ms). Under Reduce Motion the bar changes state with no movement: the check fades in.
 *
 * The detail is yours to close: do it in `onSettled`. Both buttons have `disabled` and `busy` states. The bar floats, so
 * the screen pads its scroll area (the ModalDetail does, with a footer).
 */
export function ApproveBar({
  onApprove,
  onReject,
  rejectRef,
  approveRef,
  onSettled,
  approveLabel = 'Approve',
  approvedLabel = 'Approved',
  rejectLabel = 'Reject',
  approveDisabled = false,
  rejectDisabled = false,
  approveBusy = false,
  rejectBusy = false,
  resetKey,
  bottom,
  style,
  testID = 'approve-bar',
}: ApproveBarProps) {
  const theme = useTheme();
  const { color, reduceMotion } = theme;
  const insets = useSafeAreaInsets();
  // The key at which Approve was pressed. The bar is done while that is still the current `resetKey`, so a new key brings it back.
  const [doneAt, setDoneAt] = useState<unknown>(NOT_PRESSED);
  const done = Object.is(doneAt, resetKey);
  const doneRef = useRef(false);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ onApprove, onSettled });
  useEffect(() => {
    latest.current = { onApprove, onSettled };
  });

  // 0 = the bar as it rests, 1 = the reject button folded away and the approve button a circle.
  const progress = useSharedValue(0);
  // 0 = no check, 1 = the check drawn.
  const check = useSharedValue(0);
  // The width of the approve button before it moves, measured while the bar rests.
  const restWidth = useSharedValue(0);

  const clearSettle = useCallback(() => {
    if (settle.current !== null) {
      clearTimeout(settle.current);
      settle.current = null;
    }
  }, []);

  // Back to the first state when the owner asks (a new key): the animation and the timer stop and the shared values rewind.
  useEffect(() => {
    clearSettle();
    cancelAnimation(progress);
    cancelAnimation(check);
    progress.set(0);
    check.set(0);
    doneRef.current = false;
  }, [resetKey, clearSettle, progress, check]);
  useEffect(() => clearSettle, [clearSettle]);

  const press = () => {
    if (doneRef.current || approveDisabled || approveBusy) return;
    doneRef.current = true;
    setDoneAt(resetKey);
    haptic('success');
    if (reduceMotion) {
      // No travel: the state changes at once and the check fades in.
      progress.set(1);
      check.set(withTiming(1, { duration: duration.fade, easing: easing.ease, reduceMotion: ReduceMotion.Never }));
    } else {
      const morph = { duration: duration.morph, easing: easing.ease, reduceMotion: ReduceMotion.Never };
      progress.set(withTiming(1, morph));
      check.set(withDelay(CHECK_DELAY_MS, withTiming(1, { duration: CHECK_DRAW_MS, easing: easing.ease, reduceMotion: ReduceMotion.Never })));
    }
    latest.current.onApprove();
    clearSettle();
    settle.current = setTimeout(() => {
      settle.current = null;
      latest.current.onSettled?.();
    }, reduceMotion ? SETTLE_REDUCED_MS : SETTLE_MS);
  };

  const rejectStyle = useAnimatedStyle(() => ({
    width: REJECT_WIDTH * (1 - progress.value),
    marginRight: BUTTON_GAP * (1 - progress.value),
    opacity: interpolate(progress.value, [0, REJECT_FADE_UNTIL], [1, 0], 'clamp'),
  }));

  const approveFill = approveDisabled && !done ? color.fill2 : color.coral;
  const morphStyle = useAnimatedStyle(() => {
    const rest = restWidth.value;
    return {
      width: rest > 0 ? rest + (CIRCLE_SIZE - rest) * progress.value : '100%',
      backgroundColor: interpolateColor(progress.value, [0, 1], [approveFill, color.teal]),
    };
  }, [approveFill, color.teal]);

  const labelStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, LABEL_FADE_UNTIL], [1, 0], 'clamp'),
  }));

  // The check is drawn by a clip that widens from left to right (as the Checkbox's tick is), which reads as a stroke being
  // drawn at this size and can be tested: an animated SVG prop cannot. Under Reduce Motion it is whole and fades in instead.
  const checkReveal = useAnimatedStyle(() => ({ width: reduceMotion ? CHECK_SIZE : CHECK_SIZE * check.value }));
  const checkLayer = useAnimatedStyle(() => ({ opacity: reduceMotion ? check.value : 1 }));

  const onSlotLayout = (event: LayoutChangeEvent) => {
    // The slot grows while the reject button folds: only the resting width is the one the circle starts from.
    if (!doneRef.current) restWidth.set(event.nativeEvent.layout.width);
  };

  const offset = bottom ?? Math.max(ACTION_BAR_BOTTOM, insets.bottom - 6);
  const rejectBlocked = rejectDisabled || done;
  const approveBlocked = approveDisabled || done;
  // Ink on the coral fill is black in both colour schemes; on the grey disabled fill it is muted.
  const approveInk = approveDisabled && !done ? color.muted : color.onCoral;

  return (
    <Glass
      variant="bar"
      radius={theme.radius.bar}
      accessibilityRole="toolbar"
      testID={testID}
      style={[styles.bar, { left: ACTION_BAR_SIDE, right: ACTION_BAR_SIDE, bottom: offset }, style]}
      contentStyle={styles.content}
    >
      {/* Once Approve is done the Reject button has folded away: it leaves the screen reader's order too. */}
      <Animated.View
        testID={`${testID}-reject-slot`}
        accessibilityElementsHidden={done}
        importantForAccessibility={done ? 'no-hide-descendants' : 'auto'}
        style={[styles.rejectSlot, rejectStyle]}
      >
        <PressableScale
          ref={rejectRef}
          testID={`${testID}-reject`}
          accessibilityLabel={rejectLabel}
          accessibilityState={{ disabled: rejectBlocked, busy: rejectBusy }}
          disabled={rejectBlocked}
          inert={rejectBusy}
          onPress={onReject}
          style={[
            styles.reject,
            rejectBlocked && !done
              ? { backgroundColor: color.fill2 }
              : { backgroundColor: color.card, borderWidth: REJECT_RING, borderColor: color.dangerLine },
          ]}
        >
          {rejectBusy ? (
            <Spinner size={20} thickness={2.5} color={color.danger} />
          ) : (
            <Text
              role="body"
              tone={rejectBlocked && !done ? 'muted' : 'danger'}
              numberOfLines={LABEL_LINES}
              adjustsFontSizeToFit
              minimumFontScale={LABEL_MIN_SCALE}
            >
              {rejectLabel}
            </Text>
          )}
        </PressableScale>
      </Animated.View>

      <View testID={`${testID}-approve-slot`} onLayout={onSlotLayout} style={styles.approveSlot}>
        <PressableScale
          ref={approveRef}
          testID={`${testID}-approve`}
          accessibilityLabel={done ? approvedLabel : approveLabel}
          accessibilityState={{ disabled: approveBlocked, busy: approveBusy }}
          disabled={approveBlocked}
          inert={approveBusy}
          onPress={press}
          scaleTo={done ? 1 : undefined}
          style={styles.approve}
        >
          <Animated.View testID={`${testID}-morph`} pointerEvents="none" style={[styles.morph, morphStyle]} />
          {approveBusy ? (
            <Spinner size={20} thickness={2.5} color={approveInk} />
          ) : (
            <Animated.View pointerEvents="none" style={labelStyle}>
              <Text
                role="body"
                tone={approveDisabled && !done ? 'muted' : 'onCoral'}
                numberOfLines={LABEL_LINES}
                adjustsFontSizeToFit
                minimumFontScale={LABEL_MIN_SCALE}
                style={styles.label}
              >
                {approveLabel}
              </Text>
            </Animated.View>
          )}
          <Animated.View testID={`${testID}-check`} pointerEvents="none" style={[styles.checkLayer, checkLayer]}>
            <Animated.View testID={`${testID}-check-reveal`} style={[styles.checkReveal, checkReveal]}>
              <Svg width={CHECK_SIZE} height={CHECK_SIZE} viewBox="0 0 24 24" fill="none" style={styles.checkSvg}>
                <Path
                  testID={`${testID}-check-path`}
                  d={CHECK_PATH}
                  stroke={color.onCoral}
                  strokeWidth={CHECK_STROKE}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </Svg>
            </Animated.View>
          </Animated.View>
        </PressableScale>
      </View>
    </Glass>
  );
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', zIndex: 30 },
  content: { flexDirection: 'row', alignItems: 'center', padding: BAR_PADDING },
  rejectSlot: { height: BUTTON_HEIGHT, overflow: 'hidden', borderRadius: BUTTON_HEIGHT / 2 },
  // The button keeps its full width while the slot folds, so its label is clipped, not squeezed.
  reject: {
    width: REJECT_WIDTH,
    height: BUTTON_HEIGHT,
    borderRadius: BUTTON_HEIGHT / 2,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: REJECT_PAD_X,
  },
  approveSlot: { flex: 1, height: BUTTON_HEIGHT, alignItems: 'center', justifyContent: 'center' },
  approve: { alignSelf: 'stretch', height: BUTTON_HEIGHT, alignItems: 'center', justifyContent: 'center' },
  morph: { position: 'absolute', height: BUTTON_HEIGHT, borderRadius: BUTTON_HEIGHT / 2, alignSelf: 'center' },
  label: { textAlign: 'center' },
  checkLayer: { position: 'absolute', width: CHECK_SIZE, height: CHECK_SIZE },
  checkReveal: { position: 'absolute', left: 0, top: 0, height: CHECK_SIZE, overflow: 'hidden' },
  checkSvg: { position: 'absolute', left: 0, top: 0 },
});
