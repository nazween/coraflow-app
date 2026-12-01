import React from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';

import { Avatar, GlassButton, Icon, Stepper, Text, useTheme } from '@/ui';

import { COUNT_MAX, COUNT_MIN, type MentionRowValues } from '../schemas';

export interface MentionRowProps {
  row: MentionRowValues;
  /** The start of this screen's test ids, for example `ta-log`. */
  prefix: string;
  /** What is wrong with the person of this row, in a sentence. */
  error?: string | null;
  /** What is wrong with the count of this row, in a sentence. */
  countError?: string | null;
  /** Both controls grey out and ignore taps. */
  disabled?: boolean;
  onCountChange: (count: number) => void;
  onRemove: () => void;
  /**
   * Where the line above this row starts when it sits in a Card, after the 44 pt avatar. The Card reads it from the row
   * (as it does from a `Row`); the parent passes `MENTION_ROW_INSET`.
   */
  separatorInset?: number;
}

/** The separator of a row with a 44 pt avatar: the card's 16 pt padding, the avatar, and the 12 pt gap after it. */
export const MENTION_ROW_INSET = 72;

/**
 * The parts of a one-line row that do not hold text: the 16 pt screen gutters, the row's 16 pt paddings, the 44 pt
 * avatar, the stepper (44 + 4 + 22 + 4 + 44), the 44 pt remove button and three 12 pt gaps.
 */
const FIXED_WIDTH = 32 + 32 + 44 + 118 + 44 + 3 * 12;
/** The narrowest the name may be on one line with the stepper; below it, or at larger text, the stepper gets its own line. */
const MIN_NAME_WIDTH = 120;
const MAX_INLINE_FONT_SCALE = 1.2;

/** True when the stepper should sit on a second line under the name, so the name keeps the width of the row. */
export function stepperOnOwnLine(windowWidth: number, fontScale: number): boolean {
  return fontScale > MAX_INLINE_FONT_SCALE || windowWidth - FIXED_WIDTH < MIN_NAME_WIDTH;
}

/** The test ids of one row and of its controls: `ta-log-row-7`, `ta-log-count-7`, `ta-log-remove-7`, `ta-log-row-error-7`. */
export function mentionRowIds(prefix: string, id: number) {
  const at = `${prefix}`;
  return { row: `${at}-row-${id}`, count: `${at}-count-${id}`, remove: `${at}-remove-${id}`, error: `${at}-row-error-${id}` };
}

/**
 * One person on the list: their picture, name and department, a stepper for how often guests named them, and a button to
 * take them off the list. The row grows with the text size; the stepper and the button keep their 44 pt. On a phone too
 * narrow to give the name about 120 pt next to the stepper, or at a text size above 1.2x, the stepper moves to a second
 * line under the name, so names do not break mid-word.
 *
 * A screen reader gets the stepper's buttons as "One less Test Person" and "One more Test Person", the remove button as
 * "Remove Test Person", and an error as its own line under the row. The whole row is one child of its Card, so the line
 * above the next row starts after the avatar.
 */
export function MentionRow({ row, prefix, error, countError, disabled = false, onCountChange, onRemove }: MentionRowProps) {
  const { color, space } = useTheme();
  const ids = mentionRowIds(prefix, row.id);
  const said = [row.name, row.department].filter((part): part is string => typeof part === 'string' && part.trim() !== '').join(', ');
  const wrong = error ?? countError ?? null;
  const { width, fontScale } = useWindowDimensions();
  const stacked = stepperOnOwnLine(width, fontScale);

  const stepper = (
    <Stepper
      testID={ids.count}
      value={row.count}
      min={COUNT_MIN}
      max={COUNT_MAX}
      label={row.name}
      disabled={disabled}
      onChange={onCountChange}
      style={stacked ? { marginLeft: MENTION_ROW_INSET - space.lg, marginTop: space.xs } : styles.centred}
    />
  );

  return (
    <View testID={ids.row} style={{ paddingVertical: space.sm }}>
      <View style={[styles.row, { columnGap: space.md, paddingHorizontal: space.lg }]}>
        <Avatar name={row.name} />
        <View accessible accessibilityLabel={said} style={styles.who}>
          <Text role="body" tone="text">
            {row.name}
          </Text>
          {row.department ? (
            <Text role="caption" tone="muted">
              {row.department}
            </Text>
          ) : null}
        </View>
        {stacked ? null : stepper}
        <GlassButton testID={ids.remove} icon="x" accessibilityLabel={`Remove ${row.name}`} disabled={disabled} onPress={onRemove} style={styles.centred} />
      </View>
      {stacked ? <View style={{ paddingHorizontal: space.lg }}>{stepper}</View> : null}
      {wrong ? (
        <View
          testID={ids.error}
          accessible
          accessibilityLiveRegion="polite"
          style={[styles.error, { columnGap: space.xs, paddingHorizontal: space.lg, marginTop: space.xs }]}
        >
          <Icon name="alert" size={16} color={color.danger} />
          <Text role="caption" tone="danger" style={styles.errorText}>
            {wrong}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 56 },
  who: { flex: 1, alignSelf: 'stretch', justifyContent: 'center', minWidth: 0 },
  centred: { alignSelf: 'center' },
  error: { flexDirection: 'row', alignItems: 'flex-start' },
  errorText: { flex: 1, minWidth: 0 },
});
