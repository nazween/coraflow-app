import React, { useRef } from 'react';
import type { View } from 'react-native';

import { Row } from '@/ui';

import type { Department } from '../schemas';

/** "1 person", "12 people": the value at the right of a row. */
export function peopleLabel(count: number): string {
  return count === 1 ? '1 person' : `${count} people`;
}

export interface DepartmentRowProps {
  department: Department;
  /** The row was pressed. `opener` is the row itself, so a sheet that opens from it can return screen reader focus to it. */
  onPress: (department: Department, opener: React.RefObject<View | null>) => void;
  /** A change to this department is being sent: the row is dimmed and ignores presses. */
  busy?: boolean;
}

/** One department: its name, and how many Active people carry it as "12 people". Tapping it opens Rename and Delete. */
export function DepartmentRow({ department, onPress, busy = false }: DepartmentRowProps) {
  const ref = useRef<View>(null);
  return (
    <Row
      ref={ref}
      testID={`department-row-${department.id}`}
      icon="building"
      title={department.name}
      value={peopleLabel(department.staff_count)}
      chevron
      disabled={busy}
      onPress={() => onPress(department, ref)}
      accessibilityHint="Opens rename and delete"
    />
  );
}
