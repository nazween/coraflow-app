import React, { useState } from 'react';
import { View } from 'react-native';

import { Card, Icon, PressableScale, SearchField, Text, useTheme } from '@/ui';

import { useDebouncedValue, useUnitSuggestions } from '../hooks';

/** How long the search waits after the last key before it asks the server. */
export const UNIT_SEARCH_DEBOUNCE_MS = 300;
/** How many suggestions show at once. */
export const UNIT_LIMIT = 8;
export const MAX_UNIT_LENGTH = 255;

/**
 * The units the server offers when nothing was typed. They are kept here as well, so that a phone with no connection can still
 * pick a unit: the list shows these (narrowed by what was typed) whenever the server's answer is not there.
 */
export const DEFAULT_UNITS: readonly string[] = [
  'Each', 'Pcs', 'Box', 'Carton', 'Kg', 'Gram', 'Ltr', 'Ml', 'Meter', 'Roll',
  'Pack', 'Set', 'Pair', 'Dozen', 'Bottle', 'Can', 'Bag', 'Bundle', 'Keg', 'Drum',
];

/** The default units that contain the text, in any letter case. */
export function filterUnits(units: readonly string[], q: string): string[] {
  const needle = q.trim().toLowerCase();
  return needle === '' ? [...units] : units.filter((unit) => unit.toLowerCase().includes(needle));
}

export interface UnitPickerProps {
  value: string;
  onChange: (unit: string) => void;
  /** What is wrong, in a sentence, shown under the box. */
  error?: string;
  testID?: string;
}

/**
 * The unit of an item: a box that shows the chosen unit and, when pressed, opens a list under it with a search field. The
 * search asks `GET /gate-passes/units?q=` (300 ms after the last key) and shows the server's answer; with no answer (offline, a
 * failure) it filters the default units on the phone. A unit the list does not hold can be used as typed ("Use ..."), because the
 * server takes any text. It opens in place, not in a second sheet: the item sheet it sits in must stay open.
 */
export function UnitPicker({ value, onChange, error, testID = 'gate-pass-unit' }: UnitPickerProps) {
  const { color, space, radius } = useTheme();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const q = useDebouncedValue(text, UNIT_SEARCH_DEBOUNCE_MS).trim();
  const suggestions = useUnitSuggestions(q, open);

  const fetched = suggestions.data;
  // The server's answer when there is one; otherwise the units the phone knows. A fetched list that is for an older text is
  // narrowed again by what is typed now, so the list never lags behind the keys.
  const base = fetched && fetched.length > 0 ? fetched : filterUnits(DEFAULT_UNITS, q);
  const shown = filterUnits(base, text).slice(0, UNIT_LIMIT);
  const typed = text.trim();
  const exact = shown.some((unit) => unit.toLowerCase() === typed.toLowerCase());
  const offerTyped = typed !== '' && !exact && typed.length <= MAX_UNIT_LENGTH;

  const pick = (unit: string) => {
    onChange(unit);
    setOpen(false);
    setText('');
  };

  return (
    <View testID={testID} style={{ gap: space.xs }}>
      <Text role="caption" tone="muted" style={{ textTransform: 'uppercase', letterSpacing: 0.65, marginStart: space.xs }}>
        Unit
      </Text>
      <PressableScale
        testID={`${testID}-box`}
        scaleTo={1}
        accessibilityRole="button"
        accessibilityLabel={`Unit, ${value}`}
        accessibilityHint={open ? 'Closes the list of units' : 'Opens the list of units'}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((current) => !current)}
        style={{
          minHeight: 54,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: space.sm,
          paddingHorizontal: space.lg,
          borderRadius: radius.field,
          backgroundColor: color.card,
          borderWidth: 1.5,
          borderColor: error ? color.danger : color.sep,
        }}
      >
        <Text role="body" style={{ flexShrink: 1 }}>
          {value}
        </Text>
        <View style={{ transform: [{ rotate: open ? '-90deg' : '90deg' }] }}>
          <Icon name="chev-r" size={18} color={color.chevron} strokeWidth="strong" />
        </View>
      </PressableScale>
      {error ? (
        <Text role="caption" tone="danger" accessibilityLiveRegion="polite" style={{ marginStart: space.xs }}>
          {error}
        </Text>
      ) : null}

      {open ? (
        <Card testID={`${testID}-list`} padded style={{ gap: space.sm }}>
          <SearchField
            testID={`${testID}-search`}
            value={text}
            onChange={setText}
            placeholder="Search units"
            accessibilityLabel="Search units"
            maxLength={MAX_UNIT_LENGTH}
            autoCapitalize="none"
            autoCorrect={false}
            style={{ paddingHorizontal: 0 }}
          />
          <View>
            {offerTyped ? (
              <UnitOption testID={`${testID}-use`} label={`Use "${typed}"`} accessibilityLabel={`Use ${typed} as the unit`} onPress={() => pick(typed)} />
            ) : null}
            {shown.map((unit) => (
              <UnitOption key={unit} testID={`${testID}-option-${unit}`} label={unit} selected={unit === value} onPress={() => pick(unit)} />
            ))}
            {shown.length === 0 && !offerTyped ? (
              <Text role="caption" tone="muted" style={{ paddingVertical: space.md }}>
                No unit matches.
              </Text>
            ) : null}
          </View>
        </Card>
      ) : null}
    </View>
  );
}

interface UnitOptionProps {
  label: string;
  accessibilityLabel?: string;
  selected?: boolean;
  onPress: () => void;
  testID?: string;
}

function UnitOption({ label, accessibilityLabel, selected = false, onPress, testID }: UnitOptionProps) {
  const { color, space } = useTheme();
  return (
    <PressableScale
      testID={testID}
      scaleTo={1}
      accessibilityRole="radio"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected, checked: selected }}
      onPress={onPress}
      style={({ pressed }) => [
        {
          minHeight: space.hit,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: space.xs,
          borderRadius: 10,
        },
        pressed ? { backgroundColor: color.pressed } : null,
      ]}
    >
      <Text role="body">{label}</Text>
      {selected ? <Icon name="check" size={20} color={color.tealInk} strokeWidth="strong" /> : null}
    </PressableScale>
  );
}
