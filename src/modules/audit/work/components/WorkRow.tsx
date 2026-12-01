/**
 * The row of the three lists of this task (actions, issues, investigations) and the chip rows that filter them. A list follows the
 * Approvals phone of the mockup (phone 5): a leading IconCircle, a title, a subtitle, and a status pill (an icon and a word) at the end.
 */
import React from 'react';
import { View } from 'react-native';

import { Card, Chip, Icon, IconCircle, Pill, PressableScale, Text, useTheme, type IconCircleTone, type IconName } from '@/ui';

import type { FilterOption, PillSpec } from '../format';

/** The tones of the kit's IconCircle for the tones a status pill can have: done is teal, running is sky, the rest is sand. */
export function circleTone(pill: PillSpec): IconCircleTone {
  if (pill.tone === 'teal') return 'teal';
  if (pill.tone === 'sky') return 'sky';
  return 'sand';
}

export interface WorkRowProps {
  testID: string;
  icon: IconName;
  /** The tone of the leading circle. Default from the status pill. */
  tone?: IconCircleTone;
  title: string;
  /** One line: who, where, when. It wraps. */
  subtitle?: string;
  /** The status: always an icon and a word, at the end of the subtitle line. */
  status: PillSpec;
  /** More facts under the text, each an icon and a word: the priority, the category, Overdue. */
  badges?: readonly PillSpec[];
  onOpen: () => void;
  /** The hint a screen reader says after the label. */
  hint?: string;
}

/** "Title, Status, subtitle, badge words": what a screen reader says for a row. */
export function workRowSpoken(row: Pick<WorkRowProps, 'title' | 'subtitle' | 'status' | 'badges'>): string {
  return [row.title, row.status.label, row.subtitle, ...(row.badges ?? []).map((pill) => pill.label)].filter((part) => typeof part === 'string' && part !== '').join(', ');
}

/**
 * One record of a list. The whole card opens it. The status pill sits at the end of the second line so the title keeps the width of
 * the row; the other pills wrap under it. Nothing has a fixed height, so the row grows with the text size.
 */
export const WorkRow = React.memo(function WorkRow({ testID, icon, tone, title, subtitle, status, badges, onOpen, hint }: WorkRowProps) {
  const { color, space } = useTheme();
  const label = workRowSpoken({ title, subtitle, status, badges });
  return (
    <Card style={{ marginBottom: space.md }}>
      <PressableScale
        testID={testID}
        scaleTo={1}
        pressedOpacity={1}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={hint}
        onPress={onOpen}
        style={({ pressed }) => [
          { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 84, paddingVertical: 13, paddingStart: space.lg, paddingEnd: 14 },
          pressed ? { backgroundColor: color.pressed } : null,
        ]}
      >
        <IconCircle icon={icon} tone={tone ?? circleTone(status)} />
        <View testID={`${testID}-text`} style={{ flex: 1, minWidth: 0, gap: space.xs }}>
          <Text role="callout">{title}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
            {subtitle ? (
              <Text role="caption" tone="muted" style={{ flex: 1 }}>
                {subtitle}
              </Text>
            ) : (
              <View style={{ flex: 1 }} />
            )}
            <Pill testID={`${testID}-status`} tone={status.tone} icon={status.icon} label={status.label} />
          </View>
          {badges && badges.length > 0 ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
              {badges.map((pill) => (
                <Pill key={pill.label} tone={pill.tone} icon={pill.icon} label={pill.label} />
              ))}
            </View>
          ) : null}
        </View>
        <Icon name="chev-r" size={18} color={color.chevron} strokeWidth="strong" />
      </PressableScale>
    </Card>
  );
});

export interface FilterChipsProps<V extends string> {
  options: readonly FilterOption<V>[];
  value: V;
  onChange: (value: V) => void;
  /** Names the group for a screen reader ("Status", "Priority"). */
  accessibilityLabel: string;
  /** A count after the words of a chip ("Open 3"), for a list the phone holds whole. Left out for a chip with no count ("All"). */
  counts?: Partial<Record<V, number>>;
  testID?: string;
}

/**
 * One filter as a wrapping row of chips: one of them is picked at a time (a radio group). The words are the website's, whole, so a
 * status is named the same everywhere in the app.
 */
export function FilterChips<V extends string>({ options, value, onChange, accessibilityLabel, counts, testID = 'audit-filter' }: FilterChipsProps<V>) {
  const { space } = useTheme();
  return (
    <View testID={testID} accessibilityRole="radiogroup" accessibilityLabel={accessibilityLabel} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
      {options.map((option) => {
        const count = counts?.[option.value];
        return (
          <Chip
            key={option.value}
            testID={`${testID}-${option.value}`}
            label={option.label}
            icon={option.icon}
            count={typeof count === 'number' ? count : undefined}
            selected={value === option.value}
            selectionRole="radio"
            onPress={() => onChange(option.value)}
          />
        );
      })}
    </View>
  );
}
