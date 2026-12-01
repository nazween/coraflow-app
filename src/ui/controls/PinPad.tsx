import React, { forwardRef } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/ui/Icon';
import { PressableScale } from '@/ui/primitives/PressableScale';
import { Text } from '@/ui/primitives/Text';
import { useTheme } from '@/ui/theme';

/** ".keypad" and ".key": three 78 pt circles across, 30 pt apart, with 16 pt between the rows. */
const KEY = 78;
const COLUMN_GAP = 30;
const ROW_GAP = 16;
/** ".key": Roboto SemiBold at 32 pt (the "title" role is 28), and a "scale(.93)" press. */
const DIGIT_SIZE = 32;
const DIGIT_LINE = 36;
const PRESS_SCALE = 0.93;
/** ".key .i": a 30 pt icon with the 1.6 stroke of the launcher tiles and keys. */
const ICON_SIZE = 30;

const DIGIT_ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
] as const;

export interface PinPadProps {
  /** Called with "0" to "9" when a digit key is pressed. */
  onDigit: (digit: string) => void;
  /** Called when the delete key is pressed. */
  onDelete: () => void;
  /** Called when the biometric key is pressed. Without it that key's place is left empty. */
  onBiometric?: () => void;
  /** The biometric key's icon (default "faceid"). */
  biometricIcon?: IconName;
  /** What a screen reader says for the biometric key (default "Unlock with Face ID"). */
  biometricLabel?: string;
  /** What a screen reader says for the delete key (default "Delete last digit"). */
  deleteLabel?: string;
  /** Busy (a PIN is being checked): the keys look the same but ignore presses and are not read out as dimmed. */
  busy?: boolean;
  /** Greyed out, and ignores presses (a locked-out PIN). The digits turn muted, which holds 4.5:1 on the keys. */
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * The PIN keypad of the sign-in screen: digits 1 to 9, then the biometric key, 0 and delete, as 78 pt circles with
 * Roboto SemiBold 32 pt digits (the mockup's ".keypad"). Digit keys are `fill` circles, lagoon ink, pressing to keyPressed
 * and shrinking to 0.93; the biometric and delete keys are bare icons that show the fill only while pressed.
 *
 * It plays no haptic: PinDots plays the light haptic when a digit lands, so a digit is not buzzed twice. Every key is a
 * button with a label ("4", "Delete last digit", "Unlock with Face ID"). The pad is 294 pt wide.
 */
export const PinPad = forwardRef<View, PinPadProps>(function PinPad(
  {
    onDigit,
    onDelete,
    onBiometric,
    biometricIcon = 'faceid',
    biometricLabel = 'Unlock with Face ID',
    deleteLabel = 'Delete last digit',
    busy = false,
    disabled = false,
    style,
    testID,
  },
  ref,
) {
  const theme = useTheme();
  const { color } = theme;
  const inkTone = disabled ? 'muted' : 'lagoon';
  const iconInk = disabled ? color.muted : color.lagoon;

  const digitKey = (digit: string) => (
    <PressableScale
      key={digit}
      testID={`pin-key-${digit}`}
      accessibilityLabel={digit}
      accessibilityState={{ disabled }}
      disabled={disabled}
      inert={busy}
      scaleTo={PRESS_SCALE}
      onPress={() => onDigit(digit)}
      style={({ pressed }) => [styles.key, { backgroundColor: pressed ? color.keyPressed : color.fill }]}
    >
      <Text role="title" tone={inkTone} style={styles.digit}>
        {digit}
      </Text>
    </PressableScale>
  );

  const iconKey = (name: IconName, label: string, onPress: () => void, id: string) => (
    <PressableScale
      key={id}
      testID={id}
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      inert={busy}
      scaleTo={PRESS_SCALE}
      onPress={onPress}
      style={({ pressed }) => [styles.key, { backgroundColor: pressed ? color.fill : 'transparent' }]}
    >
      <Icon name={name} size={ICON_SIZE} color={iconInk} strokeWidth="tile" />
    </PressableScale>
  );

  return (
    <View ref={ref} testID={testID} style={[styles.pad, style]}>
      {DIGIT_ROWS.flat().map(digitKey)}
      {onBiometric ? (
        iconKey(biometricIcon, biometricLabel, onBiometric, 'pin-key-biometric')
      ) : (
        <View style={styles.key} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden />
      )}
      {digitKey('0')}
      {iconKey('backspace', deleteLabel, onDelete, 'pin-key-delete')}
    </View>
  );
});

const styles = StyleSheet.create({
  pad: {
    width: KEY * 3 + COLUMN_GAP * 2,
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: COLUMN_GAP,
    rowGap: ROW_GAP,
    alignSelf: 'center',
  },
  key: { width: KEY, height: KEY, borderRadius: KEY / 2, alignItems: 'center', justifyContent: 'center' },
  digit: { fontSize: DIGIT_SIZE, lineHeight: DIGIT_LINE },
});
