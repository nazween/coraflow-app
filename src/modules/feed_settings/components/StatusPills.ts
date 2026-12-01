import type { IconName, PillTone } from '@/ui';

/** One status capsule of a row: always an icon and a word, never colour alone. */
export interface StatusPill {
  label: string;
  icon: IconName;
  tone: PillTone;
}

/** "On" or "Off" for a switch. */
export function onOffPill(on: boolean): StatusPill {
  return on ? { label: 'On', icon: 'check-circle', tone: 'teal' } : { label: 'Off', icon: 'slash', tone: 'grey' };
}

/**
 * "Key saved" or "No key". A source that is on without a key needs a look, so its "No key" is coral; a source that is
 * off with no key is just grey. Only the fact is shown: a stored key is never displayed.
 */
export function keyPill(configured: boolean, needed = false, noun = 'Key'): StatusPill {
  if (configured) return { label: `${noun} saved`, icon: 'key', tone: 'teal' };
  return { label: `No ${noun.toLowerCase()}`, icon: needed ? 'alert' : 'key', tone: needed ? 'coral' : 'grey' };
}
