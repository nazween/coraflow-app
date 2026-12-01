import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Icon } from '@/ui/Icon';
import { PressableScale } from '@/ui/primitives/PressableScale';
import { Text } from '@/ui/primitives/Text';
import { duration, useTheme } from '@/ui/theme';

import { LinkButton } from './LinkButton';
import { timing } from './feedback';
import { RING_STRONG, Ring } from './parts';

/** ".sf": 44 pt high, a 14 radius, 12 pt before the icon, 6 pt between the icon and the text. */
const HEIGHT = 44;
const RADIUS = 14;
const PADDING_LEFT = 12;
const GAP = 6;
/** ".search" has 2 pt between the field and the Cancel link, which is "padding:0 6px 0 12px" when it is out. */
const CANCEL_GAP = 2;
const CANCEL_PAD_LEFT = 12;
const CANCEL_PAD_RIGHT = 6;
/** Cancel slides out over 280 ms and fades over 200 ms (".sf-cancel" transitions). */
const SLIDE_MS = 280;
/** Until the real width of "Cancel" is measured, so a first press works before the layout has reported. */
const ESTIMATED_CANCEL_WIDTH = 72;

export interface SearchFieldProps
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
    | 'onSubmitEditing'
  > {
  /** The query. Controlled: the caller keeps the value. */
  value: string;
  /** Gets the new text (not an event). Called with "" by the clear button and by Cancel. */
  onChange: (value: string) => void;
  /** Hint text, and the field's accessibility label unless `accessibilityLabel` is given. Default "Search". */
  placeholder?: string;
  /** Called with the query when the keyboard's Search key is pressed. */
  onSubmit?: (value: string) => void;
  /** Called after Cancel has cleared the field and dropped the keyboard. */
  onCancel?: () => void;
  /** Called after the clear button has emptied the field. */
  onClear?: () => void;
  /** Lays out the whole row (field and Cancel). The mockup pads it 16 pt at the sides and 10 pt below. */
  style?: StyleProp<ViewStyle>;
  /** react-hook-form passes its field's name through a spread; it is not used. */
  name?: string;
}

/**
 * The search field of the mockup: a 44 pt fill pill with a magnifier, the text, and a clear button that shows once
 * there is text. When the field is focused or has text, a Cancel link slides in beside it (280 ms), which clears the
 * text and drops the keyboard; under Reduce Motion it fades in without sliding. The pill turns card white with a 2 pt
 * sky outline while focused.
 *
 * Controlled (`value`, `onChange(text)`) with a ref to the TextInput. A screen reader hears a search field; the
 * clear button is "Clear search" and Cancel is "Cancel". The text keeps 4.5:1 on the pill (text on fill2, muted
 * placeholder on fill2, in both schemes).
 */
export const SearchField = forwardRef<TextInput, SearchFieldProps>(function SearchField(
  {
    value,
    onChange,
    placeholder = 'Search',
    onSubmit,
    onCancel,
    onClear,
    style,
    accessibilityLabel,
    onFocus,
    onBlur,
    testID,
    // Taken out so it is not passed on to the TextInput (react-hook-form's spread brings it).
    name: _name,
    ...rest
  },
  ref,
) {
  const theme = useTheme();
  const { color, reduceMotion } = theme;
  const inputRef = useRef<TextInput>(null);
  useImperativeHandle(ref, () => inputRef.current as TextInput);
  const [focused, setFocused] = useState(false);
  const [cancelWidth, setCancelWidth] = useState(ESTIMATED_CANCEL_WIDTH);

  const hasText = value.length > 0;
  const active = focused || hasText;

  const reveal = useSharedValue(active ? 1 : 0);
  const fade = useSharedValue(active ? 1 : 0);
  useEffect(() => {
    const target = active ? 1 : 0;
    reveal.value = reduceMotion ? target : withTiming(target, timing(SLIDE_MS, 'ease'));
    fade.value = withTiming(target, timing(duration.fade));
  }, [active, reduceMotion, reveal, fade]);

  const slotStyle = useAnimatedStyle(() => ({ width: reveal.value * (cancelWidth + CANCEL_GAP), opacity: fade.value }));

  const { fontFamily, fontWeight, maxFontSizeMultiplier } = theme.type.body;

  const handleFocus: NonNullable<TextInputProps['onFocus']> = (event) => {
    setFocused(true);
    onFocus?.(event);
  };
  const handleBlur: NonNullable<TextInputProps['onBlur']> = (event) => {
    setFocused(false);
    onBlur?.(event);
  };

  return (
    <View style={[styles.row, style]}>
      <Pressable
        accessible={false}
        onPress={() => inputRef.current?.focus()}
        style={[
          styles.field,
          { borderRadius: RADIUS, backgroundColor: focused ? color.card : color.fill2 },
        ]}
      >
        <Icon name="search" size={20} color={color.muted} />
        <TextInput
          {...rest}
          ref={inputRef}
          testID={testID}
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor={color.muted}
          selectionColor={color.skyInk}
          accessibilityRole="search"
          accessibilityLabel={accessibilityLabel ?? placeholder}
          allowFontScaling
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          returnKeyType="search"
          autoCorrect={false}
          autoCapitalize="none"
          clearButtonMode="never"
          onSubmitEditing={(event) => onSubmit?.(event.nativeEvent.text)}
          onFocus={handleFocus}
          onBlur={handleBlur}
          style={[styles.input, { fontFamily, fontWeight, fontSize: theme.type.body.fontSize, color: color.text }]}
        />
        {hasText ? (
          <PressableScale
            accessibilityLabel="Clear search"
            scaleTo={0.92}
            onPress={() => {
              onChange('');
              onClear?.();
              inputRef.current?.focus();
            }}
            style={styles.clear}
          >
            <Icon name="x-circle" size={20} color={color.muted} cutoutColor={focused ? color.card : color.fill2} />
          </PressableScale>
        ) : (
          <View style={styles.clear} />
        )}
        <Ring
          testID="search-ring"
          radius={RADIUS}
          width={RING_STRONG}
          color={color.skyInk}
          visible={focused}
        />
      </Pressable>

      {/* The width of "Cancel" with its padding, measured here because it changes with the text size and the slot below is clipped. */}
      <View
        testID="search-cancel-measure"
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.measure}
        onLayout={(event) => setCancelWidth(Math.ceil(event.nativeEvent.layout.width))}
      >
        <Text role="body" numberOfLines={1} style={styles.measureText}>
          Cancel
        </Text>
      </View>
      <Animated.View
        testID="search-cancel-slot"
        pointerEvents={active ? 'auto' : 'none'}
        accessibilityElementsHidden={!active}
        importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
        style={[styles.slot, slotStyle]}
      >
        <View style={{ width: cancelWidth, marginLeft: CANCEL_GAP }}>
          <LinkButton
            label="Cancel"
            style={styles.cancel}
            onPress={() => {
              onChange('');
              inputRef.current?.blur();
              setFocused(false);
              onCancel?.();
            }}
          />
        </View>
      </Animated.View>
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  field: { flex: 1, minWidth: 0, minHeight: HEIGHT, flexDirection: 'row', alignItems: 'center', gap: GAP, paddingLeft: PADDING_LEFT },
  input: { flex: 1, minWidth: 0, paddingVertical: 0, minHeight: HEIGHT, textAlignVertical: 'center' },
  clear: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  slot: { overflow: 'hidden' },
  cancel: { paddingLeft: CANCEL_PAD_LEFT, paddingRight: CANCEL_PAD_RIGHT, alignSelf: 'stretch' },
  measure: { position: 'absolute', top: 0, left: 0, opacity: 0 },
  measureText: { paddingLeft: CANCEL_PAD_LEFT, paddingRight: CANCEL_PAD_RIGHT },
});
