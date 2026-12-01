/**
 * Small pieces the text controls share: the outline that fades in on focus or error, the caps label above a field and
 * the hint or error line below it. Internal to this folder (not exported from its index).
 */
import React, { useEffect } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Icon } from '@/ui/Icon';
import { Text } from '@/ui/primitives/Text';
import { duration, useTheme } from '@/ui/theme';

import { timing } from './feedback';

/** The thickness of a field's outline at rest (1.5) and when it is focused or wrong (2), from the mockup. */
export const RING_REST = 1.5;
export const RING_STRONG = 2;

export interface RingProps {
  radius: number;
  width: number;
  color: string;
  /** Fades in (200 ms) when true and out when false. Under Reduce Motion it is still a fade, which is allowed. */
  visible: boolean;
  testID?: string;
}

/**
 * An outline drawn over its parent's edge, as the mockup's inset box-shadow: it does not change the parent's layout,
 * so a field does not move by half a point when it gains focus. It lets touches through.
 */
export function Ring({ radius, width, color, visible, testID }: RingProps) {
  const progress = useSharedValue(visible ? 1 : 0);
  useEffect(() => {
    progress.value = withTiming(visible ? 1 : 0, timing(duration.fade));
  }, [visible, progress]);
  const animated = useAnimatedStyle(() => ({ opacity: progress.value }));
  return (
    <Animated.View
      testID={testID}
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { borderRadius: radius, borderWidth: width, borderColor: color }, animated]}
    />
  );
}

/**
 * The label above a field: 13 pt, muted, capitals (".flabel"). The input carries the same words as its own
 * accessibility label, so a screen reader skips this copy.
 */
export function FieldLabel({ children }: { children: string }) {
  return (
    <Text
      role="caption"
      tone="muted"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.label}
    >
      {children}
    </Text>
  );
}

export interface FieldMessageProps {
  hint?: string;
  error?: string;
  /** Keeps the line's height (18 pt) when it is empty, so the form does not jump when an error appears. */
  reserve?: boolean;
  testID?: string;
}

/**
 * The line under a field: the hint in muted ink, or the error in red with an alert icon (never colour alone). An
 * error is announced when it appears or changes: React Native has no live region on iOS, so it is spoken through
 * AccessibilityInfo.
 */
export function FieldMessage({ hint, error, reserve = true, testID }: FieldMessageProps) {
  const theme = useTheme();
  useEffect(() => {
    if (error) AccessibilityInfo.announceForAccessibility(error);
  }, [error]);

  const text = error ?? hint;
  if (!text && !reserve) return null;
  return (
    <View testID={testID} style={[styles.message, reserve ? styles.reserved : null]}>
      {error ? <Icon name="alert" size={15} color={theme.color.danger} /> : null}
      {text ? (
        <Text role="caption" tone={error ? 'danger' : 'muted'} style={styles.messageText}>
          {text}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { marginHorizontal: 4, marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.65 },
  message: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 7, marginHorizontal: 4 },
  reserved: { minHeight: 18 },
  messageText: { flexShrink: 1 },
});
