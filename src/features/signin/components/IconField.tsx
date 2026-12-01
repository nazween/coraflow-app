import React, { forwardRef, useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';

import { Icon, type IconName } from '@/ui/Icon';
import { Text } from '@/ui/primitives/Text';
import { useTheme } from '@/ui/theme';

import { METRICS, WEB } from '../brand';

/** The label above a field (`.si-label`): 14 pt, gray-700. */
export function FieldLabel({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={style}>
      <Text role="subhead" style={{ color: WEB.label }}>
        {children}
      </Text>
    </View>
  );
}

/**
 * The sentence under a field that the server refused (`.si-fielderr`): a red alert icon and the words, so colour is never
 * alone. It is announced when it appears or changes.
 */
export function FieldError({ text, testID }: { text: string | null | undefined; testID?: string }) {
  useEffect(() => {
    // iOS only: on Android the live region already speaks it.
    if (text && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(text);
  }, [text]);

  if (!text) return null;
  return (
    <View testID={testID} accessible accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.errorRow}>
      <Icon name="alert" size={16} color={WEB.dangerInk} />
      <Text role="caption" style={[styles.errorText, { color: WEB.dangerInk }]}>
        {text}
      </Text>
    </View>
  );
}

/** The ring of a focused field (`:focus-within`): the coral border, and a 3 pt glow just outside it. */
export function FocusRing({ focused, radius }: { focused: boolean; radius: number }) {
  if (!focused) return null;
  return <View pointerEvents="none" style={[styles.ring, { borderRadius: radius + 3 }]} />;
}

export interface IconFieldProps
  extends Omit<TextInputProps, 'value' | 'onChange' | 'onChangeText' | 'style' | 'secureTextEntry' | 'placeholderTextColor' | 'editable' | 'multiline'> {
  /** The icon at the left (the website's `ri-lock-line`). */
  icon: IconName;
  value: string;
  /** Gets the new text (not an event). */
  onChange: (value: string) => void;
  /** A password or PIN: the text is hidden. */
  secure?: boolean;
  /** Shows the eye that reveals a secure field's text. Default: on for a secure field. The PIN field has none, as on the website. */
  reveal?: boolean;
  /** The sentence the server refused it with: the border turns red. The message itself is drawn by the screen, under the field. */
  invalid?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * A field of the sign-in card (`.si-fld`): 48 pt high or more, a 12 radius, a gray border, an icon at the left and, for a
 * secure field, an eye at the right that shows or hides the text. Focus turns the border coral with a soft ring; an error
 * turns it red. The ink inside is fixed (dark on white) in both colour schemes. It grows with the text size, never clips.
 * The eye is a 44 pt button labelled "Show password" or "Hide password".
 */
export const IconField = forwardRef<TextInput, IconFieldProps>(function IconField(
  { icon, value, onChange, secure = false, reveal, invalid = false, style, onFocus, onBlur, ...rest },
  ref,
) {
  const { type } = useTheme();
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const showEye = secure && (reveal ?? true);
  const { fontFamily, fontWeight, maxFontSizeMultiplier } = type.body;

  return (
    <View
      style={[
        styles.box,
        { borderColor: invalid ? WEB.danger : focused ? WEB.focus : WEB.fieldBorder, paddingRight: showEye ? 2 : 12 },
        style,
      ]}
    >
      <Icon name={icon} size={20} color={WEB.muted} />
      <TextInput
        {...rest}
        ref={ref}
        value={value}
        onChangeText={onChange}
        secureTextEntry={secure && !revealed}
        placeholderTextColor={WEB.muted}
        selectionColor={WEB.focus}
        keyboardAppearance="light"
        allowFontScaling
        maxFontSizeMultiplier={maxFontSizeMultiplier}
        onFocus={(event) => {
          setFocused(true);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
        style={[styles.input, { fontFamily, fontWeight, color: WEB.ink }]}
      />
      {showEye ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={revealed ? 'Hide password' : 'Show password'}
          hitSlop={4}
          onPress={() => setRevealed((current) => !current)}
          style={styles.eye}
        >
          <Icon name={revealed ? 'eye-off' : 'eye'} size={22} color={WEB.muted} />
        </Pressable>
      ) : null}
      <FocusRing focused={focused && !invalid} radius={METRICS.fieldRadius} />
    </View>
  );
});

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    minHeight: METRICS.fieldHeight,
    paddingLeft: 12,
    borderWidth: 1,
    borderRadius: METRICS.fieldRadius,
    backgroundColor: WEB.white,
  },
  // 16 pt: the website's field size, and the size that stops iOS zooming into a focused field.
  input: { flex: 1, minWidth: 0, paddingVertical: 10, fontSize: 16, textAlignVertical: 'center' },
  eye: { width: METRICS.hit, height: METRICS.hit, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', top: -4, left: -4, right: -4, bottom: -4, borderWidth: 3, borderColor: WEB.focusRing },
  errorRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 4, marginTop: 5 },
  errorText: { flex: 1 },
});
