import React, { useEffect, useRef, useState } from 'react';
import { View, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Icon, IconCircle, PressableScale, Spinner, Switch, Text, haptic, toast, useTheme, type IconName } from '@/ui';
import { duration, easing } from '@/ui/theme';

import { SAVED_TICK_MS, switchFailureMessage } from '../hooks';

export type SaveStatus = 'idle' | 'saving' | 'saved';

/**
 * The quiet confirmation beside a switch that saves as it is flipped: a spinner while the request runs, then a tick and
 * "Saved". Idle draws nothing. The tick comes in over the soft morph duration, and under Reduce Motion it is simply there.
 * It is a polite live region, so a screen reader hears "Saved".
 */
export function SavedTick({ status, testID = 'saved-tick' }: { status: SaveStatus; testID?: string }) {
  const { color, space, reduceMotion } = useTheme();
  const entered = useSharedValue(reduceMotion ? 1 : 0);

  useEffect(() => {
    if (status !== 'saved') {
      entered.value = reduceMotion ? 1 : 0;
      return;
    }
    entered.value = reduceMotion ? 1 : withTiming(1, { duration: duration.morph, easing: easing.springSoft });
  }, [status, reduceMotion, entered]);

  const style = useAnimatedStyle(() => ({ opacity: entered.value, transform: [{ scale: 0.9 + 0.1 * entered.value }] }));

  if (status === 'idle') return null;

  if (status === 'saving') {
    return (
      <View testID={testID} accessible accessibilityLabel="Saving" accessibilityState={{ busy: true }}>
        <Spinner size={16} thickness={2} color={color.muted} />
      </View>
    );
  }
  return (
    <Animated.View
      testID={testID}
      accessible
      accessibilityRole="text"
      accessibilityLabel="Saved"
      accessibilityLiveRegion="polite"
      style={[{ flexDirection: 'row', alignItems: 'center', gap: space.xs }, style]}
    >
      <Icon name="check-circle" size={16} color={color.tealInk} />
      <Text role="caption" tone="tealInk">
        Saved
      </Text>
    </Animated.View>
  );
}

/** The row's own measures, the mockup's ".row": 10 above and below, 16 before and 14 after, as the kit's `Row` has them. */
const PAD_V = 10;
const PAD_END = 14;
const DISABLED_OPACITY = 0.5;

export interface SwitchRowProps {
  title: string;
  subtitle?: string;
  icon?: IconName;
  /** The value the data holds now (from the cache). */
  value: boolean;
  /**
   * Saves the new value: resolve when the server accepted it, throw when it did not. The switch moves at once, a spinner shows
   * while the request is out and then the "Saved" tick; when the save fails the switch springs back to `value` with an error
   * haptic and the toast "Couldn't save. Check your connection." (wave-D.md 4.3 rule 4). Without it the row is a fixed answer
   * and cannot be flipped (the SMS row).
   */
  onSave?: (next: boolean) => Promise<unknown>;
  disabled?: boolean;
  testID?: string;
}

/**
 * A list row that is one switch (the mockup's `button.row[role=switch]`): the whole row is the control, the track on the right
 * is the picture of it, and the state is shown by the track's on-mark as well as its colour. At least 58 pt high, and taller
 * as the text grows. It saves as it is flipped, and ignores a second flip while the first save is out.
 */
export function SwitchRow({ title, subtitle, icon, value, onSave, disabled = false, testID = 'switch-row' }: SwitchRowProps) {
  const { space } = useTheme();
  const [wanted, setWanted] = useState<boolean | null>(null);
  const [status, setStatus] = useState<SaveStatus>('idle');
  const mounted = useRef(true);
  const busyRef = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current !== null) clearTimeout(timer.current);
    };
  }, []);

  const busy = status === 'saving';
  const inert = disabled || onSave === undefined;

  const flip = async () => {
    if (!onSave || busyRef.current) return;
    const next = !(wanted ?? value);
    busyRef.current = true;
    if (timer.current !== null) clearTimeout(timer.current);
    setWanted(next);
    setStatus('saving');
    try {
      await onSave(next);
      if (!mounted.current) return;
      setWanted(null);
      setStatus('saved');
      timer.current = setTimeout(() => {
        if (mounted.current) setStatus('idle');
      }, SAVED_TICK_MS);
    } catch (error) {
      if (!mounted.current) return;
      setWanted(null);
      setStatus('idle');
      haptic('error');
      toast({ message: switchFailureMessage(error), tone: 'danger' });
    } finally {
      busyRef.current = false;
    }
  };

  const shown = wanted ?? value;
  const rowStyle: ViewStyle = {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: space.rowMinHeight,
    paddingTop: PAD_V,
    paddingBottom: PAD_V,
    paddingStart: space.lg,
    paddingEnd: PAD_END,
    opacity: inert ? DISABLED_OPACITY : 1,
  };

  return (
    <PressableScale
      testID={testID}
      accessibilityRole="switch"
      accessibilityLabel={title}
      accessibilityHint={subtitle}
      accessibilityState={{ checked: shown, disabled: inert, busy }}
      disabled={inert}
      inert={busy}
      scaleTo={1}
      pressedOpacity={1}
      haptic="selection"
      onPress={() => void flip()}
      style={rowStyle}
    >
      {icon ? <IconCircle icon={icon} /> : null}
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text role="callout">{title}</Text>
        {subtitle ? (
          <Text role="caption" tone="muted">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {onSave ? <SavedTick status={status} testID={`${testID}-tick`} /> : null}
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Switch value={shown} onChange={() => undefined} accessibilityLabel={title} />
      </View>
    </PressableScale>
  );
}
