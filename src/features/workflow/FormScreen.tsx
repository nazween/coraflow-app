import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Keyboard, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, GlassButton, NAV_BAR_HEIGHT, Text, confirm, useTheme, type IconName } from '@/ui';

export const DISCARD_TITLE = 'Discard your changes?';
export const DISCARD_MESSAGE = 'What you entered will be lost.';

export interface FormScreenProps {
  /** The title in the middle of the bar: "New exit pass". */
  title: string;
  /**
   * The form is finished with: Cancel was pressed (and, when the form is dirty, the person agreed to discard), or the Android
   * back button asked the same. Close the route here (`router.back()`). It is not called after a submit: close the route
   * yourself when the write has been queued.
   */
  onClose: () => void;
  /** True when the person has typed something that is not saved: leaving then asks first. Pass `form.formState.isDirty`. */
  dirty?: boolean;
  /** The fields. Use the UI kit's `Field`, `TextArea`, `Segmented`, `Switch` and the date fields, in `Group`s and `Card`s. */
  children?: React.ReactNode;
  /** The words on the sticky primary button: "Send for approval", "Save". */
  submitLabel: string;
  /** The primary button was pressed. Pass `form.handleSubmit(submit)` from `useSubmit`. */
  onSubmit: () => void;
  /** A spinner on the primary button while the form is being sent; Cancel and the Android back button are off meanwhile. */
  submitting?: boolean;
  /** The primary button is grey and ignores presses. */
  submitDisabled?: boolean;
  /** An icon before the primary button's words. */
  submitIcon?: IconName;
  /** A line above the primary button: "HR will see this after you send it." */
  footnote?: string;
  /** What the Cancel button says. Default "Cancel". */
  closeLabel?: string;
  /** Replaces the words of the discard question. */
  discard?: { title?: string; message?: string; confirmLabel?: string; cancelLabel?: string };
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * The scaffold every form screen of Wave B is built on:
 *  - a solid bar with Cancel and the title;
 *  - a scroll area that keeps the field being typed in above the keyboard, and keeps taps working while the keyboard is up;
 *  - a sticky primary button under it that rides on top of the keyboard, above the home indicator when there is none;
 *  - a discard question ("Discard your changes?") when the form is dirty and the person cancels or presses back.
 *
 *     const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues });
 *     const { submit, busy } = useSubmit((values: Values) => save(values), { form });
 *     <FormScreen title="New exit pass" dirty={form.formState.isDirty} onClose={router.back}
 *       submitLabel="Send for approval" submitting={busy} onSubmit={form.handleSubmit(submit)}>
 *       ...fields...
 *     </FormScreen>
 *
 * A route may also turn the iOS swipe-to-close off while the form is dirty (`gestureEnabled: !dirty`), so the question is
 * not skipped.
 *
 * FormScreen is the whole screen of a full-screen route (`headerShown: false`): it draws its own bar under the status bar.
 * Its keyboard lift assumes it starts at the top of the window, so do not put it under the router's header or inside
 * another view that is offset from the top.
 */
export function FormScreen({
  title,
  onClose,
  dirty = false,
  children,
  submitLabel,
  onSubmit,
  submitting = false,
  submitDisabled = false,
  submitIcon,
  footnote,
  closeLabel = 'Cancel',
  discard,
  style,
  testID = 'form-screen',
}: FormScreenProps) {
  const { color, space } = useTheme();
  const insets = useSafeAreaInsets();
  const [keyboardUp, setKeyboardUp] = useState(false);
  const asking = useRef(false);

  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setKeyboardUp(true));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardUp(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  /** Closes at once for a clean form, or after the person agrees to throw their changes away. */
  const requestClose = useCallback(async () => {
    if (!dirty) {
      onClose();
      return;
    }
    if (asking.current) return;
    asking.current = true;
    try {
      const leave = await confirm({
        title: discard?.title ?? DISCARD_TITLE,
        message: discard?.message ?? DISCARD_MESSAGE,
        confirmLabel: discard?.confirmLabel ?? 'Discard',
        cancelLabel: discard?.cancelLabel ?? 'Keep editing',
        destructive: true,
      });
      if (leave) onClose();
    } finally {
      asking.current = false;
    }
  }, [dirty, onClose, discard?.title, discard?.message, discard?.confirmLabel, discard?.cancelLabel]);

  // The Android back button asks the same question when there is something to lose, and does nothing while the form is
  // being sent (as Cancel); a clean form at rest lets the router go back.
  useEffect(() => {
    if (!dirty && !submitting) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!submitting) void requestClose();
      return true;
    });
    return () => subscription.remove();
  }, [dirty, submitting, requestClose]);

  return (
    <View testID={testID} style={[{ flex: 1, backgroundColor: color.bg }, style]}>
      <View testID={`${testID}-bar`} style={{ paddingTop: insets.top, backgroundColor: color.bg, zIndex: 20 }}>
        <View style={{ height: NAV_BAR_HEIGHT, justifyContent: 'center', paddingHorizontal: space.gutter }}>
          <Text
            role="callout"
            tone="lagoon"
            accessibilityRole="header"
            numberOfLines={1}
            style={{ textAlign: 'center', marginHorizontal: space.hit * 2 }}
          >
            {title}
          </Text>
          <View style={{ position: 'absolute', left: space.gutter, top: (NAV_BAR_HEIGHT - space.hit) / 2 }}>
            <GlassButton testID={`${testID}-close`} label={closeLabel} disabled={submitting} onPress={() => void requestClose()} />
          </View>
        </View>
      </View>

      {/*
        No keyboardVerticalOffset: the frame this view measures already starts under the bar (its y is the bar's height),
        and React Native adds that y to the padding itself. An offset of the bar's height would count the bar twice and
        leave the primary button floating far above the keyboard.
      */}
      <KeyboardAvoidingView testID={`${testID}-keyboard`} style={{ flex: 1 }} behavior="padding">
        <ScrollView
          testID={`${testID}-scroll`}
          style={{ flex: 1 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          showsVerticalScrollIndicator={false}
          contentInsetAdjustmentBehavior="never"
          contentContainerStyle={{ paddingTop: space.sm, paddingBottom: space.xxl }}
        >
          {children}
        </ScrollView>
        <View
          testID={`${testID}-footer`}
          style={{
            paddingHorizontal: space.gutter,
            paddingTop: space.md,
            // The home indicator only needs room when the keyboard is not covering it.
            paddingBottom: keyboardUp ? space.md : Math.max(space.md, insets.bottom),
            backgroundColor: color.bg,
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: color.sep,
            gap: space.sm,
          }}
        >
          {footnote ? (
            <Text role="caption" tone="muted" style={{ textAlign: 'center' }}>
              {footnote}
            </Text>
          ) : null}
          <Button
            testID={`${testID}-submit`}
            label={submitLabel}
            icon={submitIcon}
            loading={submitting}
            disabled={submitDisabled}
            block
            onPress={onSubmit}
          />
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}
