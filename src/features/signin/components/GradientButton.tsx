import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { Icon, type IconName } from '@/ui/Icon';
import { PressableScale } from '@/ui/primitives/PressableScale';
import { Spinner } from '@/ui/primitives/Spinner';
import { Text } from '@/ui/primitives/Text';

import { BUTTON_GRADIENT, BUTTON_INK, METRICS } from '../brand';

export interface GradientButtonProps {
  label: string;
  icon?: IconName;
  onPress: () => void;
  /** Shows a spinner with `loadingLabel` and ignores presses; the button says "busy" to a screen reader. */
  loading?: boolean;
  loadingLabel?: string;
  /** Faded to 55 % (`#signInBtn:disabled`) and ignores presses; a screen reader hears it as dimmed. */
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * The website's main button (`.btn-primary`): full width, a 12 radius, coral to pink on the diagonal, with a login icon and
 * the label. The ink is black, not the website's white, because coral never carries white text (plan section 1, rule 10).
 * At least 52 pt high; it grows with the text size.
 */
export function GradientButton({ label, icon, onPress, loading = false, loadingLabel, disabled = false, style, testID }: GradientButtonProps) {
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={loading && loadingLabel ? loadingLabel : label}
      accessibilityState={{ disabled, busy: loading }}
      disabled={disabled}
      inert={loading}
      onPress={onPress}
      style={[styles.button, disabled ? styles.disabled : null, style]}
    >
      <LinearGradient
        colors={BUTTON_GRADIENT.colors}
        start={BUTTON_GRADIENT.start}
        end={BUTTON_GRADIENT.end}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.content}>
        {loading ? <Spinner size={20} thickness={2.5} color={BUTTON_INK} /> : icon ? <Icon name={icon} size={20} color={BUTTON_INK} /> : null}
        <Text role="body" style={[styles.label, { color: BUTTON_INK }]}>
          {loading && loadingLabel ? loadingLabel : label}
        </Text>
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  button: {
    width: '100%',
    minHeight: 52,
    borderRadius: METRICS.fieldRadius,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: { opacity: 0.55 },
  content: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12, paddingHorizontal: 16 },
  label: { flexShrink: 1, textAlign: 'center' },
});
