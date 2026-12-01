import React, { useRef, useState } from 'react';
import { View, type View as ViewType } from 'react-native';

import { Chip, ChipGroup, LinkButton, Sheet, useTheme, type ChipOption } from '@/ui';

import { languageLabel } from '../format';
import { FILTER_KEYS, cleanFilters, type FilterKey, type ResultFilters, type RoundDetail } from '../schemas';

/** One filter: its name, and the choices behind it. */
export interface FilterDimension {
  key: FilterKey;
  /** "Department", "Gender": the chip's words. */
  label: string;
  options: { value: string; label: string }[];
}

/** The three profile filters the portal takes besides the department link and the language. */
const PROFILE_KEYS: readonly FilterKey[] = ['gender', 'level', 'tenure'];

/**
 * The five filters of a round, in the order the screens show them: the department link, then the profile choices the
 * server lists for this round (gender, level, tenure), then the language. A filter with no choices is left out.
 */
export function buildDimensions(detail: RoundDetail | undefined): FilterDimension[] {
  if (!detail) return [];
  const dimensions: FilterDimension[] = [];

  if (detail.links.length > 0) {
    dimensions.push({
      key: 'link',
      label: 'Department',
      options: detail.links.map((link) => ({ value: String(link.id), label: link.name })),
    });
  }
  for (const profile of detail.profile) {
    const key = profile.key as FilterKey;
    if (!PROFILE_KEYS.includes(key) || profile.options.length === 0) continue;
    dimensions.push({
      key,
      label: profile.label || profile.key,
      options: profile.options.map((option) => ({ value: option.key, label: option.label || option.key })),
    });
  }
  const languages = Object.keys(detail.languages);
  if (languages.length > 0) {
    dimensions.push({
      key: 'language',
      label: 'Language',
      options: languages.map((code) => ({ value: code, label: languageLabel(code, detail.languages) })),
    });
  }
  // Keep the order of the filters the server documents, whatever order the profile came in.
  return dimensions.sort((a, b) => FILTER_KEYS.indexOf(a.key) - FILTER_KEYS.indexOf(b.key));
}

/** The value of the "All" choice of a filter's sheet. It is never sent to the server. */
const ALL = '__all__';

type Opener = React.RefObject<ViewType | null>;

/** One chip. It owns the ref that the sheet returns screen reader focus to. */
function DimensionChip({
  dimension,
  chosen,
  onOpen,
}: {
  dimension: FilterDimension;
  /** The label of the choice that is on, or null for "All". */
  chosen: string | null;
  onOpen: (dimension: FilterDimension, opener: Opener) => void;
}) {
  const ref = useRef<ViewType>(null);
  return (
    <Chip
      ref={ref}
      testID={`filter-chip-${dimension.key}`}
      label={chosen ? `${dimension.label}: ${chosen}` : dimension.label}
      selected={chosen !== null}
      accessibilityHint={`Choose ${dimension.label.toLowerCase()}`}
      onPress={() => onOpen(dimension, ref)}
    />
  );
}

export interface FilterChipsProps {
  dimensions: readonly FilterDimension[];
  /** The filters that are on right now. */
  value: ResultFilters;
  /** Gets the new set of filters (only the ones that hold a value). */
  onChange: (next: ResultFilters) => void;
  testID?: string;
}

/**
 * One chip per filter (department link, gender, level, tenure, language). A chip shows its choice once one is picked
 * ("Gender: Female", filled with a check mark, so the state is never colour alone); pressing it opens a sheet with the
 * choices and "All". "Clear filters" appears while any filter is on. The filters become query parameters of the results and
 * the suggestions.
 */
export function FilterChips({ dimensions, value, onChange, testID = 'filter-chips' }: FilterChipsProps) {
  const { space } = useTheme();
  const [open, setOpen] = useState(false);
  // The dimension of the sheet is kept while the sheet closes, so its content does not vanish during the exit.
  const [shownKey, setShownKey] = useState<FilterKey | null>(null);
  const [opener, setOpener] = useState<Opener | undefined>(undefined);

  if (dimensions.length === 0) return null;

  const active = cleanFilters(value);
  const shown = dimensions.find((item) => item.key === shownKey) ?? null;

  const choose = (key: FilterKey, option: string) => {
    onChange(cleanFilters({ ...active, [key]: option === ALL ? undefined : option }));
    setOpen(false);
  };

  const chosenLabel = (item: FilterDimension): string | null => {
    const picked = active[item.key];
    if (picked === undefined) return null;
    return item.options.find((option) => option.value === picked)?.label ?? picked;
  };

  const options: ChipOption[] = shown ? [{ value: ALL, label: 'All' }, ...shown.options] : [];

  return (
    <View testID={testID} style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center' }}>
        {dimensions.map((item) => (
          <DimensionChip
            key={item.key}
            dimension={item}
            chosen={chosenLabel(item)}
            onOpen={(picked, from) => {
              setShownKey(picked.key);
              setOpener(from);
              setOpen(true);
            }}
          />
        ))}
        {Object.keys(active).length > 0 ? (
          <LinkButton testID="filter-clear" label="Clear filters" size="sm" onPress={() => onChange({})} />
        ) : null}
      </View>

      <Sheet
        visible={open && shown !== null}
        onClose={() => setOpen(false)}
        title={shown?.label ?? 'Filter'}
        subtitle="Show the results for one choice, or for everyone."
        detents={['fit', 'large']}
        opener={opener}
      >
        {shown ? (
          <ChipGroup
            testID="filter-options"
            accessibilityLabel={shown.label}
            options={options}
            value={active[shown.key] ?? ALL}
            onChange={(option) => choose(shown.key, option)}
          />
        ) : null}
      </Sheet>
    </View>
  );
}
