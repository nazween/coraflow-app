/**
 * The choices of the form. The server sends them in `GET /exit-passes/form`; these are the same six leave types and two transfer
 * modes, kept here so that a person who opens the form with no connection (and nothing cached) can still fill it in and queue the
 * request. A server that sends its own lists wins.
 */
import type { Choice } from './types';

export const DEFAULT_LEAVE_TYPES: readonly Choice[] = [
  { value: 'Annual Leave', label: 'Annual Leave' },
  { value: 'Off Day', label: 'Off Day' },
  { value: 'R&R', label: 'R&R' },
  { value: 'Emergency', label: 'Emergency Leave' },
  { value: 'Business Leave', label: 'Business Trip' },
  { value: 'Other Leave', label: 'Other' },
];

export const DEFAULT_TRANSFER_MODES: readonly Choice[] = [
  { value: 'Boat', label: 'Boat' },
  { value: 'Seaplane/Domestic', label: 'Seaplane / Domestic' },
];

/** The word a person reads for a stored value: the label of the matching choice, or the value itself for one the app does not know. */
export function labelOf(choices: readonly Choice[], value: string): string {
  return choices.find((choice) => choice.value === value)?.label ?? value;
}

export const leaveLabel = (value: string, choices: readonly Choice[] = DEFAULT_LEAVE_TYPES) => labelOf(choices, value);
export const transferLabel = (value: string, choices: readonly Choice[] = DEFAULT_TRANSFER_MODES) => labelOf(choices, value);
