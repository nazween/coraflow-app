import React from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon } from '@/ui/Icon';
import { Text } from '@/ui/primitives/Text';
import { haptic } from '@/ui/theme';

import { METRICS, WEB } from '../brand';

export interface RememberRowProps {
  value: boolean;
  onChange: (value: boolean) => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const LABEL = 'Remember me on this device';

/**
 * "Remember me on this device" (`.si-remember`): a checkbox and its words, the whole row one 44 pt target. Ticked is brand
 * coral with a black tick (coral never carries white). What the tick means in the app is written in ../remember.ts.
 */
export function RememberRow({ value, onChange, style, testID }: RememberRowProps) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="checkbox"
      accessibilityLabel={LABEL}
      accessibilityState={{ checked: value }}
      onPress={() => {
        haptic('selection');
        onChange(!value);
      }}
      style={[styles.row, style]}
    >
      <View style={[styles.box, value ? styles.boxOn : null]}>
        {value ? <Icon name="check" size={16} color="#000000" strokeWidth="heavy" /> : null}
      </View>
      <Text role="subhead" style={[styles.label, { color: WEB.label }]}>
        {LABEL}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: METRICS.hit },
  box: {
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: WEB.muted,
    backgroundColor: WEB.white,
  },
  boxOn: { backgroundColor: WEB.focus, borderColor: WEB.focus },
  label: { flexShrink: 1 },
});
