import React from 'react';

import { Card, Icon, Row, Sheet, SkeletonRow, useTheme } from '@/ui';

/** A ref to the control that opened a sheet (the kit's own type is not in the barrel). */
export type OpenerRef = React.RefObject<unknown> | null | undefined;

export interface Choice {
  /** What `onPick` receives. */
  value: string;
  label: string;
}

export interface ChoiceSheetProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  /** The first row, whose value is the empty string: "All departments", "None". */
  noneLabel: string;
  options: readonly Choice[];
  /** The value that is chosen now; the empty string is the first row. */
  selected: string;
  /** The person picked a row. The sheet does not close itself: the caller decides (it usually closes it). */
  onPick: (value: string) => void;
  /** The options are still on their way: rows are drawn as a skeleton. */
  loading?: boolean;
  /** The control that opened the sheet; screen reader focus returns to it. */
  opener?: OpenerRef;
  testID?: string;
}

/**
 * A sheet that picks one of a short list (one radio row each, with a tick on the chosen one). It is the department, role and
 * flag chooser of the list's chips, the value of a by-filter change, and the two role pickers of a person.
 */
export function ChoiceSheet({
  visible,
  onClose,
  title,
  subtitle,
  noneLabel,
  options,
  selected,
  onPick,
  loading = false,
  opener,
  testID = 'choice-sheet',
}: ChoiceSheetProps) {
  const { color } = useTheme();
  const tick = (value: string) => (selected === value ? <Icon name="check" size={22} color={color.skyInk} /> : undefined);
  const row = (value: string, label: string) => (
    <Row
      key={value === '' ? 'none' : value}
      testID={`${testID}-${value === '' ? 'none' : value}`}
      title={label}
      chevron={false}
      trailing={tick(value)}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected === value }}
      onPress={() => onPick(value)}
    />
  );

  return (
    <Sheet visible={visible} onClose={onClose} title={title} subtitle={subtitle} opener={opener} detents={['fit', 'large']}>
      {loading && options.length === 0 ? (
        <SkeletonRow count={4} leading="none" lines={1} card />
      ) : (
        <Card separatorInset={16} testID={testID}>
          {row('', noneLabel)}
          {options.map((option) => row(option.value, option.label))}
        </Card>
      )}
    </Sheet>
  );
}
