/**
 * What a status and a priority look like: the words, the tone and the icon of the pill, the chip and the toast.
 *
 * The API spells the last status `Canceled` (and an old row may still say `Cancelled`); the screens say "Cancelled". A status or a
 * priority the app does not know (a newer server) is read as the plainest one, so a row never shows an empty pill.
 */
import type { IconName, PillTone } from '@/ui';

import { PRIORITIES, STATUSES, type Priority, type TaskStatus } from './types';

export interface StatusInfo {
  /** What the person reads. */
  label: string;
  tone: PillTone;
  icon: IconName;
  /** Completed and cancelled tasks are closed: they leave "To me" and "By me" and show in History. */
  closed: boolean;
}

export const STATUS_INFO: Record<TaskStatus, StatusInfo> = {
  Pending: { label: 'Pending', tone: 'sky', icon: 'clock', closed: false },
  'On-Going': { label: 'On-going', tone: 'lagoon', icon: 'refresh', closed: false },
  'On-Hold': { label: 'On hold', tone: 'coral', icon: 'slash', closed: false },
  Completed: { label: 'Completed', tone: 'teal', icon: 'check-circle', closed: true },
  Canceled: { label: 'Cancelled', tone: 'grey', icon: 'x-circle', closed: true },
};

/** A status from the server, or from a free-form word, as one of the five. Unknown and empty are `Pending`. */
export function normalizeStatus(value: unknown): TaskStatus {
  if (typeof value !== 'string') return 'Pending';
  const word = value.trim().toLowerCase();
  if (word === 'cancelled' || word === 'canceled') return 'Canceled';
  const found = STATUSES.find((status) => status.toLowerCase() === word);
  return found ?? 'Pending';
}

export function statusInfo(status: TaskStatus): StatusInfo {
  return STATUS_INFO[status];
}

export function statusLabel(status: TaskStatus): string {
  return STATUS_INFO[status].label;
}

export function isClosed(status: TaskStatus): boolean {
  return STATUS_INFO[status].closed;
}

/** The toast after a tap on a status chip: "Marked as completed". */
export function statusMessage(status: TaskStatus): string {
  return `Marked as ${STATUS_INFO[status].label.toLowerCase()}`;
}

export interface PriorityInfo {
  label: string;
  tone: PillTone;
  icon: IconName;
}

/** Every pill is an icon and a word: a priority is never colour alone. */
export const PRIORITY_INFO: Record<Priority, PriorityInfo> = {
  Low: { label: 'Low', tone: 'grey', icon: 'minus' },
  Normal: { label: 'Normal', tone: 'sky', icon: 'circle-dash' },
  High: { label: 'High', tone: 'coral', icon: 'alert' },
  Urgent: { label: 'Urgent', tone: 'danger', icon: 'alert' },
};

export function normalizePriority(value: unknown): Priority {
  if (typeof value !== 'string') return 'Normal';
  const word = value.trim().toLowerCase();
  return PRIORITIES.find((priority) => priority.toLowerCase() === word) ?? 'Normal';
}

export function priorityInfo(priority: Priority): PriorityInfo {
  return PRIORITY_INFO[priority];
}
