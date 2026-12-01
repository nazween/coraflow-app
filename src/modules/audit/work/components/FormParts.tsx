/**
 * Parts the three forms of this task share (task C-APP-AUD-03): the body that spaces the fields, the Save button with its offline line,
 * the Assign to rows, the chip sets and two small readers.
 */
import React, { type ReactNode } from 'react';
import { View } from 'react-native';

import { useIsOnline } from '@/lib/net';
import { Button, Row, Text, useTheme } from '@/ui';

import { toAuditDate } from '../../dates';
import type { Priority } from '../../schemas';

import { ISSUE_CATEGORIES, ROOT_CAUSE_CATEGORIES, type IssueCategory } from '../schemas';
import { issueCategoryPill, priorityPill, type FilterOption } from '../format';

/** The website fills the due date of a new action with a week from today. */
export const ACTION_DUE_IN_DAYS = 7;

export function defaultDueDate(now: number = Date.now()): string {
  return toAuditDate(now + ACTION_DUE_IN_DAYS * 86_400_000);
}

/** The four priorities as chips, in the website's order (Low, Medium, High, Critical), each with the icon of its pill. */
export const PRIORITY_CHIPS: readonly FilterOption<Priority>[] = (['low', 'medium', 'high', 'critical'] as const).map((value) => ({
  value,
  label: priorityPill(value).label,
  icon: priorityPill(value).icon,
}));

export const CATEGORY_CHIPS: readonly FilterOption<IssueCategory>[] = ISSUE_CATEGORIES.map((value) => ({
  value,
  label: issueCategoryPill(value).label,
  icon: issueCategoryPill(value).icon,
}));

/** The value of the "Not determined" chip: the form keeps no category as null. */
export const NO_CHOICE = 'none';

type RootCauseValue = (typeof ROOT_CAUSE_CATEGORIES)[number]['value'];

export const ROOT_CAUSE_CHIPS: readonly FilterOption<string>[] = [
  { value: NO_CHOICE, label: 'Not determined', icon: 'circle-dash' },
  ...ROOT_CAUSE_CATEGORIES.map((category) => ({ value: category.value as RootCauseValue, label: category.label, icon: 'search' as const })),
];

export function isCategory(value: string | null | undefined): value is IssueCategory {
  return typeof value === 'string' && (ISSUE_CATEGORIES as readonly string[]).includes(value);
}

export function isRootCause(value: string | null | undefined): value is RootCauseValue {
  return typeof value === 'string' && ROOT_CAUSE_CATEGORIES.some((category) => category.value === value);
}

/** The fields of a form, one under the other with the form's gaps. */
export function FormBody({ children, testID }: { children: ReactNode; testID: string }) {
  const { space } = useTheme();
  return (
    <View testID={testID} style={{ gap: space.md }}>
      {children}
    </View>
  );
}

export interface SaveButtonProps {
  label: string;
  loadingLabel: string;
  working: boolean;
  /** A reason of the form's (a photo is still being sent). */
  disabled?: boolean;
  onPress: () => void;
  testID: string;
}

/**
 * The Save button. Without a connection it is off and a line above says so: these forms only save online, and nothing they hold is
 * queued.
 */
export function SaveButton({ label, loadingLabel, working, disabled = false, onPress, testID }: SaveButtonProps) {
  const online = useIsOnline();
  return (
    <>
      {!online ? (
        <Text role="caption" tone="muted" testID={`${testID}-offline`}>
          Needs a connection. This can only be saved while you are online.
        </Text>
      ) : null}
      <Button testID={testID} label={label} block loading={working} loadingLabel={loadingLabel} disabled={!online || working || disabled} onPress={onPress} />
    </>
  );
}

export interface AssigneeRowsProps {
  /** Who is chosen, or null for nobody. */
  name: string | null;
  onPick: () => void;
  onClear: () => void;
  /** A line under the rows: what choosing someone does. */
  note?: string;
  testID: string;
}

/**
 * The Assign to row (it opens the people picker) and, when someone is chosen, the row that removes the choice. The website's list has
 * "Unassigned" at its top; the kit's picker has no such row, so this is a row of its own.
 */
export function AssigneeRows({ name, onPick, onClear, note, testID }: AssigneeRowsProps) {
  const { space } = useTheme();
  const shown = name ?? 'Unassigned';
  return (
    <View style={{ gap: space.sm }}>
      <Row testID={`${testID}-row`} icon="people" title="Assign to" value={shown} accessibilityLabel={`Assign to, ${shown}`} accessibilityHint="Opens the list of people" onPress={onPick} />
      {name !== null ? <Row testID={`${testID}-clear`} icon="x" title="Remove assignee" onPress={onClear} /> : null}
      {note ? (
        <Text role="caption" tone="muted" testID={`${testID}-note`}>
          {note}
        </Text>
      ) : null}
    </View>
  );
}
