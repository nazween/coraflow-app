import React, { useEffect } from 'react';
import { AccessibilityInfo, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/ui/Icon';
import { PressableScale, Text } from '@/ui/primitives';
import { TOAST_INK, duration, easing, useTheme, type Colors } from '@/ui/theme';

import { TAB_BAR_HEIGHT, TOAST_GAP_ABOVE_TAB_BAR, tabBarBottom } from './metrics';
import { hostsStore, registerToastHost } from './overlayStore';
import { useStore, useStoreSelector } from './store';
import { TOAST_EXIT_MS, dismissToast, toastStore, type ToastEntry, type ToastTone } from './toast';

/** The mockup's toast: 52 pt high at least, 16 pt in from the edges, 4 pt of padding around its button. */
const MIN_HEIGHT = 52;
const SIDE_MARGIN = 16;
const PAD_Y = 4;
const PAD_LEFT = 16;
const PAD_RIGHT = 6;
const PAD_RIGHT_NO_ACTION = 20;
/** It travels 22 pt up as it appears (".toast{transform:translate(-50%,22px)}"). */
const TRAVEL = 22;
/** The icon colours: a teal tick for a done thing, pink for a failure, sky for a note (all read on the lagoon and the dark toast). */
const ICON_COLOR: Record<ToastTone, keyof Colors> = { success: 'teal', danger: 'pink', info: 'sky' };

export interface ToastHostProps {
  /**
   * Distance of the toast's bottom edge from the bottom of the screen. Default: just above the floating tab bar. Pass a
   * smaller number where there is no tab bar.
   */
  bottomOffset?: number;
  /** The app, when the host wraps it. Optional: the host may also sit beside the app. */
  children?: React.ReactNode;
}

interface ToastViewProps {
  entry: ToastEntry;
  visible: boolean;
}

function ToastView({ entry, visible }: ToastViewProps) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const slide = useSharedValue(0);
  const fade = useSharedValue(0);
  const { reduceMotion } = theme;

  useEffect(() => {
    const to = visible ? 1 : 0;
    // The mockup: the move takes 340 ms on the soft spring curve, the fade 200 ms. Reduce Motion keeps only the fade.
    slide.value = withTiming(to, {
      duration: visible ? duration.standard : TOAST_EXIT_MS,
      easing: visible ? easing.springSoft : easing.ease,
      reduceMotion: ReduceMotion.Never,
    });
    fade.value = withTiming(to, { duration: duration.fade, easing: easing.ease, reduceMotion: ReduceMotion.Never });
  }, [visible, slide, fade]);

  const style = useAnimatedStyle(() => ({
    opacity: fade.value,
    transform: [{ translateY: reduceMotion ? 0 : (1 - slide.value) * TRAVEL }],
  }));

  const action = entry.action;
  const iconColor = theme.color[ICON_COLOR[entry.tone]];

  return (
    <Animated.View
      testID="toast"
      accessible={!action}
      accessibilityLabel={action ? undefined : entry.message}
      accessibilityRole={action ? undefined : 'alert'}
      // A leaving toast takes no touches: its button must not work after the toast has gone (the Undo window is over).
      pointerEvents={visible ? 'auto' : 'none'}
      style={[
        styles.toast,
        theme.shadow.toast,
        {
          backgroundColor: theme.color.toastBg,
          borderRadius: theme.radius.toast,
          maxWidth: width - SIDE_MARGIN * 2,
          paddingRight: action ? PAD_RIGHT : PAD_RIGHT_NO_ACTION,
        },
        style,
      ]}
    >
      <Icon name={entry.icon} size={20} color={iconColor} strokeWidth="strong" />
      <Text role="subhead" style={[styles.message, { color: TOAST_INK }]}>
        {entry.message}
      </Text>
      {action ? (
        <PressableScale
          testID="toast-action"
          accessibilityLabel={action.label}
          disabled={!visible}
          onPress={() => {
            // Only while this toast is the one on screen: not during its fade out after a timeout (the outbox may already
            // have sent the action), and only once (a double tap must not undo twice).
            if (toastStore.get().current?.id !== entry.id) return;
            dismissToast(entry.id, 'action');
            action.onPress();
          }}
          style={[styles.action, { backgroundColor: theme.color.toastAction, borderRadius: theme.radius.btnSm }]}
        >
          {action.icon ? <Icon name={action.icon} size={18} color={theme.color.sky} /> : null}
          <Text role="subhead" style={{ color: theme.color.sky }}>
            {action.label}
          </Text>
        </PressableScale>
      ) : null}
    </Animated.View>
  );
}

/**
 * The toast layer: the toast that toast() shows, a lagoon pill (a lifted blue-grey in dark) above the tab bar with an
 * icon, one sentence and an optional button, announced to screen readers when it appears. The SheetHost draws it after
 * its sheets, so a toast is above an open sheet; a ToastHost draws it itself only where there is no SheetHost.
 */
export function ToastLayer({ bottomOffset }: { bottomOffset?: number }) {
  const insets = useSafeAreaInsets();
  const { current, leaving } = useStore(toastStore);
  // The toast that has just gone stays in the store for its 280 ms fade, so that it can fade out.
  const shown = current ?? leaving;

  // Announce each new toast. iOS and Android both speak announceForAccessibility; a live region on top would say it twice.
  useEffect(() => {
    if (current) AccessibilityInfo.announceForAccessibility(current.message);
  }, [current]);

  if (!shown) return null;
  const visible = current !== null;

  const bottom = bottomOffset ?? tabBarBottom(insets.bottom) + TAB_BAR_HEIGHT + TOAST_GAP_ABOVE_TAB_BAR;

  return (
    <View testID="toast-layer" pointerEvents="box-none" style={[StyleSheet.absoluteFill, styles.layer, { paddingBottom: bottom }]}>
      <ToastView key={shown.id} entry={shown} visible={visible} />
    </View>
  );
}

/**
 * Mount it once at the root, with the SheetHost. One toast at a time: a new one replaces the last, and opening a sheet
 * clears it. A toast rises 22 pt and fades in over 340 ms; under Reduce Motion it only fades. It can sit beside the app or
 * wrap it (`children`), and it can be inside the SheetHost or outside it: either way the toast is drawn by the SheetHost, on
 * top of any sheet. Without a SheetHost it draws the toast itself.
 */
export function ToastHost({ bottomOffset, children }: ToastHostProps) {
  useEffect(() => registerToastHost(bottomOffset), [bottomOffset]);
  const drawnBySheetHost = useStoreSelector(hostsStore, (state) => state.sheetHosts > 0);
  return (
    <>
      {children}
      {drawnBySheetHost ? null : <ToastLayer bottomOffset={bottomOffset} />}
    </>
  );
}

const styles = StyleSheet.create({
  layer: { justifyContent: 'flex-end', alignItems: 'center' },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: MIN_HEIGHT,
    paddingVertical: PAD_Y,
    paddingLeft: PAD_LEFT,
  },
  message: { flexShrink: 1 },
  action: {
    minHeight: 44,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
});
