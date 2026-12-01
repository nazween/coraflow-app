/**
 * Connecting Google from the app (parity PROF-12, wave A plan decision D10).
 *
 * Google must see the person itself, so the proof comes from the system browser, not from the app:
 *
 *   1. POST /me/social/google/connect  -> {url, expires_in}: a page of the portal holding a single-use ticket.
 *   2. WebBrowser.openAuthSessionAsync(url, "coraflow://m/profile/security"): the person signs in at Google; the portal saves the
 *      connection and ends on a page that opens the link  coraflow://m/profile/security?social=google&status=<status>.
 *   3. The app reads GET /me/security again and says what the SERVER now says.
 *
 * The status in the link (`connected`, `taken`, `failed`, `expired`) is a hint and nothing more: anybody can open a link. It only
 * chooses the sentence when the server does not show Google as connected. The link may arrive as the result of the browser session
 * (iOS, and Android when it is quick) or as a deep link into this screen (`?social=google&status=...`); both go through the same
 * report: one arriving while the other is being reported joins it, and one within a few seconds of a report is dropped
 * (`ReturnGate`).
 */
import * as WebBrowser from 'expo-web-browser';

import { GOOGLE_CONNECTED, GOOGLE_EXPIRED, GOOGLE_FAILED, GOOGLE_TAKEN, GOOGLE_UNCHECKED } from './copy';

/** Where the portal's last page sends the phone: this screen. */
export const GOOGLE_CONNECT_RETURN = 'coraflow://m/profile/security';

export const GOOGLE_RETURN_STATUSES = ['connected', 'taken', 'failed', 'expired'] as const;
export type GoogleReturnStatus = (typeof GOOGLE_RETURN_STATUSES)[number];

/** A status word of the link, or null for anything else (a missing, empty or unknown word is "no hint"). */
export function readGoogleStatus(value: unknown): GoogleReturnStatus | null {
  const text = Array.isArray(value) ? value[0] : value;
  if (typeof text !== 'string') return null;
  const word = text.trim().toLowerCase();
  return (GOOGLE_RETURN_STATUSES as readonly string[]).includes(word) ? (word as GoogleReturnStatus) : null;
}

function decode(text: string): string | null {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    return null;
  }
}

/**
 * The status in a return link, or null when the link is not this screen's `social=google` link or carries no known status. The
 * address must be exactly the return address (any query, no other path): a link to somewhere else tells nothing.
 */
export function googleStatusFromUrl(url: unknown): GoogleReturnStatus | null {
  if (typeof url !== 'string') return null;
  const [withoutFragment] = url.split('#');
  const questionMark = withoutFragment.indexOf('?');
  if (questionMark < 0) return null;
  if (withoutFragment.slice(0, questionMark).replace(/\/+$/, '').toLowerCase() !== GOOGLE_CONNECT_RETURN) return null;

  let social: string | null = null;
  let status: string | null = null;
  for (const pair of withoutFragment.slice(questionMark + 1).split('&')) {
    const equals = pair.indexOf('=');
    if (equals < 0) continue;
    const name = decode(pair.slice(0, equals));
    const value = decode(pair.slice(equals + 1));
    if (name === 'social') social = value;
    if (name === 'status') status = value;
  }
  return social === 'google' ? readGoogleStatus(status) : null;
}

/** What the browser round trip came to: the person came back (with the link's hint, if it had one), or closed the browser. */
export type BrowserOutcome = { returned: true; status: GoogleReturnStatus | null } | { returned: false };

/**
 * Opens the page that starts the connection and waits for the person to come back. Never throws: a browser that cannot open
 * counts as "closed", and the screen still reads the server's state.
 */
export async function browseToGoogleConnect(url: string): Promise<BrowserOutcome> {
  try {
    const result = await WebBrowser.openAuthSessionAsync(url, GOOGLE_CONNECT_RETURN);
    if (result.type === 'success') return { returned: true, status: googleStatusFromUrl(result.url) };
    return { returned: false };
  } catch {
    return { returned: false };
  }
}

export interface GoogleReport {
  tone: 'success' | 'danger';
  message: string;
}

export interface GoogleReturnFacts {
  /** The hint of the link, or null (the browser was closed, or the link had none). */
  status: GoogleReturnStatus | null;
  /** What GET /me/security says now: the answer, or null when it could not be read. */
  connected: boolean | null;
}

/**
 * What to tell the person. The server decides: if it shows Google as connected the answer is "Google connected", whatever the
 * link said. The hint only chooses between the failure sentences, and a closed browser with nothing connected says nothing.
 * Null means "say nothing".
 */
export function googleReport({ status, connected }: GoogleReturnFacts): GoogleReport | null {
  if (connected === true) return { tone: 'success', message: GOOGLE_CONNECTED };
  if (connected === null) {
    // The state could not be read: only a person who came back with a link has anything to be told.
    return status === null ? null : { tone: 'danger', message: GOOGLE_UNCHECKED };
  }
  switch (status) {
    case null:
      return null;
    case 'taken':
      return { tone: 'danger', message: GOOGLE_TAKEN };
    case 'expired':
      return { tone: 'danger', message: GOOGLE_EXPIRED };
    default:
      // `failed`, and `connected` from a link that the server does not back up.
      return { tone: 'danger', message: GOOGLE_FAILED };
  }
}

/** A second return within this time of a reported one is the same trip arriving by the other road (session result and deep link). */
export const RETURN_DEDUP_MS = 5000;

/**
 * What a return does once the server has been read: it answers whether it told the person something. `hint` gives the link's
 * status as it stands at that moment, so a status that came by the other road while the read was out is not lost.
 */
export type ReturnReport = (hint: () => GoogleReturnStatus | null) => Promise<boolean>;

/**
 * Lets one report through per trip. On Android both roads (the browser session's result and the deep link into the screen) come
 * from the same link event, so they can arrive together:
 *
 *  - a return that arrives while another is being reported joins it instead of starting a second read; when the first had no
 *    hint (a closed browser) and the joining one has a status, that status is used, so a failure sentence is not lost;
 *  - a return within `RETURN_DEDUP_MS` of one that told the person something is dropped;
 *  - a trip that told nothing (a closed browser, nothing connected) does not close the gate: a link that comes later is reported.
 *
 * Not a timer: it compares clock readings, so it needs no clean-up.
 */
export class ReturnGate {
  private lastAt: number | null = null;
  private current: { hint: GoogleReturnStatus | null; done: Promise<void> } | null = null;

  constructor(private readonly clock: () => number = Date.now) {}

  /** Reports this return, joins the report under way, or does nothing when this trip has been reported already. */
  run(status: GoogleReturnStatus | null, report: ReturnReport): Promise<void> {
    const current = this.current;
    if (current) {
      if (current.hint === null && status !== null) current.hint = status;
      return current.done;
    }
    if (this.lastAt !== null && this.clock() - this.lastAt < RETURN_DEDUP_MS) return Promise.resolve();

    const trip: { hint: GoogleReturnStatus | null; done: Promise<void> } = { hint: status, done: Promise.resolve() };
    this.current = trip;
    trip.done = (async () => {
      try {
        if (await report(() => trip.hint)) this.lastAt = this.clock();
      } finally {
        if (this.current === trip) this.current = null;
      }
    })();
    return trip.done;
  }
}
