/**
 * The capsule on the Notifications row: the WhatsApp state in an icon and a word (a status is never colour alone). The
 * words follow the mockup's table (ADDITIONS.md 4.3) and the server's `state` values (D-BE-10): `open`, `connecting`,
 * `close`, `offline`, `disabled`, `unknown`.
 *
 * What the capsule says while the answer is not there: "Not checked" before the first answer, and "Gateway offline" when the
 * request failed (a failed request never blocks the list).
 */
import type { IconName, PillTone } from '@/ui';

import type { WhatsAppStatus } from './schemas';

export interface WhatsAppPill {
  label: string;
  icon: IconName;
  tone: PillTone;
}

export const NOT_CHECKED: WhatsAppPill = { label: 'Not checked', icon: 'circle-dash', tone: 'grey' };
export const GATEWAY_OFFLINE: WhatsAppPill = { label: 'Gateway offline', icon: 'cloud-off', tone: 'danger' };

/** @param status the answer, or undefined while there is none. @param failed the request failed and nothing is cached. */
export function whatsappPill(status: Pick<WhatsAppStatus, 'state' | 'connected'> | undefined, failed = false): WhatsAppPill {
  if (!status) return failed ? GATEWAY_OFFLINE : NOT_CHECKED;
  if (status.connected || status.state === 'open') return { label: 'Connected', icon: 'check-circle', tone: 'teal' };
  switch (status.state) {
    case 'connecting':
      return { label: 'Connecting', icon: 'clock', tone: 'sky' };
    case 'close':
      return { label: 'Disconnected', icon: 'slash', tone: 'coral' };
    case 'offline':
      return GATEWAY_OFFLINE;
    case 'disabled':
      return { label: 'Turned off', icon: 'slash', tone: 'grey' };
    default:
      return NOT_CHECKED;
  }
}
