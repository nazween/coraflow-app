import React, { forwardRef, useContext, useEffect } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, View, findNodeHandle, type StyleProp, type ViewStyle } from 'react-native';

import { Button, Icon, LinkButton, Sheet, Text, useTheme, type IconName } from '@/ui';
// Not exported from '@/ui': the context the sheet host sets around a sheet's content. It tells a field that it sits in a sheet.
import { SheetContext } from '@/ui/overlays/Sheet';

/** The look of `Field`: a 54 pt box with a 16 radius, 1.5 pt outline (2 pt sky when open, red with an error). */
const MIN_HEIGHT = 54;
const PADDING = 16;
const GAP = 10;
const VALUE_SIZE = 19;
const VALUE_TRACKING = 0.95;
const RING_REST = 1.5;
const RING_STRONG = 2;

/** What the three date and time fields give to their ref, so react-hook-form can focus a field that has an error. */
export interface PickerFieldHandle {
  /** Moves screen reader focus to the field. It does not open the picker. */
  focus(): void;
  /** Opens the picker. */
  open(): void;
  /** Closes the picker without changing the value. */
  close(): void;
}

/** Moves screen reader focus to a view, for a field that has an error. Never throws. */
export function focusView(node: View | null): void {
  try {
    const handle = node ? findNodeHandle(node) : null;
    if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
  } catch {
    // Focus is a nicety.
  }
}

export interface PickerFieldProps {
  /** A caps label above the box. Also the start of what a screen reader says. */
  label?: string;
  /** The value as text. Empty shows the placeholder. */
  valueText?: string;
  /** Shown in muted ink while there is no value. */
  placeholder?: string;
  /** The icon at the end of the box. */
  icon: IconName;
  /** What is wrong, in a sentence. Turns the outline red and shows it with an alert icon under the box. */
  error?: string;
  /** Help under the box, in muted ink. The error replaces it while there is one. */
  hint?: string;
  /** Greyed out and not pressable. */
  disabled?: boolean;
  /** Keeps the 18 pt line under the box when it has no hint and no error, so the form does not jump. Default true. */
  reserveHint?: boolean;
  /** The picker is open: the outline is the strong one and a screen reader hears "expanded". */
  open?: boolean;
  /** Opens the picker. */
  onPress: () => void;
  /** What a screen reader says instead of the label and the value. */
  accessibilityLabel?: string;
  /** Lays out the whole block (label, box and the line under it). */
  style?: StyleProp<ViewStyle>;
  testID?: string;
  /** react-hook-form passes its field's name through a spread; it is not used. */
  name?: string;
}

/**
 * The box the date and time fields are made of, built like `Field`: a caps label, a 54 pt box with the value (or a muted
 * placeholder) and an icon, and a hint or error line under it. It is a button that opens a picker.
 *
 * Accessibility: it reads as "<label>, <value or not set>", with the error (or else the hint) as its hint, and says
 * "disabled" or "expanded" through its state. A new error is announced.
 */
export const PickerField = forwardRef<View, PickerFieldProps>(function PickerField(
  { label, valueText, placeholder = '', icon, error, hint, disabled = false, reserveHint = true, open = false, onPress, accessibilityLabel, style, testID, name: _name },
  ref,
) {
  const theme = useTheme();
  const { color } = theme;
  const { fontFamily, fontWeight } = theme.type.body;
  const filled = Boolean(valueText);
  const emphasised = Boolean(error) || (open && !disabled);
  const message = error ?? hint;

  useEffect(() => {
    if (error) AccessibilityInfo.announceForAccessibility(error);
  }, [error]);

  return (
    <View style={style} testID={testID}>
      {label ? (
        <Text
          role="caption"
          tone="muted"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={styles.label}
        >
          {label}
        </Text>
      ) : null}
      <Pressable
        ref={ref}
        testID={testID ? `${testID}-box` : 'picker-field-box'}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? `${label ? `${label}, ` : ''}${filled ? valueText : 'not set'}`}
        accessibilityHint={error ?? hint}
        accessibilityState={{ disabled, expanded: open }}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [
          styles.box,
          {
            borderRadius: theme.radius.field,
            backgroundColor: disabled ? color.fill : pressed ? color.pressedCard : color.card,
          },
        ]}
      >
        <Text
          role="body"
          tone={disabled ? 'muted' : filled ? 'lagoon' : 'muted'}
          style={[styles.value, { fontFamily, fontWeight, fontSize: VALUE_SIZE, letterSpacing: VALUE_TRACKING }]}
          testID="picker-field-value"
        >
          {filled ? valueText : placeholder}
        </Text>
        <Icon name={icon} size={22} color={disabled ? color.disabledIcon : color.muted} />
        <View
          pointerEvents="none"
          testID="picker-field-ring"
          style={[StyleSheet.absoluteFill, { borderRadius: theme.radius.field, borderWidth: RING_REST, borderColor: disabled ? color.sep : color.lineStrong }]}
        />
        {emphasised ? (
          <View
            pointerEvents="none"
            testID="picker-field-ring-strong"
            style={[
              StyleSheet.absoluteFill,
              { borderRadius: theme.radius.field, borderWidth: RING_STRONG, borderColor: error ? color.danger : color.skyInk },
            ]}
          />
        ) : null}
      </Pressable>
      <View testID="picker-field-message" style={[styles.message, reserveHint ? styles.reserved : null]}>
        {error ? <Icon name="alert" size={15} color={color.danger} /> : null}
        {message ? (
          <Text role="caption" tone={error ? 'danger' : 'muted'} style={styles.messageText}>
            {message}
          </Text>
        ) : null}
      </View>
    </View>
  );
});

/**
 * True when the field is drawn inside a sheet. The UI kit shows one sheet at a time, so a picker sheet opened from there would
 * close the host sheet (and the field with it); such a field opens its picker in place, under the box, instead.
 */
export function useInSheet(): boolean {
  return useContext(SheetContext) !== null;
}

export interface PickerSurfaceProps {
  /** The picker is open. */
  visible: boolean;
  /** The person closed the picker sheet (swipe, scrim, close button). Not called for the in-place picker. */
  onClose: () => void;
  /** The sheet's title; also what a screen reader calls the in-place picker. */
  title: string;
  /** The box that opened the picker, so focus goes back to it when the sheet closes. */
  opener: React.RefObject<View | null>;
  /** Draw the picker in place under the box instead of in a sheet. */
  inline: boolean;
  testID?: string;
  children: React.ReactNode;
}

/** Where a field's picker is drawn: in its own sheet, or in place under the box when the field already sits in a sheet. */
export function PickerSurface({ visible, onClose, title, opener, inline, testID, children }: PickerSurfaceProps) {
  if (inline) {
    if (!visible) return null;
    return (
      <View testID={testID ? `${testID}-inline` : undefined} accessibilityLabel={title} style={styles.inline}>
        {children}
      </View>
    );
  }
  return (
    <Sheet visible={visible} onClose={onClose} title={title} opener={opener}>
      {children}
    </Sheet>
  );
}

export interface PickerFooterProps {
  /** Quiet actions on the left: "Today", "Now", "Clear". */
  actions: { label: string; onPress: () => void; disabled?: boolean }[];
  /** The main action, "Done". */
  onDone: () => void;
  doneDisabled?: boolean;
  doneLabel?: string;
}

/** The row under a picker in its sheet: quiet links on the left and the coral "Done" button on the right. */
export function PickerFooter({ actions, onDone, doneDisabled = false, doneLabel = 'Done' }: PickerFooterProps) {
  return (
    <View style={styles.footer} testID="picker-footer">
      <View style={styles.actions}>
        {actions.map((action) => (
          <LinkButton key={action.label} label={action.label} disabled={action.disabled} onPress={action.onPress} />
        ))}
      </View>
      <Button label={doneLabel} variant="primary" disabled={doneDisabled} onPress={onDone} style={styles.done} />
    </View>
  );
}

const styles = StyleSheet.create({
  label: { marginHorizontal: 4, marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.65 },
  box: { flexDirection: 'row', alignItems: 'center', minHeight: MIN_HEIGHT, paddingHorizontal: PADDING, gap: GAP },
  value: { flex: 1, minWidth: 0, paddingVertical: 12 },
  message: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 7, marginHorizontal: 4 },
  reserved: { minHeight: 18 },
  messageText: { flexShrink: 1 },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 8, flexWrap: 'wrap' },
  actions: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, flexWrap: 'wrap' },
  done: { minWidth: 120 },
  inline: { marginTop: 4, marginBottom: 12 },
});
