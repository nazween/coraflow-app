import React from 'react';

import { ChipGroup } from '@/ui';

import { STATUS_INFO } from '../status';
import { STATUSES, type TaskStatus } from '../types';

export interface StatusChipsProps {
  status: TaskStatus;
  /** A chip was tapped: the new status. Not called for the status the task already has. */
  onChange: (status: TaskStatus) => void;
  disabled?: boolean;
  testID?: string;
}

const OPTIONS = STATUSES.map((status) => ({ value: status as string, label: STATUS_INFO[status].label, icon: STATUS_INFO[status].icon }));

/**
 * The five statuses as one row of chips (Pending, On-going, On hold, Completed, Cancelled), the task's own chosen. A tap changes the
 * status at once with a selection haptic (the chip plays it), and the screen offers Undo from a toast. The caller shows it only when
 * the server says the person may change the status (`can.status`).
 */
export function StatusChips({ status, onChange, disabled = false, testID = 'task-status-chips' }: StatusChipsProps) {
  return (
    <ChipGroup
      testID={testID}
      accessibilityLabel="Status"
      options={OPTIONS}
      value={status}
      disabled={disabled}
      onChange={(next) => onChange(next as TaskStatus)}
    />
  );
}
