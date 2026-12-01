/**
 * The words of the approver screens that are worked out from data, in plain English. Pure functions, so every sentence is
 * tested without a screen.
 */
import type { IconName, PillTone } from '@/ui';

import { plural } from '../format';
import type { WifiStatus } from '../types';
import type { AdminCodeRow, WifiPerson } from './types';

export interface StatusLook {
  label: string;
  icon: IconName;
  tone: PillTone;
}

/** The status of a code as a pill: an icon and a word, never colour alone. */
export function statusLook(status: WifiStatus): StatusLook {
  switch (status) {
    case 'active':
      return { label: 'Active', icon: 'check', tone: 'teal' };
    case 'pending_sync':
      return { label: 'Updating', icon: 'clock', tone: 'sky' };
    case 'failed':
      return { label: 'Failed', icon: 'alert', tone: 'danger' };
    case 'none':
      return { label: 'No code', icon: 'circle-dash', tone: 'grey' };
  }
}

/** "No devices online", "1 device online", "2 devices online". */
export function devicesOnlineText(count: number): string {
  return count <= 0 ? 'No devices online' : `${plural(count, 'device')} online`;
}

/** "TEST0001 · Housekeeping", or the staff ID alone. */
export function personMeta(person: Pick<WifiPerson, 'staffId' | 'department'>): string {
  return [person.staffId, person.department ?? ''].filter((part) => part !== '').join(' · ');
}

/** What a screen reader says for one row of the codes list. */
export function codeRowLabel(row: AdminCodeRow): string {
  return [
    row.person.name,
    personMeta(row.person),
    devicesOnlineText(row.devicesOnline),
    row.macLock ? 'MAC lock on' : 'MAC lock off',
  ]
    .filter((part) => part !== '')
    .join(', ');
}

/** What a screen reader says for a code that is shown: "WiFi code: coralmoon 4 7". Digits are read one by one. */
export function spokenAdminCode(code: string): string {
  const match = /^(.*?)(\d+)$/.exec(code);
  if (!match || match[1] === '') return `WiFi code: ${code}`;
  return `WiFi code: ${match[1]} ${match[2].split('').join(' ')}`;
}
