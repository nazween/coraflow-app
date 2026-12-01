import React from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon } from '@/ui/Icon';
import { Text } from '@/ui/primitives/Text';
import { haptic } from '@/ui/theme';

import { METRICS, WEB } from '../brand';

export type SignInMode = 'password' | 'pin';

export interface ModeSwitchProps {
  mode: SignInMode;
  onChange: (mode: SignInMode) => void;
  /** The PIN is locked: its segment is greyed out, says "PIN locked" and cannot be chosen (the website's `$pinLocked`). */
  pinLocked?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * The Password or PIN switch of the website's sign-in page (`.si-seg`): a gray track 50 pt high with a white thumb under
 * the chosen segment. A screen reader hears two tabs and which one is selected; a locked PIN is a dimmed tab that says why.
 */
export function ModeSwitch({ mode, onChange, pinLocked = false, style, testID }: ModeSwitchProps) {
  const select = (next: SignInMode) => {
    if (next === mode) return;
    haptic('selection');
    onChange(next);
  };

  return (
    <View testID={testID} accessibilityRole="tablist" accessibilityLabel="How to sign in" style={[styles.track, style]}>
      <Segment
        label="Password"
        spoken="Password sign-in"
        on={mode === 'password'}
        onPress={() => select('password')}
        testID={testID ? `${testID}-password` : undefined}
      />
      {pinLocked ? (
        <Segment label="PIN locked" spoken="PIN locked" icon on={false} disabled onPress={() => {}} testID={testID ? `${testID}-pin` : undefined} />
      ) : (
        <Segment label="PIN" spoken="PIN sign-in" on={mode === 'pin'} onPress={() => select('pin')} testID={testID ? `${testID}-pin` : undefined} />
      )}
    </View>
  );
}

function Segment({
  label,
  spoken,
  on,
  onPress,
  disabled = false,
  icon = false,
  testID,
}: {
  label: string;
  /** What a screen reader says: it names the way to sign in, so it is not mistaken for the field of the same name. It contains the label. */
  spoken: string;
  on: boolean;
  onPress: () => void;
  disabled?: boolean;
  icon?: boolean;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="tab"
      accessibilityLabel={spoken}
      accessibilityState={{ selected: on, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.segment, on ? styles.on : null]}
    >
      {icon ? <Icon name="lock" size={16} color={WEB.disabled} /> : null}
      <Text role="subhead" style={{ color: disabled ? WEB.disabled : on ? WEB.ink : WEB.label }}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', minHeight: METRICS.segHeight, padding: 3, backgroundColor: WEB.track, borderRadius: METRICS.segRadius },
  segment: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minHeight: METRICS.hit,
    borderRadius: METRICS.segThumbRadius,
  },
  on: {
    backgroundColor: WEB.white,
    shadowColor: WEB.shadow,
    shadowOpacity: 0.14,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
});
