/**
 * How each status the server sends looks on the board: an icon and a word (a status is never colour alone), and a tone.
 *
 * The statuses are the server's (`FsmsService::evaluateTile` and `openSlotStatus`), and every one has its own words:
 *
 *   a check or a tile   ok  warning  deviation  due  overdue  missed  upcoming  none
 *   a record            open  submitted  verified  rejected
 *   a history step      created  entry_added  entry_updated  entry_deleted  submitted  rejected  verified  reopened
 *
 * A status the app does not know is shown with its own word in sentence case, a neutral tone and a dashed circle, never hidden.
 */
import type { IconName, PillTone } from '@/ui';

import type { FsmsTile, RecordStatus } from '../schemas';

export interface StatusLook {
  label: string;
  icon: IconName;
  tone: PillTone;
}

/** A word from the server turned into a sentence-case label: `entry_added` becomes "Entry added". */
export function sentenceCase(word: string): string {
  const text = word.replace(/_/g, ' ').trim();
  return text === '' ? 'Unknown' : text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
}

const UNKNOWN_ICON: IconName = 'circle-dash';

/** The state of a tile and the status of one of its checks (the same words for the same names). */
const STATE_LOOKS: Record<string, StatusLook> = {
  ok: { label: 'Done', icon: 'check-circle', tone: 'teal' },
  warning: { label: 'Outside target', icon: 'info', tone: 'coral' },
  deviation: { label: 'Deviation', icon: 'alert', tone: 'danger' },
  due: { label: 'Due now', icon: 'clock', tone: 'sky' },
  overdue: { label: 'Overdue', icon: 'alert', tone: 'danger' },
  missed: { label: 'Missed', icon: 'x-circle', tone: 'grey' },
  upcoming: { label: 'Later', icon: 'circle-dash', tone: 'grey' },
  none: { label: 'Nothing yet', icon: 'circle-dash', tone: 'grey' },
};

export function stateLook(state: string): StatusLook {
  return STATE_LOOKS[state] ?? { label: sentenceCase(state), icon: UNKNOWN_ICON, tone: 'grey' };
}

/** The flag of a reading, as a line of a record shows it ("In limit", not "Done": a line is not a check). */
const FLAG_LOOKS: Record<string, StatusLook> = {
  ok: { label: 'In limit', icon: 'check-circle', tone: 'teal' },
  warning: STATE_LOOKS.warning,
  deviation: STATE_LOOKS.deviation,
};

export function flagLook(flag: string): StatusLook {
  return FLAG_LOOKS[flag] ?? { label: sentenceCase(flag), icon: UNKNOWN_ICON, tone: 'grey' };
}

const RECORD_LOOKS: Record<string, StatusLook> = {
  open: { label: 'Open', icon: 'pencil', tone: 'grey' },
  submitted: { label: 'Waiting for verification', icon: 'clock', tone: 'sky' },
  verified: { label: 'Verified', icon: 'shield', tone: 'teal' },
  rejected: { label: 'Sent back', icon: 'undo', tone: 'coral' },
};

export function recordLook(status: string): StatusLook {
  return RECORD_LOOKS[status] ?? { label: sentenceCase(status), icon: UNKNOWN_ICON, tone: 'grey' };
}

/** Whether a record is locked: a submitted or verified record takes no more lines until an FSMS admin reopens it. */
export function isLocked(status: string | null | undefined): boolean {
  return status === 'submitted' || status === 'verified';
}

/**
 * The one status a tile shows. A locked or sent-back record says so (that is what the person has to act on or can rely on);
 * otherwise it is the tile's own state: the worst of its checks and flags.
 */
export function tileLook(tile: Pick<FsmsTile, 'record' | 'state'>): StatusLook {
  const status: RecordStatus | string | undefined = tile.record?.status;
  if (status === 'submitted' || status === 'verified' || status === 'rejected') return recordLook(status);
  return stateLook(tile.state);
}

/** The words of a history step and the icon beside it. */
const HISTORY_LOOKS: Record<string, { label: string; icon: IconName }> = {
  created: { label: 'Record started', icon: 'plus' },
  entry_added: { label: 'Line added', icon: 'plus' },
  entry_updated: { label: 'Line changed', icon: 'pencil' },
  entry_deleted: { label: 'Line deleted', icon: 'x-circle' },
  submitted: { label: 'Submitted for verification', icon: 'arrow-r' },
  verified: { label: 'Verified', icon: 'shield' },
  rejected: { label: 'Sent back', icon: 'undo' },
  reopened: { label: 'Reopened', icon: 'undo' },
};

export function historyLook(action: string): { label: string; icon: IconName } {
  return HISTORY_LOOKS[action] ?? { label: sentenceCase(action), icon: 'circle-dash' };
}

/** The icon a form names (`thermo`, `drop`, `snow`, `sparkle`, `flame`, `user`), as the nearest icon of the design system. */
const FORM_ICONS: Record<string, IconName> = {
  thermo: 'shield',
  drop: 'bottle',
  snow: 'asterisk',
  sparkle: 'sparkle',
  flame: 'sun',
  user: 'me',
};

export function formIcon(icon: string): IconName {
  return FORM_ICONS[icon] ?? 'clip';
}
