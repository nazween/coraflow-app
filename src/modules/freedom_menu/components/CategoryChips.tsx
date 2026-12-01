import React, { useMemo } from 'react';

import { ChipGroup, useTheme } from '@/ui';

import { ALL_CATEGORIES } from '../filter';
import type { MenuCategory } from '../types';

export interface CategoryChipsProps {
  categories: readonly MenuCategory[];
  /** How many articles there are in all: the count of the "All" chip. */
  total: number;
  /** The chosen category's name, or `ALL_CATEGORIES`. */
  selected: string;
  onSelect: (category: string) => void;
}

/**
 * The category chips, "All" first, each with its count. One is picked at a time (a radio group for a screen reader). With one
 * category or none there is nothing to choose between, so no chips are drawn. The row leaves 12 pt under it.
 */
export function CategoryChips({ categories, total, selected, onSelect }: CategoryChipsProps) {
  const { space } = useTheme();
  const options = useMemo(
    () => [
      { value: ALL_CATEGORIES, label: 'All', count: total },
      ...categories.map((category) => ({ value: category.name, label: category.name, count: category.count })),
    ],
    [categories, total],
  );
  if (categories.length < 2) return null;
  return (
    <ChipGroup
      testID="freedom-menu-categories"
      accessibilityLabel="Category"
      options={options}
      value={selected}
      onChange={onSelect}
      style={{ marginBottom: space.md }}
    />
  );
}
