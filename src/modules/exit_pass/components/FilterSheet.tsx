import React, { useState } from 'react';
import { View } from 'react-native';

import { DateField } from '@/features/datetime';
import { Button, ChipGroup, LinkButton, Sheet, Text, useTheme } from '@/ui';

import { DEFAULT_LEAVE_TYPES } from '../choices';
import { STAGE_STATUS } from '../stage';
import { PASS_STAGES, type PassStage } from '../types';

/** What the "All passes" list is narrowed by besides the search text. An empty field is "any". */
export interface AllFilters {
  stage?: PassStage;
  leave_type?: string;
  from?: string;
  to?: string;
}

/** How many of the four filters are set. */
export function filterCount(filters: AllFilters): number {
  return [filters.stage, filters.leave_type, filters.from, filters.to].filter((value) => value !== undefined && value !== '').length;
}

const ANY = { value: '', label: 'Any' } as const;

/** The stages a person can pick: every stage the website's history page knows, with the words the pills use. */
const STAGE_OPTIONS = [ANY, ...PASS_STAGES.filter((stage) => stage !== 'unknown').map((stage) => ({ value: stage as string, label: STAGE_STATUS[stage].label }))];
const LEAVE_OPTIONS = [ANY, ...DEFAULT_LEAVE_TYPES.map((choice) => ({ value: choice.value, label: choice.label }))];

export interface FilterSheetProps {
  visible: boolean;
  value: AllFilters;
  onClose: () => void;
  onApply: (filters: AllFilters) => void;
}

function Body({ value, onApply, onClose }: Pick<FilterSheetProps, 'value' | 'onApply' | 'onClose'>) {
  const { space } = useTheme();
  const [draft, setDraft] = useState<AllFilters>(value);
  const set = (change: AllFilters) => setDraft((current) => ({ ...current, ...change }));

  return (
    <View style={{ gap: space.lg, paddingBottom: space.md }}>
      <View style={{ gap: space.sm }}>
        <Text role="subhead" tone="muted">
          Stage
        </Text>
        <ChipGroup
          testID="exit-pass-filter-stage"
          accessibilityLabel="Stage"
          options={STAGE_OPTIONS}
          value={draft.stage ?? ''}
          onChange={(next) => set({ stage: next === '' ? undefined : (next as PassStage) })}
        />
      </View>
      <View style={{ gap: space.sm }}>
        <Text role="subhead" tone="muted">
          Type of leave
        </Text>
        <ChipGroup
          testID="exit-pass-filter-leave"
          accessibilityLabel="Type of leave"
          options={LEAVE_OPTIONS}
          value={draft.leave_type ?? ''}
          onChange={(next) => set({ leave_type: next === '' ? undefined : next })}
        />
      </View>
      <View style={{ gap: space.xs }}>
        <Text role="subhead" tone="muted">
          Leaving between
        </Text>
        <DateField
          testID="exit-pass-filter-from"
          label="From"
          placeholder="Any day"
          clearable
          value={draft.from ?? ''}
          onChange={(next) =>
            // The server wants To on or after From (a 422 otherwise), so a To that From has passed moves with it, as the return
            // day of the pass form follows its departure day.
            setDraft((current) => {
              const from = next === '' ? undefined : next;
              const to = from !== undefined && current.to !== undefined && current.to < from ? from : current.to;
              return { ...current, from, to };
            })
          }
        />
        <DateField
          testID="exit-pass-filter-to"
          label="To"
          placeholder="Any day"
          clearable
          minDate={draft.from || undefined}
          value={draft.to ?? ''}
          onChange={(next) => set({ to: next === '' ? undefined : next })}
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
          onApply({});
          onClose();
        }}
      />
    </View>
  );
}

/** The filter sheet of the "All passes" list: stage, leave type and the two days. It applies only when "Show passes" is pressed. */
export function FilterSheet({ visible, value, onClose, onApply }: FilterSheetProps) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Filter passes" detents={['large']}>
      <Body value={value} onApply={onApply} onClose={onClose} />
    </Sheet>
  );
}
