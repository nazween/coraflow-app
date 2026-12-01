import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Keyboard, Modal, Pressable, StyleSheet, TextInput, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon } from '@/ui/Icon';
import { Text } from '@/ui/primitives/Text';
import { useTheme } from '@/ui/theme';

import { METRICS, WEB } from '../brand';
import {
  EMPLOYEE_NUMBER_MAX_LENGTH,
  PREFIX_MENU,
  normaliseEmployeeId,
  prefixLabel,
  stripEmployeeId,
  type EmployeeIdParts,
  type IdPrefix,
} from '../employeeId';
import { FieldError, FieldLabel, FocusRing } from './IconField';

export interface EmployeeIdFieldProps {
  prefix: IdPrefix;
  /** The number: digits under a prefix, letters under Other ID. */
  value: string;
  /** Gets the new prefix and number whenever either changes (the screen joins them with `combineEmployeeId`). */
  onChange: (next: EmployeeIdParts) => void;
  /** What the server or the form refused it with, shown under the field. */
  error?: string | null;
  /** The Return key (or "Next") on the number field. */
  onSubmitEditing?: () => void;
  autoFocus?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const MENU_WIDTH = 170;

interface Anchor {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where the menu opens if the chip could not be measured at all (it normally is, within a frame of the menu showing). */
const FALLBACK_ANCHOR: Anchor = { x: 40, y: 160, width: 78, height: METRICS.fieldHeight };

/** How long the menu waits, unseen, for the chip's position before it opens at the fallback place instead. */
const MEASURE_GRACE_MS = 400;

/**
 * The Employee ID of the website's sign-in page (`.si-idf`): a prefix chip (CCM, TGI, TP or Other ID) joined to the number
 * field. Digits only under a prefix, letters only under Other ID; a whole ID typed or filled in (`tgi9002`, `sysadmin`) sets
 * the prefix by itself, exactly as the page does (see employeeId.ts). The chip opens a menu of the four choices.
 *
 * VoiceOver: the chip is a button, "Employee ID prefix, CCM", and the number field is "Employee number" (under Other ID,
 * "Employee ID"). The menu is a modal list of buttons, each at least 44 pt high; the current prefix is "selected".
 * The tap-outside backdrop is a sibling drawn behind the menu, never its parent: on iOS an accessible view hides everything
 * inside it from VoiceOver, so a backdrop around the menu would leave only one "Close" button and no row to pick. VoiceOver
 * closes the menu with the escape gesture (two-finger scrub), Android with the back button.
 *
 * The menu's place is measured when the modal has shown (and again when the keyboard has gone), not in the same tick as
 * the keyboard is dismissed: until then the scroll view may still be moving, and the menu waits unseen rather than open
 * away from the chip.
 */
export const EmployeeIdField = forwardRef<TextInput, EmployeeIdFieldProps>(function EmployeeIdField(
  { prefix, value, onChange, error, onSubmitEditing, autoFocus, style, testID },
  ref,
) {
  const { type } = useTheme();
  const inputRef = useRef<TextInput>(null);
  useImperativeHandle(ref, () => inputRef.current as TextInput);
  const chipRef = useRef<View>(null);
  const [focused, setFocused] = useState(false);
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const focusTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const graceTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(
    () => () => {
      clearTimeout(focusTimer.current);
      clearTimeout(graceTimer.current);
    },
    [],
  );

  const other = prefix === 'Other';
  const { fontFamily, fontWeight, maxFontSizeMultiplier } = type.body;

  const measureChip = useCallback(() => {
    chipRef.current?.measureInWindow((x, y, width, height) => setAnchor({ x, y, width, height }));
  }, []);

  // While the menu is open, the keyboard going away moves the card: measure the chip again once it has gone.
  useEffect(() => {
    if (!open) return undefined;
    const sub = Keyboard.addListener('keyboardDidHide', measureChip);
    return () => sub.remove();
  }, [open, measureChip]);

  const openMenu = () => {
    Keyboard.dismiss();
    // Forget the last place: the card may have scrolled since the menu was last open.
    setAnchor(null);
    clearTimeout(graceTimer.current);
    graceTimer.current = setTimeout(() => setAnchor((now) => now ?? FALLBACK_ANCHOR), MEASURE_GRACE_MS);
    setOpen(true);
  };

  const closeMenu = useCallback(() => {
    clearTimeout(graceTimer.current);
    setOpen(false);
  }, []);

  const pick = (next: IdPrefix) => {
    // Not normaliseEmployeeId: leaving Other ID with letters in the field must not switch straight back to it.
    onChange({ prefix: next, value: stripEmployeeId(value, next) });
    closeMenu();
    // The menu is a modal: the number field takes the focus once it has gone, as the website's does.
    clearTimeout(focusTimer.current);
    focusTimer.current = setTimeout(() => inputRef.current?.focus(), 120);
  };

  const place = anchor ?? FALLBACK_ANCHOR;
  // Unseen until the chip has been measured (the rows stay in the tree, so nothing is lost if a measurement never comes).
  const measured = anchor !== null;

  return (
    <View style={style}>
      <FieldLabel style={styles.label}>Employee ID</FieldLabel>
      <View
        style={[
          styles.box,
          { borderColor: error ? WEB.danger : focused ? WEB.focus : WEB.fieldBorder },
        ]}
      >
        <Pressable
          ref={chipRef}
          testID={testID ? `${testID}-prefix` : undefined}
          accessibilityRole="button"
          accessibilityLabel={`Employee ID prefix, ${prefixLabel(prefix)}`}
          accessibilityHint="Opens the list of prefixes"
          accessibilityState={{ expanded: open }}
          onPress={openMenu}
          style={styles.chip}
        >
          <Text role="subhead" style={{ color: WEB.chipInk }}>
            {prefix}
          </Text>
          <Icon name="chev-r" size={16} color={WEB.chipInk} strokeWidth="strong" style={styles.chevron} />
        </Pressable>
        <TextInput
          ref={inputRef}
          testID={testID}
          value={value}
          onChangeText={(text) => onChange(normaliseEmployeeId(text, prefix))}
          placeholder={other ? 'Enter your full ID' : 'Number'}
          placeholderTextColor={WEB.muted}
          selectionColor={WEB.focus}
          keyboardAppearance="light"
          keyboardType={other ? 'default' : 'number-pad'}
          accessibilityLabel={other ? 'Employee ID' : 'Employee number'}
          autoComplete="username"
          textContentType="username"
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          autoFocus={autoFocus}
          maxLength={EMPLOYEE_NUMBER_MAX_LENGTH}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={onSubmitEditing}
          allowFontScaling
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[styles.input, { fontFamily, fontWeight, color: WEB.ink }]}
        />
        <FocusRing focused={focused && !error} radius={METRICS.fieldRadius} />
      </View>
      <FieldError text={error} testID={testID ? `${testID}-error` : undefined} />

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={closeMenu}
        onShow={measureChip}
        statusBarTranslucent
      >
        <View style={styles.layer}>
          {/* Behind the menu, not around it (see the note above). */}
          <Pressable
            testID={testID ? `${testID}-backdrop` : undefined}
            accessibilityLabel="Close the list of prefixes"
            accessibilityRole="button"
            onPress={closeMenu}
            style={StyleSheet.absoluteFill}
          />
          <View
            testID={testID ? `${testID}-menu` : undefined}
            accessibilityViewIsModal
            onAccessibilityEscape={closeMenu}
            style={[styles.menu, { top: place.y + place.height + 4, left: place.x, opacity: measured ? 1 : 0 }]}
          >
            {PREFIX_MENU.map((entry, index) => {
              const current = entry.value === prefix;
              return (
                <React.Fragment key={entry.value}>
                  {entry.value === 'Other' && index > 0 ? <View style={styles.divider} /> : null}
                  <Pressable
                    accessibilityRole="menuitem"
                    accessibilityLabel={entry.label}
                    accessibilityState={{ selected: current }}
                    onPress={() => pick(entry.value)}
                    style={({ pressed }) => [styles.item, pressed ? styles.itemPressed : null]}
                  >
                    <Text role="subhead" style={{ color: current ? WEB.chipInk : WEB.ink }}>
                      {entry.label}
                    </Text>
                    {current ? <Icon name="check" size={18} color={WEB.chipInk} strokeWidth="strong" /> : null}
                  </Pressable>
                </React.Fragment>
              );
            })}
          </View>
        </View>
      </Modal>
    </View>
  );
});

const styles = StyleSheet.create({
  label: { marginBottom: 6 },
  box: {
    flexDirection: 'row',
    alignItems: 'stretch',
    minHeight: METRICS.fieldHeight,
    borderWidth: 1,
    borderRadius: METRICS.fieldRadius,
    backgroundColor: WEB.white,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 2,
    minWidth: 78,
    minHeight: METRICS.hit,
    paddingLeft: 13,
    paddingRight: 8,
    backgroundColor: WEB.chipFill,
    borderRightWidth: 1,
    borderRightColor: WEB.line,
    borderTopLeftRadius: METRICS.fieldRadius - 1,
    borderBottomLeftRadius: METRICS.fieldRadius - 1,
  },
  chevron: { transform: [{ rotate: '90deg' }] },
  // 16 pt: the website's field size, and the size that stops iOS zooming into a focused field.
  input: { flex: 1, minWidth: 0, paddingVertical: 10, paddingHorizontal: 12, fontSize: 16, textAlignVertical: 'center' },
  layer: { flex: 1, backgroundColor: 'transparent' },
  menu: {
    position: 'absolute',
    width: MENU_WIDTH,
    padding: 5,
    backgroundColor: WEB.white,
    borderWidth: 1,
    borderColor: WEB.line,
    borderRadius: 14,
    shadowColor: WEB.shadow,
    shadowOpacity: 0.2,
    shadowRadius: 15,
    shadowOffset: { width: 0, height: 10 },
    elevation: 10,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: METRICS.hit,
    paddingHorizontal: 10,
    borderRadius: 9,
  },
  itemPressed: { backgroundColor: WEB.track },
  divider: { height: 1, marginVertical: 4, backgroundColor: WEB.line },
});
