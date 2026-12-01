/**
 * The WhatsApp connection card as a pure state machine: no React, no timers, no requests. The card's hook feeds it events
 * and draws what it answers, so every state of the mockup (ADDITIONS.md 4.3) can be tested as a table.
 *
 * The eight states of the mockup, plus one the mockup has no room for:
 *
 *   checking      asking the server (on open, and after "Check status")
 *   disconnected  the gateway answered and the resort phone is not linked
 *   generating    a fresh QR code is on its way
 *   waiting       the QR code is on screen; the status is asked every 5 s until the phone is connected
 *   expired       60 s went by without a scan
 *   connected     the resort phone is linked
 *   offline       the gateway cannot be reached (also: the gateway refused to start pairing)
 *   notChecked    no answer yet, or the gateway's state is unknown
 *   off           the server says WhatsApp is switched off or has no key, so there is nothing to connect
 *
 * Events: `check` (the person pressed "Check status"), `answer` (the server's state, from the cache, a check or the poll),
 * `offline` (the check request failed), `pair` (the person pressed "Show QR code" or "Refresh QR code"), `paired` (the
 * gateway sent a code), `pairRefused` (429, or any failure that leaves things as they were), `tick` (time passes while a
 * code is shown), `expire` (60 s without a scan), `clearNotice` (the rate limit sentence has been up for a minute) and
 * `connected`.
 *
 * A code on screen is taken away only by Connected, by the status turning Off, by a request that failed on purpose (the
 * person's own "Check status" came back offline, or pairing failed), and by a new code. A poll that says "not connected yet"
 * or "gateway did not answer" changes nothing: that is what waiting looks like.
 */
import type { IconName, PillTone } from '@/ui';

import type { WhatsAppStatus } from './schemas';

/** How often the status is asked while the QR code is on screen. */
export const QR_POLL_MS = 5_000;
/** How long a QR code is good for. WhatsApp's own codes live for about a minute. */
export const QR_LIFETIME_MS = 60_000;
/**
 * How long the poll goes on after a code expired: two more beats, so a phone linked just after the minute is still noticed.
 * After that an expired code is not asked about any more (it cannot be scanned); "Refresh QR code" starts a new minute.
 */
export const QR_POLL_GRACE_MS = 2 * QR_POLL_MS;
/** How long the rate limit sentence stays when nothing else happens: the limit counts per minute. */
export const RATE_LIMIT_NOTICE_MS = 60_000;

export type WaKind =
  | 'checking'
  | 'disconnected'
  | 'generating'
  | 'waiting'
  | 'expired'
  | 'connected'
  | 'offline'
  | 'notChecked'
  | 'off';

export interface WaState {
  kind: WaKind;
  /** The QR image (a data URI) while the panel is open. */
  qr: string | null;
  panelOpen: boolean;
  /** When the current code arrived (ms), so that `tick` can tell when it is 60 s old. */
  qrAt: number | null;
  /** The code on screen is older than QR_LIFETIME_MS. Kept apart from `kind`, which a check or a refresh may hold for a while. */
  expired: boolean;
  /** Where to go back to when a request that replaced the state (a pairing) is refused. */
  before: WaKind | null;
  /**
   * A sentence that replaces the state's own line (the rate limit). A poll answer that changes nothing keeps it; the person's
   * next action, Connected, Off, Offline or `clearNotice` (after RATE_LIMIT_NOTICE_MS) takes it away.
   */
  notice: string | null;
}

export type WaEvent =
  | { type: 'check' }
  | { type: 'answer'; status: Pick<WhatsAppStatus, 'enabled' | 'connected' | 'state'>; asked?: boolean }
  | { type: 'offline' }
  | { type: 'pair' }
  | { type: 'paired'; image: string | null; at: number }
  | { type: 'pairRefused'; notice?: string }
  | { type: 'tick'; now: number }
  | { type: 'expire' }
  | { type: 'clearNotice' }
  | { type: 'connected' };

export const RATE_LIMIT_NOTICE = 'Wait a minute before asking for another code';

export const initialWaState: WaState = {
  kind: 'checking',
  qr: null,
  panelOpen: false,
  qrAt: null,
  expired: false,
  before: null,
  notice: null,
};

/** What the server's answer means for the card. */
export function kindOfStatus(status: Pick<WhatsAppStatus, 'enabled' | 'connected' | 'state'>): WaKind {
  if (status.connected || status.state === 'open') return 'connected';
  if (!status.enabled || status.state === 'disabled') return 'off';
  switch (status.state) {
    case 'offline':
      return 'offline';
    case 'unknown':
    case '':
      return 'notChecked';
    default:
      // close, connecting and any word the gateway invents: the phone is not linked (yet).
      return 'disconnected';
  }
}

/** The pairing request may be sent from these states (the other states have the button disabled). */
export function canPair(kind: WaKind): boolean {
  return kind === 'disconnected' || kind === 'notChecked' || kind === 'waiting' || kind === 'expired';
}

const CONNECTED: WaState = { ...initialWaState, kind: 'connected' };

function hasCode(state: WaState): boolean {
  return state.panelOpen && state.qr !== null;
}

/** The state a code on screen is in. */
function codeKind(state: WaState): WaKind {
  return state.expired ? 'expired' : 'waiting';
}

export function waReducer(state: WaState, event: WaEvent): WaState {
  switch (event.type) {
    case 'check':
      // A pairing request is out: it ends in its own answer, and the Check button is disabled meanwhile.
      if (state.kind === 'generating') return state;
      return { ...state, kind: 'checking', before: state.kind === 'checking' ? state.before : state.kind, notice: null };

    case 'answer': {
      if (state.kind === 'generating') return state;
      const mapped = kindOfStatus(event.status);
      if (mapped === 'connected') return CONNECTED;
      if (hasCode(state)) {
        // The person turned WhatsApp off, or asked and the gateway is down: the code is of no use any more.
        if (mapped === 'off' || (mapped === 'offline' && event.asked)) return { ...initialWaState, kind: mapped };
        // Anything else is "not connected yet", which is what a shown code is waiting for. It is no news, so a rate limit
        // sentence on screen stays: "wait a minute" is still the thing to do.
        return { ...state, kind: codeKind(state), before: null };
      }
      // The same state again keeps a rate limit sentence; a change of state replaces it.
      return { ...state, kind: mapped, before: null, notice: mapped === state.kind ? state.notice : null };
    }

    case 'offline':
      return { ...initialWaState, kind: 'offline' };

    case 'pair':
      if (!canPair(state.kind)) return state;
      return { ...state, kind: 'generating', before: state.kind, notice: null };

    case 'paired':
      if (state.kind !== 'generating') return state;
      if (event.image === null) return CONNECTED;
      return {
        kind: 'waiting',
        qr: event.image,
        panelOpen: true,
        qrAt: event.at,
        expired: false,
        before: null,
        notice: null,
      };

    case 'pairRefused': {
      if (state.kind !== 'generating') return state;
      const back = hasCode(state) ? codeKind(state) : (state.before ?? 'disconnected');
      return { ...state, kind: back === 'generating' ? 'disconnected' : back, before: null, notice: event.notice ?? null };
    }

    case 'tick':
      if (state.kind === 'waiting' && state.qrAt !== null && event.now - state.qrAt >= QR_LIFETIME_MS) {
        return { ...state, kind: 'expired', expired: true };
      }
      return state;

    case 'expire': {
      if (!hasCode(state)) return state;
      // A check or a refresh may be out at this moment: remember that the code is old, and show it when that ends.
      return { ...state, expired: true, kind: state.kind === 'waiting' ? 'expired' : state.kind };
    }

    case 'clearNotice':
      return state.notice === null ? state : { ...state, notice: null };

    case 'connected':
      return CONNECTED;
  }
}

// ---------------------------------------------------------------------------------------------------------
// What the card draws
// ---------------------------------------------------------------------------------------------------------

export interface WaPill {
  label: string;
  icon: IconName;
  tone: PillTone;
}

/** The capsule of each state: an icon and a word, never colour alone. */
export const PILLS: Record<WaKind, WaPill> = {
  checking: { label: 'Checking', icon: 'refresh', tone: 'grey' },
  disconnected: { label: 'Disconnected', icon: 'slash', tone: 'coral' },
  generating: { label: 'Generating', icon: 'refresh', tone: 'sky' },
  waiting: { label: 'Waiting for scan', icon: 'clock', tone: 'sky' },
  expired: { label: 'Expired', icon: 'clock', tone: 'coral' },
  connected: { label: 'Connected', icon: 'check-circle', tone: 'teal' },
  offline: { label: 'Gateway offline', icon: 'cloud-off', tone: 'danger' },
  notChecked: { label: 'Not checked', icon: 'circle-dash', tone: 'grey' },
  off: { label: 'Turned off', icon: 'slash', tone: 'grey' },
};

/** The status line under the buttons (the mockup's `.wa-msg`, a polite live region). */
export const MESSAGES: Record<WaKind, string> = {
  checking: 'Checking the gateway…',
  disconnected: 'WhatsApp is disconnected.',
  generating: 'Generating a fresh QR code…',
  waiting: 'Scan the QR code now. This screen notices the connection on its own.',
  expired: 'This QR code has expired. Refresh it to get a new one.',
  connected: 'WhatsApp is connected.',
  offline: 'Could not check the gateway. Check your connection and try again.',
  notChecked: 'Not checked yet.',
  off: 'WhatsApp is turned off or has no API key yet. Check Channels and Gateway settings.',
};

export function waPill(state: Pick<WaState, 'kind'>): WaPill {
  return PILLS[state.kind];
}

export function waMessage(state: Pick<WaState, 'kind' | 'notice'>): string {
  return state.notice ?? MESSAGES[state.kind];
}

export interface WaControls {
  checkBusy: boolean;
  checkDisabled: boolean;
  qrLabel: string;
  qrBusy: boolean;
  qrDisabled: boolean;
}

/**
 * The two buttons. Without a connection both are disabled (the mockup's offline state). "Check status" is busy while the
 * state is Checking. The code button reads "Generating…" while a code is on its way, "Refresh QR code" while one is shown,
 * and "Show QR code" otherwise; it is enabled only where a pairing can start.
 */
export function waControls(state: Pick<WaState, 'kind'>, online: boolean): WaControls {
  const { kind } = state;
  const refresh = kind === 'waiting' || kind === 'expired';
  return {
    checkBusy: kind === 'checking',
    checkDisabled: !online || kind === 'checking' || kind === 'generating',
    qrLabel: kind === 'generating' ? 'Generating…' : refresh ? 'Refresh QR code' : 'Show QR code',
    qrBusy: kind === 'generating',
    qrDisabled: !online || !canPair(kind),
  };
}

/** The resort phone is linked, so a test message can go out. */
export function statusIsConnected(status: Pick<WhatsAppStatus, 'enabled' | 'connected' | 'state'> | undefined): boolean {
  return status !== undefined && kindOfStatus(status) === 'connected';
}
