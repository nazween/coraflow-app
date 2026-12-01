import React, { forwardRef, useEffect, useRef } from 'react';
import { Pressable, StyleSheet, View, type LayoutChangeEvent, type Text as NativeText } from 'react-native';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/ui/Icon';
import { Glass, PressableScale, Text, toneColor, type TextTone } from '@/ui/primitives';
import { duration, easing, useTheme } from '@/ui/theme';

import {
  FOCUS_INTO_SHEET_MS,
  closeActionSheet,
  focusNode,
  newActionSheetId,
  presentActionSheet,
  updateActionSheet,
  warnIfNoHost,
  type ActionSheetAction,
  type ActionSheetEntry,
  type OpenerRef,
} from './overlayStore';

export type { ActionSheetAction } from './overlayStore';

/** From the mockup's ".asheet": 10 pt in from the sides, 16 pt above the bottom, 8 pt between the cards, 26 pt radius. */
const SIDE = 10;
const BOTTOM = 16;
const CARD_GAP = 8;
const CARD_RADIUS = 26;
/** The mockup's action rows are 58 pt high with 19 pt text; 19 is between two type roles, so it is set here. */
const ROW_HEIGHT = 58;
const ROW_FONT = 19;
const ROW_LINE = 24;
/** How far the cards start below their resting place, beyond their own height. */
const HIDE_MARGIN = 24;

export interface ActionSheetProps {
  visible: boolean;
  /**
   * The sheet went away: the person cancelled it (Cancel row, scrim, back), another action sheet took its place, or an
   * action was chosen and has run. Set `visible` to false here.
   */
  onClose: () => void;
  /** A heading line, for an action sheet that needs one ("Delete this post?"). */
  title?: string;
  /** The sentence above the actions, in small muted type. */
  message?: string;
  actions: ActionSheetAction[];
  /** Default "Cancel". */
  cancelLabel?: string;
  /** The control that opened it; screen reader focus returns to it. */
  opener?: OpenerRef;
}

/**
 * A short list of choices that rises from the bottom over everything, as iOS action sheets do: one card with an
 * optional message and the actions, and a separate Cancel card. It renders nothing in place; the SheetHost draws it,
 * above any open sheet. For a yes or no question in code, use confirm() instead.
 */
export function ActionSheet({ visible, onClose, title, message, actions, cancelLabel = 'Cancel', opener }: ActionSheetProps) {
  const idRef = useRef(0);
  const presented = useRef(false);
  const latest = useRef({ onClose, title, message, actions, cancelLabel, opener });
  useEffect(() => {
    latest.current = { onClose, title, message, actions, cancelLabel, opener };
  });

  const entryOf = (): ActionSheetEntry => ({
    id: idRef.current,
    title: latest.current.title,
    message: latest.current.message,
    actions: latest.current.actions,
    cancelLabel: latest.current.cancelLabel,
    opener: latest.current.opener,
    onClose: () => latest.current.onClose(),
  });

  useEffect(() => {
    if (visible) {
      idRef.current = newActionSheetId();
      presented.current = true;
      warnIfNoHost('An action sheet');
      presentActionSheet(entryOf());
    } else if (presented.current) {
      presented.current = false;
      closeActionSheet(idRef.current, false);
    }
  }, [visible]);

  useEffect(
    () => () => {
      if (presented.current) closeActionSheet(idRef.current, false);
    },
    [],
  );

  useEffect(() => {
    if (visible && presented.current) {
      const { id: _id, ...patch } = entryOf();
      updateActionSheet(idRef.current, patch);
    }
  });

  return null;
}

interface RowProps {
  label: string;
  icon?: ActionSheetAction['icon'];
  destructive?: boolean;
  disabled?: boolean;
  first: boolean;
  onPress: () => void;
  testID: string;
}

/** One full-width choice: sky ink, red for a destructive one, muted when it is off. It presses to a pale fill, never to the grey the red text fails on. */
const ActionRow = forwardRef<View, RowProps>(function ActionRow(
  { label, icon, destructive = false, disabled = false, first, onPress, testID },
  ref,
) {
  const theme = useTheme();
  const tone: TextTone = disabled ? 'muted' : destructive ? 'danger' : 'skyInk';
  const ink = toneColor(theme, tone);
  return (
    <PressableScale
      ref={ref}
      testID={testID}
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      scaleTo={1}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: ROW_HEIGHT,
        paddingHorizontal: theme.space.lg,
        paddingVertical: theme.space.sm,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: theme.space.sm,
        backgroundColor: pressed ? theme.color.pressedCard : 'transparent',
        borderTopWidth: first ? 0 : StyleSheet.hairlineWidth,
        borderTopColor: theme.color.sep,
      })}
    >
      {icon ? <Icon name={icon} size={20} color={ink} /> : null}
      <Text tone={tone} style={styles.rowText}>
        {label}
      </Text>
    </PressableScale>
  );
});

export interface ActionSheetLayerProps {
  entry: ActionSheetEntry;
  closing: boolean;
  /** The Cancel row, the scrim, the accessibility escape or the Android back button. */
  onCancel: () => void;
  onChoose: (action: ActionSheetAction) => void;
}

/**
 * The scrim and the two cards of an open action sheet. Drawn by the SheetHost. It rises in 320 ms on the sheet curve
 * (a fade under Reduce Motion) and is not draggable, like the system's.
 */
export function ActionSheetLayer({ entry, closing, onCancel, onChoose }: ActionSheetLayerProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const progress = useSharedValue(0);
  const cardsHeight = useSharedValue(0);
  const { reduceMotion } = theme;
  const wordsRef = useRef<NativeText>(null);
  const firstRowRef = useRef<View>(null);

  // Once it has risen, screen reader focus goes into it: to the title or message, else to the first action. One that
  // starts to close before then does not take focus.
  useEffect(() => {
    if (closing) return undefined;
    const timer = setTimeout(() => {
      if (wordsRef.current) focusNode(wordsRef);
      else focusNode(firstRowRef);
    }, FOCUS_INTO_SHEET_MS);
    return () => clearTimeout(timer);
  }, [closing]);

  useEffect(() => {
    progress.value = withTiming(closing ? 0 : 1, {
      // duration.morph is the mockup's .32 s, which is also what its action sheets use.
      duration: reduceMotion ? duration.fade : duration.morph,
      easing: easing.sheet,
      reduceMotion: ReduceMotion.Never,
    });
  }, [closing, progress, reduceMotion]);

  const scrimStyle = useAnimatedStyle(() => ({ opacity: progress.value }));
  const cardsStyle = useAnimatedStyle(() => ({
    opacity: reduceMotion ? progress.value : Math.min(1, progress.value * 3),
    transform: [{ translateY: reduceMotion ? 0 : (1 - progress.value) * (cardsHeight.value + BOTTOM + HIDE_MARGIN) }],
  }));

  const hasWords = Boolean(entry.title || entry.message);

  return (
    <View
      testID="action-sheet-layer"
      style={StyleSheet.absoluteFill}
      // While it leaves it takes no touches: a second tap must not choose again, and the app behind is free at once.
      pointerEvents={closing ? 'none' : 'auto'}
      // Not modal while it leaves, so that the screen behind can be read again.
      accessibilityViewIsModal={!closing}
      onAccessibilityEscape={onCancel}
    >
      <Pressable
        testID="action-sheet-scrim"
        accessible={false}
        importantForAccessibility="no"
        onPress={onCancel}
        style={StyleSheet.absoluteFill}
      >
        <Animated.View
          testID="action-sheet-scrim-fill"
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: theme.color.scrim }, scrimStyle]}
        />
      </Pressable>

      <Animated.View
        testID="action-sheet"
        accessibilityLabel={entry.title ?? entry.message ?? 'Choose an action'}
        onLayout={(event: LayoutChangeEvent) => {
          cardsHeight.value = event.nativeEvent.layout.height;
        }}
        style={[
          {
            position: 'absolute',
            left: SIDE,
            right: SIDE,
            bottom: Math.max(BOTTOM, insets.bottom - 18),
            gap: CARD_GAP,
          },
          cardsStyle,
        ]}
      >
        <Glass variant="sheet" radius={CARD_RADIUS}>
          {hasWords ? (
            <View
              style={[
                styles.words,
                entry.actions.length > 0
                  ? { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.color.sep }
                  : null,
              ]}
            >
              {entry.title ? (
                <Text ref={wordsRef} role="subhead" tone="lagoon" style={styles.centered}>
                  {entry.title}
                </Text>
              ) : null}
              {entry.message ? (
                <Text
                  ref={entry.title ? undefined : wordsRef}
                  role="caption"
                  tone="muted"
                  style={[styles.centered, entry.title ? { marginTop: theme.space.xs } : null]}
                >
                  {entry.message}
                </Text>
              ) : null}
            </View>
          ) : null}
          {entry.actions.map((action, index) => (
            <ActionRow
              key={`${index}-${action.label}`}
              ref={index === 0 ? firstRowRef : undefined}
              testID={`action-sheet-action-${index}`}
              label={action.label}
              icon={action.icon}
              destructive={action.destructive}
              disabled={action.disabled}
              first={index === 0 && !hasWords}
              onPress={() => onChoose(action)}
            />
          ))}
        </Glass>
        <Glass variant="sheet" radius={CARD_RADIUS}>
          <ActionRow testID="action-sheet-cancel" label={entry.cancelLabel} first onPress={onCancel} />
        </Glass>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  words: { paddingHorizontal: 20, paddingVertical: 16 },
  centered: { textAlign: 'center' },
  rowText: { fontSize: ROW_FONT, lineHeight: ROW_LINE, textAlign: 'center', flexShrink: 1 },
});
