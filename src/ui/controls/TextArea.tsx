import React, { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from 'react-native';

import { typeStyleWithWeight, useTheme } from '@/ui/theme';

import { FieldLabel, FieldMessage, RING_REST, RING_STRONG, Ring } from './parts';

/** From the mockup's ".ta": at least 64 pt high, a 16 radius, 12 pt above and below the text, 14 pt at the sides. */
const MIN_HEIGHT = 64;
const PADDING_Y = 12;
const PADDING_X = 14;
/** The text grows with its content up to this height, then scrolls. About eight lines of 15 pt text. */
const DEFAULT_MAX_HEIGHT = 200;
/** ".ta" text is 15 pt on a 1.4 line. */
const LINE_HEIGHT = 21;

export interface TextAreaProps
  extends Omit<
    TextInputProps,
    | 'value'
    | 'onChange'
    | 'onChangeText'
    | 'style'
    | 'editable'
    | 'multiline'
    | 'secureTextEntry'
    | 'placeholderTextColor'
  > {
  /** The text. Controlled: the caller keeps the value. */
  value: string;
  /** Gets the new text (not an event), so it can be react-hook-form's Controller `field.onChange` as it is. */
  onChange: (value: string) => void;
  /** A caps label above the box. Also the input's accessibility label unless `accessibilityLabel` is given. */
  label?: string;
  /** Help under the box in muted ink. The error replaces it while there is one. */
  hint?: string;
  /** What is wrong, in a sentence: a red 2 pt outline and the sentence with an alert icon under the box. */
  error?: string;
  /** Greyed out and not editable. The text stays muted at 4.5:1 or better. */
  disabled?: boolean;
  /** The least height of the box (default 64). */
  minHeight?: number;
  /** The most height of the box before it scrolls (default 200). */
  maxHeight?: number;
  /** Keeps the line under the box when it has no hint and no error. Default false. */
  reserveHint?: boolean;
  /** Lays out the whole block (label, box and the line under it). */
  style?: StyleProp<ViewStyle>;
  /** react-hook-form passes its field's name through a spread; it is not used. */
  name?: string;
}

/**
 * A multi-line text box that grows with what is typed: at least 64 pt, then as tall as its text, then a scroll after
 * `maxHeight`. Same outline, label, hint and error behaviour as Field. Controlled (`value`, `onChange(text)`), a ref
 * to the TextInput, and it works with react-hook-form's Controller by spreading `field`.
 */
export const TextArea = forwardRef<TextInput, TextAreaProps>(function TextArea(
  {
    value,
    onChange,
    label,
    hint,
    error,
    disabled = false,
    minHeight = MIN_HEIGHT,
    maxHeight = DEFAULT_MAX_HEIGHT,
    reserveHint = false,
    style,
    accessibilityLabel,
    accessibilityHint,
    onFocus,
    onBlur,
    onContentSizeChange,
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
  const [contentHeight, setContentHeight] = useState(0);

  // What a person types is reading text: Regular 400 at the subhead size.
  const { fontFamily, fontWeight, maxFontSizeMultiplier } = typeStyleWithWeight('subhead', theme.fonts, 'regular');
  const emphasised = Boolean(error) || (focused && !disabled);
  const wanted = contentHeight + PADDING_Y * 2;
  const height = Math.min(maxHeight, Math.max(minHeight, wanted));

  return (
    <View style={style}>
      {label ? <FieldLabel>{label}</FieldLabel> : null}
      <Pressable
        accessible={false}
        disabled={disabled}
        onPress={() => inputRef.current?.focus()}
        style={{ borderRadius: theme.radius.field, backgroundColor: disabled ? color.fill : color.card }}
      >
        <TextInput
          {...rest}
          ref={inputRef}
          testID={testID}
          multiline
          value={value}
          onChangeText={onChange}
          editable={!disabled}
          scrollEnabled={wanted > maxHeight}
          placeholderTextColor={color.muted}
          selectionColor={color.skyInk}
          allowFontScaling
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          accessibilityLabel={accessibilityLabel ?? label}
          accessibilityHint={error ?? accessibilityHint ?? hint}
          accessibilityState={{ disabled }}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          onContentSizeChange={(event) => {
            setContentHeight(event.nativeEvent.contentSize.height);
            onContentSizeChange?.(event);
          }}
          style={[
            styles.input,
            {
              height,
              fontFamily,
              fontWeight,
              fontSize: theme.type.subhead.fontSize,
              lineHeight: LINE_HEIGHT,
              color: disabled ? color.muted : color.text,
            },
          ]}
        />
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
  input: { paddingHorizontal: PADDING_X, paddingVertical: PADDING_Y, textAlignVertical: 'top' },
});
