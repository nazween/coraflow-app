import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Text } from '@/ui/primitives/Text';
import { duration, useTheme } from '@/ui/theme';

import { timing, useCodeFeedback, useItemStatus, type CodeStatus } from './feedback';
import { RING_REST, RING_STRONG } from './parts';

/** The number of boxes: the codes of this app are six digits. */
export const OTP_LENGTH = 6;
/** ".otp i": 44 x 54 pt boxes with a 14 radius, 8 pt apart. */
const BOX_WIDTH = 44;
const BOX_HEIGHT = 54;
const BOX_RADIUS = 14;
const BOX_GAP = 8;
/** ".otp i": 26 pt digits in Roboto SemiBold. */
const DIGIT_SIZE = 26;
const DIGIT_LINE = 30;
/** A digit lands with a pop from 0.8 to 1 on the spring curve in 200 ms. */
const POP_FROM = 0.8;
const POP_MS = 200;

export interface OtpBoxesProps {
  /** The digits entered so far, "" to six digits. Controlled: the caller keeps the value. */
  value: string;
  /** Gets the digits after every change: only 0 to 9, at most six. A paste or an SMS autofill arrives as one change. */
  onChange: (value: string) => void;
  /** Called once, with the six digits, when the code becomes complete (typed, pasted or filled in from an SMS). */
  onComplete?: (code: string) => void;
  /**
   * "idle" while typing. "error" for a wrong code: the boxes turn red and shake (a flash of red under Reduce Motion)
   * with the error haptic. "ok" for a right one: the boxes turn teal 45 ms apart, with the success haptic.
   */
  status?: CodeStatus;
  /** Greyed out and not editable (a locked or expired code). */
  disabled?: boolean;
  /** Opens the keyboard when the boxes appear. */
  autoFocus?: boolean;
  /** What a screen reader says for the input. Default "6-digit code". */
  accessibilityLabel?: string;
  onFocus?: TextInputProps['onFocus'];
  onBlur?: TextInputProps['onBlur'];
  /** Lays out the control (it is 304 pt wide and centres itself). */
  style?: StyleProp<ViewStyle>;
  testID?: string;
  /** react-hook-form passes its field's name through a spread; it is not used. */
  name?: string;
}

interface BoxProps {
  index: number;
  digit: string;
  current: boolean;
  disabled: boolean;
  status: CodeStatus;
}

/** One box of the code: the card, its outline layers, and the digit that pops in. */
function OtpBox({ index, digit, current, disabled, status }: BoxProps) {
  const theme = useTheme();
  const { color, reduceMotion } = theme;
  const { err, ok } = useItemStatus(status, index);
  const pop = useSharedValue(1);
  const focus = useSharedValue(current ? 1 : 0);
  const lastDigit = useRef(digit);

  useEffect(() => {
    if (digit && !lastDigit.current && !reduceMotion) {
      pop.value = POP_FROM;
      pop.value = withTiming(1, timing(POP_MS, 'spring'));
    }
    lastDigit.current = digit;
  }, [digit, reduceMotion, pop]);

  useEffect(() => {
    focus.value = withTiming(current ? 1 : 0, timing(duration.press));
  }, [current, focus]);

  const popStyle = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));
  const errRing = useAnimatedStyle(() => ({ opacity: err.value }));
  const okRing = useAnimatedStyle(() => ({ opacity: ok.value }));
  const focusRing = useAnimatedStyle(() => ({ opacity: focus.value }));

  const ring = (width: number, tint: string) => ({ borderRadius: BOX_RADIUS, borderWidth: width, borderColor: tint });

  return (
    <View
      testID={`otp-box-${index}`}
      style={[styles.box, { backgroundColor: disabled ? color.fill : color.card, borderRadius: BOX_RADIUS }]}
    >
      <View style={[styles.layer, ring(RING_REST, disabled ? color.sep : color.lineStrong)]} />
      <Animated.View testID={`otp-box-${index}-focus`} style={[styles.layer, ring(RING_STRONG, color.skyInk), focusRing]} />
      <Animated.View testID={`otp-box-${index}-err`} style={[styles.layer, ring(RING_STRONG, color.danger), errRing]} />
      <Animated.View testID={`otp-box-${index}-ok`} style={[styles.layer, ring(RING_STRONG, color.tealInk), okRing]} />
      <Animated.View style={popStyle}>
        <Text role="title2" tone={disabled ? 'muted' : 'lagoon'} tabular style={styles.digit}>
          {digit}
        </Text>
      </Animated.View>
    </View>
  );
}

/**
 * Six boxes for a one-time code, over one invisible text input that does all the typing (the mockup's ".otp-wrap"):
 * touching the boxes opens the number keyboard, and the code is typed, deleted, pasted or filled in from an SMS in
 * that one input, so it works with the system's own handling. It asks for the "one-time code" content type (iOS
 * `textContentType="oneTimeCode"`; Android `autoComplete="sms-otp"`), which makes the phone offer the code from a
 * message. Anything that is not a digit is dropped, and a paste of more than six digits keeps the first six.
 *
 * `onComplete` fires once each time the code reaches six digits (not again for further keystrokes, and again after the
 * value has been cleared and refilled). A digit added plays a light haptic and pops in; `status` "error" shakes the
 * boxes red with the error haptic (a red flash under Reduce Motion); "ok" turns them teal one after another with the
 * success haptic. The current box has a 2 pt sky outline while the input has focus.
 *
 * A screen reader finds the input, labelled "6-digit code", and skips the boxes, which only repeat what it reads.
 *
 * The input is hidden by transparent text, not by opacity: iOS does not hit-test a view below 0.01 alpha, so an
 * input with opacity 0 could not be tapped (no keyboard, no Paste menu). The row of boxes also focuses the input
 * when pressed, and the caret is held at the end so a keystroke never edits the middle of the code.
 */
export const OtpBoxes = forwardRef<TextInput, OtpBoxesProps>(function OtpBoxes(
  {
    value,
    onChange,
    onComplete,
    status = 'idle',
    disabled = false,
    autoFocus = false,
    accessibilityLabel = `${OTP_LENGTH}-digit code`,
    onFocus,
    onBlur,
    style,
    testID,
    name: _name,
  },
  ref,
) {
  const inputRef = useRef<TextInput>(null);
  useImperativeHandle(ref, () => inputRef.current as TextInput);
  const [focused, setFocused] = useState(false);
  const completed = useRef(false);

  const digits = value.replace(/\D/g, '').slice(0, OTP_LENGTH);
  const shake = useCodeFeedback(digits.length, status);

  // Once the caller clears or shortens the code (a wrong code is wiped, a new one is asked for), the next full code counts again.
  useEffect(() => {
    if (digits.length < OTP_LENGTH) completed.current = false;
  }, [digits.length]);

  const handleChange = (text: string) => {
    const next = text.replace(/\D/g, '').slice(0, OTP_LENGTH);
    if (next.length < OTP_LENGTH) completed.current = false;
    onChange(next);
    if (next.length === OTP_LENGTH && !completed.current) {
      completed.current = true;
      onComplete?.(next);
    }
  };

  const currentIndex = Math.min(digits.length, OTP_LENGTH - 1);

  return (
    <View style={[styles.wrap, style]}>
      <Pressable
        testID={testID ? `${testID}-boxes` : undefined}
        accessible={false}
        disabled={disabled}
        onPress={() => inputRef.current?.focus()}
      >
        <Animated.View
          style={[styles.row, shake]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {Array.from({ length: OTP_LENGTH }, (_, index) => (
            <OtpBox
              key={index}
              index={index}
              digit={digits[index] ?? ''}
              current={focused && !disabled && index === currentIndex}
              disabled={disabled}
              status={status}
            />
          ))}
        </Animated.View>
      </Pressable>
      <TextInput
        ref={inputRef}
        testID={testID}
        value={digits}
        onChangeText={handleChange}
        editable={!disabled}
        autoFocus={autoFocus}
        keyboardType="number-pad"
        inputMode="numeric"
        textContentType="oneTimeCode"
        autoComplete={Platform.OS === 'android' ? 'sms-otp' : 'one-time-code'}
        importantForAutofill="yes"
        autoCorrect={false}
        spellCheck={false}
        caretHidden
        selectionColor="transparent"
        selection={{ start: digits.length, end: digits.length }}
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ disabled }}
        onFocus={(event) => {
          setFocused(true);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
        style={styles.input}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { width: OTP_LENGTH * BOX_WIDTH + (OTP_LENGTH - 1) * BOX_GAP, alignSelf: 'center' },
  row: { flexDirection: 'row', gap: BOX_GAP },
  box: { width: BOX_WIDTH, minHeight: BOX_HEIGHT, alignItems: 'center', justifyContent: 'center' },
  layer: { ...StyleSheet.absoluteFill },
  digit: { fontSize: DIGIT_SIZE, lineHeight: DIGIT_LINE, textAlign: 'center' },
  // The input covers the boxes and its text is transparent: it is still what the finger touches and the keyboard
  // types into. Opacity stays 1, as iOS skips views under 0.01 alpha when it hit-tests a touch.
  input: { ...StyleSheet.absoluteFill, color: 'transparent', backgroundColor: 'transparent', fontSize: 16 },
});
