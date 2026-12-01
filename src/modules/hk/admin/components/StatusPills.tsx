import React from 'react';

import { Pill, type IconName, type PillTone } from '@/ui';

import { statusOf } from '../../rooms/status';
import { OUTCOMES, type Visit } from '../../schemas';
import type { GatewayStateName, LogRoomState } from '../schemas';

/** The look of one status: a word, an icon and a tone. A status is never colour alone. */
export interface StatusLook {
  label: string;
  icon: IconName;
  tone: PillTone;
}

/** The status of a service as a pill (To do, In progress, Done, Do not disturb, Double lock, Service refused, Refused). */
export function VisitPill({ visit, testID }: { visit: Visit | null; testID?: string }) {
  const look = statusOf(visit);
  return <Pill testID={testID} label={look.label} icon={look.icon} tone={look.tone} />;
}

/** The pill for an outcome the server names ("done", "in_progress" ...); one the app does not know is shown in its own word, in grey. */
export function outcomePill(outcome: string, fallback: string): React.ReactElement {
  const known = (OUTCOMES as readonly string[]).includes(outcome);
  const look = known ? statusOf({ outcome } as Visit) : { label: fallback || outcome, icon: 'info' as IconName, tone: 'grey' as PillTone };
  return <Pill label={look.label} icon={look.icon} tone={look.tone} />;
}

/**
 * The word and look of a Minibar card by the status the server gives it. The app writes its own words (the server's "DND" is "Do not
 * disturb" here, as on the attendant's cards); a card nobody has saved is "Not done yet".
 */
export function minibarLook(status: string | null): StatusLook {
  switch (status) {
    case 'refilled':
      return { label: 'Refilled', icon: 'bottle', tone: 'teal' };
    case 'already':
      return { label: 'Items already there', icon: 'check-circle', tone: 'teal' };
    case 'dnd':
      return { label: 'Do not disturb', icon: 'moon', tone: 'coral' };
    case 'doublelock':
      return { label: 'Double lock', icon: 'lock', tone: 'coral' };
    case 'refused':
      return { label: 'Refused', icon: 'hand', tone: 'coral' };
    default:
      return { label: 'Not done yet', icon: 'circle-dash', tone: 'grey' };
  }
}

/**
 * The word and look of a room on the Log status board. Red is for errors and destructive actions only (the mockup's colour rule), so
 * a room that was never started is coral, not danger.
 */
export function logStateLook(state: LogRoomState): StatusLook {
  switch (state) {
    case 'logged':
      return { label: 'Logged', icon: 'check', tone: 'teal' };
    case 'open':
      return { label: 'In progress', icon: 'clock', tone: 'sky' };
    case 'auto':
      return { label: 'Closed automatically', icon: 'lock', tone: 'coral' };
    default:
      return { label: 'Never logged', icon: 'circle-dash', tone: 'coral' };
  }
}

/**
 * The state of the WhatsApp gateway (the design rule of this task): Connected on teal, Not connected on coral ink, Unknown on grey.
 * While the first answer is on its way it is not known either.
 */
export function gatewayLook(state: GatewayStateName | null): StatusLook {
  switch (state) {
    case 'connected':
      return { label: 'Connected', icon: 'check-circle', tone: 'teal' };
    case 'not_connected':
      return { label: 'Not connected', icon: 'alert', tone: 'coral' };
    default:
      return { label: 'Unknown', icon: 'info', tone: 'grey' };
  }
}
