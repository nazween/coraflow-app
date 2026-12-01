/**
 * The words, icons and colours of a room's status (mockup phone 6): every status is an icon AND a word, never colour alone.
 *
 *   To do             grey      circle-dash   no visit yet
 *   In progress       sky       clock         the attendant is in, or has been
 *   Done              teal      check         locked
 *   Do not disturb    coral     moon          outcome chip
 *   Double lock       coral     lock          outcome chip
 *   Service refused   coral     slash         outcome chip
 *   Refused           coral     hand          outcome chip (the counters stay open)
 *
 * The app writes its own words; the server's `label` ("DND", "Service Refused") is for the website.
 */
import type { IconName, PillTone } from '@/ui';

import type { FlagKey, Outcome, Visit } from '../schemas';

export interface StatusLook {
  label: string;
  icon: IconName;
  tone: PillTone;
}

export const TO_DO: StatusLook = { label: 'To do', icon: 'circle-dash', tone: 'grey' };

const LOOKS: Record<Outcome, StatusLook> = {
  in_progress: { label: 'In progress', icon: 'clock', tone: 'sky' },
  done: { label: 'Done', icon: 'check', tone: 'teal' },
  dnd: { label: 'Do not disturb', icon: 'moon', tone: 'coral' },
  double_lock: { label: 'Double lock', icon: 'lock', tone: 'coral' },
  refused: { label: 'Service refused', icon: 'slash', tone: 'coral' },
  refused_items: { label: 'Refused', icon: 'hand', tone: 'coral' },
};

/** The status of a service: "To do" when nobody has started it. */
export function statusOf(visit: Visit | null): StatusLook {
  return visit ? LOOKS[visit.outcome] : TO_DO;
}

export interface ChipLook {
  key: FlagKey;
  label: string;
  icon: IconName;
}

/** The outcome chips, in the order of the web page: Do not disturb, Double lock, Service refused, Refused. */
export const OUTCOME_CHIPS: readonly ChipLook[] = [
  { key: 'dnd', label: 'Do not disturb', icon: 'moon' },
  { key: 'double_lock', label: 'Double lock', icon: 'lock' },
  { key: 'refused', label: 'Service refused', icon: 'slash' },
  { key: 'refused_items', label: 'Refused', icon: 'hand' },
];

/** The chip a visit shows as picked: the first of its flags in the server's order (Service refused, Double lock, DND, Refused). */
export function pickedChip(flags: { dnd: boolean; refused: boolean; double_lock: boolean; refused_items: boolean }): FlagKey | null {
  if (flags.refused) return 'refused';
  if (flags.double_lock) return 'double_lock';
  if (flags.dnd) return 'dnd';
  if (flags.refused_items) return 'refused_items';
  return null;
}

/** The outcomes that finish the visit at once and hold no counters. */
export function isNoService(key: FlagKey | null): boolean {
  return key === 'dnd' || key === 'double_lock' || key === 'refused';
}
