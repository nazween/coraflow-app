import React, { useState } from 'react';
import { View } from 'react-native';

import { DateField } from '@/features/datetime';
import { Button, CheckRow, ChipGroup, LinkButton, Sheet, Text, useTheme } from '@/ui';

import type { Choice } from '../../types';

/** What the approvals lists are narrowed by besides the status and the search. A missing or empty field is "any". */
export interface ApprovalFilterValues {
  department: string[];
  transfer_mode?: string;
  leave_type?: string;
  /** "YYYY-MM-DD". */
  departure_date?: string;
  return_date?: string;
}

export const NO_FILTERS: ApprovalFilterValues = { department: [] };

/** How many of the filters are set. The departments count as one, however many are chosen. */
export function filterCount(values: ApprovalFilterValues): number {
  return [values.department.length > 0, !!values.transfer_mode, !!values.leave_type, !!values.departure_date, !!values.return_date].filter(Boolean).length;
}

const ANY = { value: '', label: 'Any' } as const;

export interface ApprovalFilterSheetProps {
  visible: boolean;
  value: ApprovalFilterValues;
  /** The departments of the person's queue (`meta.filters.departments`). */
  departments: readonly string[];
  transferModes: readonly Choice[];
  leaveTypes: readonly Choice[];
  onClose: () => void;
  onApply: (values: ApprovalFilterValues) => void;
}

type BodyProps = Omit<ApprovalFilterSheetProps, 'visible'>;

function Body({ value, departments, transferModes, leaveTypes, onApply, onClose }: BodyProps) {
  const { space } = useTheme();
  // The choices are held here and only applied with "Show passes", so a half-made choice never changes the list under the sheet.
  const [draft, setDraft] = useState<ApprovalFilterValues>(value);
  const set = (change: Partial<ApprovalFilterValues>) => setDraft((current) => ({ ...current, ...change }));
  const toggle = (name: string, on: boolean) =>
    set({ department: on ? [...new Set([...draft.department, name])] : draft.department.filter((existing) => existing !== name) });

  return (
    <View style={{ gap: space.lg, paddingBottom: space.md }}>
      <View style={{ gap: space.xs }}>
        <Text role="subhead" tone="muted">
          Department
        </Text>
        <View testID="exit-pass-filter-departments">
          {departments.map((name) => (
            <CheckRow key={name} testID={`exit-pass-filter-department-${name}`} label={name} value={draft.department.includes(name)} onChange={(on) => toggle(name, on)} />
          ))}
        </View>
      </View>
      <View style={{ gap: space.sm }}>
        <Text role="subhead" tone="muted">
          Transport
        </Text>
        <ChipGroup
          testID="exit-pass-filter-transport"
          accessibilityLabel="Transport"
          options={[ANY, ...transferModes.map((choice) => ({ value: choice.value, label: choice.label }))]}
          value={draft.transfer_mode ?? ''}
          onChange={(next) => set({ transfer_mode: next === '' ? undefined : next })}
        />
      </View>
      <View style={{ gap: space.sm }}>
        <Text role="subhead" tone="muted">
          Type of leave
        </Text>
        <ChipGroup
          testID="exit-pass-filter-leave"
          accessibilityLabel="Type of leave"
          options={[ANY, ...leaveTypes.map((choice) => ({ value: choice.value, label: choice.label }))]}
          value={draft.leave_type ?? ''}
          onChange={(next) => set({ leave_type: next === '' ? undefined : next })}
        />
      </View>
      <View style={{ gap: space.xs }}>
        <DateField
          testID="exit-pass-filter-leaving"
          label="Leaving on"
          placeholder="Any day"
          clearable
          value={draft.departure_date ?? ''}
          onChange={(next) => set({ departure_date: next === '' ? undefined : next })}
        />
        <DateField
          testID="exit-pass-filter-back"
          label="Back on"
          placeholder="Any day"
          clearable
          value={draft.return_date ?? ''}
          onChange={(next) => set({ return_date: next === '' ? undefined : next })}
        />
      </View>
      <Button
        testID="exit-pass-filter-apply"
        label="Show passes"
        block
        onPress={() => {
          onApply(draft);
          onClose();
        }}
      />
      <LinkButton
        testID="exit-pass-filter-clear"
        label="Clear all"
        style={{ alignSelf: 'center' }}
        onPress={() => {
          onApply(NO_FILTERS);
          onClose();
        }}
      />
    </View>
  );
}

/**
 * The filter sheet of the approvals lists: the departments of the person's queue (several can be chosen), the transport, the type of
 * leave, and the day the traveller leaves and the day they come back. The website's pages filter by the same things. It applies only
 * when "Show passes" is pressed; "Clear all" applies at once.
 */
export function ApprovalFilterSheet({ visible, onClose, ...rest }: ApprovalFilterSheetProps) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Filter passes" detents={['large']}>
      <Body {...rest} onClose={onClose} />
    </Sheet>
  );
}
