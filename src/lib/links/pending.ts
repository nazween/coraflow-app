import { parseLinkString, readNotificationId } from './parse';
import type { LinkInput, PushLinkData } from './types';

/**
 * How long a link may wait for sign-in or unlock. A person who signs in much later did not mean to open
 * something from a push tapped long before, so an older link is dropped.
 */
export const PENDING_LINK_TTL_MS = 10 * 60 * 1000;

/** Longest text kept from a link or from one field of push data. */
const MAX_TEXT_LENGTH = 2048;

interface Slot {
  input: LinkInput;
  at: number;
}

// One slot, in memory only. A link never reaches disk, so it cannot outlive the app process.
let slot: Slot | null = null;

/**
 * Keeps a link that arrived before the person was signed in or had unlocked the app, so that the shell can open it
 * afterwards. Only one link is kept: a newer one replaces the older one. The raw input is kept, not the answer of
 * resolveLink, because the capabilities needed to resolve it are not known yet.
 *
 * Gives false, and keeps nothing (an earlier link stays), for input that is not worth keeping: empty or oversized
 * text, anything that is not a link or push data, and the Google sign-in callback, whose single-use code must not
 * be held. Push data is reduced to its route, url, type and notification id, as text; a route or url that the router
 * would ignore (the sign-in callback among them) is left out of the copy.
 */
export function setPendingLink(input: LinkInput, now: number = Date.now()): boolean {
  const kept = keep(input);
  if (kept === null) return false;
  slot = { input: kept, at: now };
  return true;
}

/** Hands back the waiting link and empties the slot. Gives null when nothing waits or the link is too old. */
export function takePendingLink(now: number = Date.now()): LinkInput | null {
  const current = slot;
  slot = null;
  if (current === null || now - current.at > PENDING_LINK_TTL_MS) return null;
  return current.input;
}

/** Whether a link waits that takePendingLink would still hand back. Does not empty the slot. */
export function hasPendingLink(now: number = Date.now()): boolean {
  return slot !== null && now - slot.at <= PENDING_LINK_TTL_MS;
}

/** Empties the slot. Sign-out, "End shift" and every wipe call this, so the next person never inherits a link. */
export function clearPendingLink(): void {
  slot = null;
}

function keep(input: LinkInput): LinkInput | null {
  if (typeof input === 'string') {
    const text = input.trim();
    if (text === '' || text.length > MAX_TEXT_LENGTH) return null;
    return parseLinkString(text).kind === 'ignored' ? null : text;
  }
  if (input !== null && typeof input === 'object' && !Array.isArray(input)) return keepPush(input);
  return null;
}

function keepPush(data: PushLinkData): PushLinkData | null {
  try {
    const kept: PushLinkData = {};
    // A route or url that the router would ignore (such as the sign-in callback with its single-use code) is not
    // kept either, so a code never waits in the slot whichever way it arrived.
    const route = linkText(data.route);
    const url = linkText(data.url);
    const type = shortText(data.type);
    const notificationId = readNotificationId(data.notification_id);
    if (route !== undefined) kept.route = route;
    if (url !== undefined) kept.url = url;
    if (type !== undefined) kept.type = type;
    if (notificationId !== undefined) kept.notification_id = notificationId;
    return kept;
  } catch {
    return null;
  }
}

function linkText(value: unknown): string | undefined {
  const text = shortText(value);
  return text === undefined || parseLinkString(text).kind === 'ignored' ? undefined : text;
}

function shortText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  return text === '' || text.length > MAX_TEXT_LENGTH ? undefined : text;
}
