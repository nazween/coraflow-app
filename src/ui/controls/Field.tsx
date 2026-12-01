import React, { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from 'react-native';

import { Icon } from '@/ui/Icon';
import { PressableScale } from '@/ui/primitives/PressableScale';
import { Text } from '@/ui/primitives/Text';
import { useTheme } from '@/ui/theme';

import { FieldLabel, FieldMessage, RING_REST, RING_STRONG, Ring } from './parts';

/** From the mockup's ".field": 54 pt high, a 16 radius, 16 pt before the text, 5 pt after the reveal button. */
const MIN_HEIGHT = 54;
const PADDING_LEFT = 16;
const PADDING_RIGHT_WITH_BUTTON = 5;
const GAP = 10;
/** The 19 pt of the field's text and prefix (".field input"): bigger than the 17 pt body role, so it is set here. */
const INPUT_SIZE = 19;
const INPUT_TRACKING = 0.95;
const REVEAL_SIZE = 44;

export interface FieldProps
  extends Omit<
    TextInputProps,
    | 'value'
    | 'onChange'
    | 'onChangeText'
    | 'style'
    | 'secureTextEntry'
    | 'editable'
    | 'multiline'
    | 'placeholderTextColor'
  > {
  /** The text. Fields are controlled: the caller keeps the value. */
  value: string;
  /** Gets the new text (not an event), so it can be react-hook-form's Controller `field.onChange` as it is. */
  onChange: (value: string) => void;
  /** A caps label above the field. Also the input's accessibility label unless `accessibilityLabel` is given. */
  label?: string;
  /** Fixed text before the input, such as "TEST" in front of the digits of a staff ID. */
  prefix?: string;
  /** A password: the text is hidden and a button at the right reveals or hides it. */
  secure?: boolean;
  /** What is wrong, in a sentence. Turns the outline red and shows it with an alert icon under the field. */
  error?: string;
  /** Help under the field, in muted ink. The error replaces it while there is one. */
  hint?: string;
  /** Greyed out and not editable. The text stays muted at 4.5:1 or better. */
  disabled?: boolean;
  /** Keeps the 18 pt line under the field when it has no hint and no error, so the form does not jump. Default true. */
  reserveHint?: boolean;
  /** Lays out the whole block (label, field and the line under it). */
  style?: StyleProp<ViewStyle>;
  /** react-hook-form passes its field's name through a spread; it is not used. */
  name?: string;
}

/**
 * A single-line text field: an optional caps label, a 54 pt box with an outline (1.5 pt, 2 pt sky when focused, 2 pt
 * red with an error), an optional prefix and reveal button, and a hint or error line under it.
 *
 * It is a controlled component, `value` and `onChange(text)`, and a ref to the TextInput, so it works with
 * react-hook-form's Controller by spreading `field`. The whole box focuses the input when touched.
 *
 * Accessibility: the label is the input's accessibility label, and the error (or else the hint) is its
 * accessibilityHint; a new error is also announced. The reveal button says "Show password" or "Hide password".
 * Keyboard options (returnKeyType, onSubmitEditing, autoComplete, textContentType and the rest) go straight to the
 * TextInput. A secure field gets no auto-capitalisation or auto-correction, and the password content type.
 */
export const Field = forwardRef<TextInput, FieldProps>(function Field(
  {
    value,
    onChange,
    label,
    prefix,
    secure = false,
    error,
    hint,
    disabled = false,
    reserveHint = true,
    style,
    accessibilityLabel,
    accessibilityHint,
    onFocus,
    onBlur,
    autoCapitalize,
    autoCorrect,
    textContentType,
    testID,
    // Taken out so it is not passed on to the TextInput (react-hook-form's spread brings it).
    name: _name,
    ...rest
  },
  ref,
) {
  const theme = useTheme();
  const { color } = theme;
  const inputRef = useRef<TextInput>(null);
  useImperativeHandle(ref, () => inputRef.current as TextInput);
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);

  const { fontFamily, fontWeight, maxFontSizeMultiplier } = theme.type.body;
  const emphasised = Boolean(error) || (focused && !disabled);

  return (
    <View style={style}>
      {label ? <FieldLabel>{label}</FieldLabel> : null}
      <Pressable
        accessible={false}
        disabled={disabled}
        onPress={() => inputRef.current?.focus()}
        style={[
          styles.box,
          {
            borderRadius: theme.radius.field,
            backgroundColor: disabled ? color.fill : color.card,
            paddingRight: secure ? PADDING_RIGHT_WITH_BUTTON : PADDING_LEFT,
          },
        ]}
      >
        {prefix ? (
          <Text
            role="body"
            tone={disabled ? 'muted' : 'lagoon'}
            style={[styles.prefix, { borderRightColor: color.sep }]}
          >
            {prefix}
          </Text>
        ) : null}
        <TextInput
          {...rest}
          ref={inputRef}
          testID={testID}
          value={value}
          onChangeText={onChange}
          editable={!disabled}
          secureTextEntry={secure && !revealed}
          placeholderTextColor={color.muted}
          selectionColor={color.skyInk}
          allowFontScaling
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          accessibilityLabel={accessibilityLabel ?? label}
          accessibilityHint={error ?? accessibilityHint ?? hint}
          accessibilityState={{ disabled }}
          autoCapitalize={autoCapitalize ?? (secure ? 'none' : undefined)}
          autoCorrect={autoCorrect ?? (secure ? false : undefined)}
          textContentType={textContentType ?? (secure ? 'password' : undefined)}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          style={[
            styles.input,
            { fontFamily, fontWeight, fontSize: INPUT_SIZE, letterSpacing: INPUT_TRACKING, color: disabled ? color.muted : color.text },
          ]}
        />
        {secure ? (
          <PressableScale
            accessibilityLabel={revealed ? 'Hide password' : 'Show password'}
            disabled={disabled}
            scaleTo={0.92}
            onPress={() => setRevealed((current) => !current)}
            style={styles.reveal}
          >
            <Icon name={revealed ? 'eye-off' : 'eye'} size={24} color={disabled ? color.disabledIcon : color.muted} />
          </PressableScale>
        ) : null}
        <Ring testID="field-ring" radius={theme.radius.field} width={RING_REST} color={disabled ? color.sep : color.lineStrong} visible />
        <Ring
          testID="field-ring-strong"
          radius={theme.radius.field}
          width={RING_STRONG}
          color={error ? color.danger : color.skyInk}
          visible={emphasised}
        />
      </Pressable>
      <FieldMessage testID="field-message" hint={hint} error={error} reserve={reserveHint} />
    </View>
  );
});

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', minHeight: MIN_HEIGHT, paddingLeft: PADDING_LEFT, gap: GAP },
  prefix: { fontSize: INPUT_SIZE, lineHeight: 24, letterSpacing: INPUT_TRACKING, paddingRight: 11, borderRightWidth: 1 },
  input: { flex: 1, minWidth: 0, paddingVertical: 12, textAlignVertical: 'center' },
  reveal: { width: REVEAL_SIZE, height: REVEAL_SIZE, borderRadius: REVEAL_SIZE / 2, alignItems: 'center', justifyContent: 'center' },
});
