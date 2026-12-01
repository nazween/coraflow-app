/**
 * The live-first rule of the attendant's writes (wave C plan section 4, acceptance 5).
 *
 * A room attendant taps "Room in" in a corridor, where the signal comes and goes. Every write of My rooms is therefore sent like this:
 *
 *   1. The phone is online and no housekeeping write is waiting in the outbox: the write is posted at once with `queued: false`.
 *      The `client_uid` of the action is also the `Idempotency-Key` of this live attempt.
 *   2. Anything else (the phone is offline, a write is already waiting, or the live post failed for the network, a 429 or a 5xx): the
 *      write is saved in the outbox with the SAME `client_uid`, `client_at` = the moment of the tap (ISO 8601 with offset) and
 *      `queued: true`. The server knows the `client_uid` (`hk_client_actions`), so a live post that was applied but whose answer was
 *      lost is acknowledged when the outbox sends it again, and nothing is applied twice.
 *   3. A final refusal of the live post (403, 404, 409, 422 ...) is neither sent again nor saved: the caller rolls back and explains.
 *
 * Writes are put through one chain, in the order they were tapped, so a "Room out" can never overtake the "Room in" before it while the
 * first is still in flight. The tap time and the `client_uid` are fixed when the write is called, not when its turn comes.
 *
 * A still-waiting autosave of the same visit is cancelled before a newer one is saved: an autosave carries the whole sheet, so the older
 * one is of no use, and a phone that was offline for an hour sends one autosave, not forty. One that another waiting write depends on
 * is left alone (see below).
 *
 * A kept write that follows a waiting write of the same visit depends on it (master plan section 9.5, `dependsOn`). When the portal
 * refuses that first one (the room is no longer yours, the service closed, the change is stale), the ones behind it die with it: they
 * are never sent one by one to be refused one by one, and the person hears why once.
 */
import { randomUUID } from 'expo-crypto';

import { api, isApiError, type ApiError } from '@/lib/api';
import { getNetMonitor } from '@/lib/net';
import { classifyResult, getOutbox, type Outbox, type OutboxEntry } from '@/lib/outbox';
import { registerWipeHook } from '@/lib/storage';

import { HK_MODULE, KIND_AUTOSAVE, KIND_IN, KIND_OUT, KIND_SAVE, type AttendantKind } from './api';
import type { Slot } from './schemas';

/** One random id per action: 8 to 64 letters, digits, `-` or `_` (the portal's rule). A uuid v4 is 36 characters. */
export function newClientUid(): string {
  return randomUUID();
}

/** The writes about a visit of a room, the four that wait for each other. A note is about the room, whatever its visits. */
function isVisitKind(kind: string): boolean {
  return kind === KIND_IN || kind === KIND_OUT || kind === KIND_AUTOSAVE || kind === KIND_SAVE;
}

const pad = (n: number, width = 2) => String(Math.trunc(Math.abs(n))).padStart(width, '0');

/** An ISO 8601 time with the phone's own offset (`2026-11-24T09:12:03+05:00`): the moment of a tap. */
export function toIsoWithOffset(date: Date): string {
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? '+' : '-';
  return (
    `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` +
    `${sign}${pad(offset / 60)}:${pad(offset % 60)}`
  );
}

// ---------------------------------------------------------------------------------------------------------
// The decision table
// ---------------------------------------------------------------------------------------------------------

export type Route = 'live' | 'queue';

/** Post now, or keep on the phone. Online with nothing waiting posts; every other case keeps. */
export function chooseRoute(input: { online: boolean; pending: number }): Route {
  return input.online && input.pending === 0 ? 'live' : 'queue';
}

export type FailureAction = 'queue' | 'reject';

/**
 * What to do with a live post that did not succeed. A final refusal (a 4xx the outbox would give up on) is rejected; a network error,
 * a timeout, a 429, a 5xx, a 401 (the person signs in again and the outbox then sends it) and the forced screens are kept on the phone.
 * This is the outbox's own rule (`classifyResult`), so a write that would be refused when sent later is refused now.
 */
export function classifyFailure(error: unknown): FailureAction {
  if (!isApiError(error)) return 'queue';
  const outcome = classifyResult(
    {
      status: error.status,
      error: { status: error.status, code: error.code, message: error.message, fields: error.fields, reason: error.reason ?? undefined },
      retryAfter: error.retryAfter ?? undefined,
    },
    1,
  );
  return outcome.type === 'dead' ? 'reject' : 'queue';
}

// ---------------------------------------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------------------------------------

export interface LiveRequest {
  kind: AttendantKind;
  /** Below `/api/v1`, for example `/housekeeping/visits/in`. */
  path: string;
  /** The body without the three offline fields. */
  body: Record<string, unknown>;
  /** The room and service the write is about: lets a newer autosave replace a waiting one of the same visit, and ties this write to the waiting writes of that visit. */
  subject?: { room_no: string; slot: Slot };
}

/** What the caller learns the moment it asks, before anything is sent: the offline fields the write will carry. */
export interface Prepared {
  kind: AttendantKind;
  path: string;
  clientUid: string;
  /** The tap time. */
  clientAt: string;
  /** The body as it goes out live: the request's own plus `client_uid`, `client_at` and `queued: false`. */
  body: Record<string, unknown>;
  subject: LiveRequest['subject'];
}

export interface LiveHooks {
  /** Called synchronously by `sendLiveFirst`, so the screen can show the change at once. */
  onBegin?: (prepared: Prepared) => void;
}

export type LiveResult =
  /** The portal applied it (or acknowledged a repeat). `data` is the `data` of its answer. */
  | { status: 'sent'; data: unknown; clientUid: string }
  /** It waits on the phone; the outbox sends it. */
  | { status: 'queued'; entryId: string; clientUid: string; reason: 'offline' | 'pending' | 'failed' }
  /** The portal refused it for good. */
  | { status: 'rejected'; error: ApiError; clientUid: string }
  /** It could neither be sent nor kept (no outbox, the phone's storage failed). */
  | { status: 'failed'; clientUid: string };

function prepare(request: LiveRequest): Prepared {
  const clientUid = newClientUid();
  const clientAt = toIsoWithOffset(new Date());
  return {
    kind: request.kind,
    path: request.path,
    clientUid,
    clientAt,
    subject: request.subject,
    body: { ...request.body, client_uid: clientUid, client_at: clientAt, queued: false },
  };
}

/**
 * The room and service of a waiting entry: remembered when it was saved, else read from its body (never when it names a visit id only).
 * In memory only, so after a restart an entry that names its visit by id is known by its body alone (`outbox.ts` then finds its room in
 * the cached rooms answer).
 */
const subjects = new Map<string, { room_no: string; slot: Slot }>();

const subjectKey = (subject: { room_no: string; slot: string }) => `${subject.room_no}:${subject.slot}`;

/** The room and service a kept entry is about, as remembered when this phone saved it; null when not known (another run of the app). */
export function subjectOfEntry(entryId: string): { room_no: string; slot: Slot } | null {
  return subjects.get(entryId) ?? null;
}

/** Forgets what is remembered about an entry: it was answered or refused. */
export function forgetEntry(entryId: string): void {
  subjects.delete(entryId);
}

function bodyRecord(entry: OutboxEntry): Record<string, unknown> {
  return typeof entry.body === 'object' && entry.body !== null ? (entry.body as Record<string, unknown>) : {};
}

function entrySubject(entry: OutboxEntry): string | null {
  const known = subjects.get(entry.id);
  if (known) return subjectKey(known);
  const body = bodyRecord(entry);
  return typeof body.room_no === 'string' && typeof body.slot === 'string' ? subjectKey({ room_no: body.room_no, slot: body.slot }) : null;
}

/** True when a waiting autosave is about the same visit as the new one. */
function sameVisit(entry: OutboxEntry, prepared: Prepared): boolean {
  const body = bodyRecord(entry);
  if (typeof body.visit_id === 'number' && body.visit_id === prepared.body.visit_id) return true;
  const mine = prepared.subject ? subjectKey(prepared.subject) : null;
  return mine !== null && entrySubject(entry) === mine;
}

/**
 * The waiting autosave that a newer Refused sheet must not take back: the waiting sheet of this visit at which Refused LAST turns on.
 *
 * The portal zeroes the counters of the autosave that TURNS Refused on (`saveVisit`, `becameRefusedItems`). The Refused chip sends a
 * zeroed sheet for that, and the counters tapped after it are newer Refused sheets. If the newer sheet took the older one back, it would
 * be the one that turns Refused on, and the portal (and the card, which replays the same rule) would wipe the counters the attendant
 * had just tapped. Kept, the older sheet turns Refused on and the newer one sets the counters over it.
 *
 * Only a newer sheet that is Refused itself keeps it. A sheet that takes Refused back off (or any other sheet) replaces everything, as
 * before: there is nothing left to turn on.
 *
 * The waiting sheets (autosaves and saves) of the visit are walked oldest first: a sheet turns Refused on when it is Refused and the
 * sheet before it is not (or there is none before it). The last such sheet is the one that counts. An older one may still wait because
 * a later write depends on it (Refused on, Refused off, Room out, Refused on again); keeping that one instead would let the newest
 * Refused sheet take back the real turn-on and become it. Room in and Room out carry no sheet and are skipped. When the last turn-on is
 * a save, nothing needs keeping: a save is never taken back.
 */
function refusedTurnOn(waiting: readonly OutboxEntry[], prepared: Prepared): OutboxEntry | null {
  if (prepared.body.refused_items !== true) return null;
  let turnOn: OutboxEntry | null = null;
  let previousRefused = false;
  for (const entry of waiting) {
    if ((entry.kind !== KIND_AUTOSAVE && entry.kind !== KIND_SAVE) || !sameVisit(entry, prepared)) continue;
    const refused = bodyRecord(entry).refused_items === true;
    if (refused && !previousRefused) turnOn = entry;
    previousRefused = refused;
  }
  return turnOn !== null && turnOn.kind === KIND_AUTOSAVE ? turnOn : null;
}

/** Answers the ids of the autosaves it took back. */
async function cancelSuperseded(outbox: Outbox, waiting: readonly OutboxEntry[], prepared: Prepared): Promise<Set<string>> {
  // The outbox takes back what depends on a cancelled entry too. An autosave that another waiting write depends on is therefore left
  // alone: it is sent first, and the newer one simply follows it.
  const needed = new Set(waiting.map((entry) => entry.dependsOn).filter((id): id is string => id !== null));
  const turnsRefusedOn = refusedTurnOn(waiting, prepared);
  const cancelled = new Set<string>();
  for (const entry of waiting) {
    if (entry.kind !== KIND_AUTOSAVE || !sameVisit(entry, prepared) || needed.has(entry.id) || entry === turnsRefusedOn) continue;
    // Only an entry that was never tried can be taken back: once a request went out the server may have applied it, and the newer
    // autosave then simply follows it.
    if (await outbox.cancel(entry.id)) cancelled.add(entry.id);
  }
  return cancelled;
}

/**
 * The waiting write of the same visit that this one follows, when there is one. The kept entry depends on it (master plan section 9.5),
 * so it dies with it when the portal refuses it. `cancelled` names the autosaves this write has just replaced.
 */
function predecessor(waiting: readonly OutboxEntry[], cancelled: ReadonlySet<string>, prepared: Prepared): OutboxEntry | null {
  if (!isVisitKind(prepared.kind)) return null;
  let previous: OutboxEntry | null = null;
  for (const entry of waiting) {
    // The list is oldest first, so the last match is the write this one follows.
    if (cancelled.has(entry.id) || !isVisitKind(entry.kind) || !sameVisit(entry, prepared)) continue;
    previous = entry;
  }
  return previous;
}

async function waitingEntries(outbox: Outbox | null): Promise<OutboxEntry[]> {
  if (!outbox) return [];
  try {
    return await outbox.list({ module: HK_MODULE, states: ['pending', 'sending'] });
  } catch {
    return [];
  }
}

async function keep(
  outbox: Outbox | null,
  waiting: readonly OutboxEntry[],
  prepared: Prepared,
  reason: 'offline' | 'pending' | 'failed',
): Promise<LiveResult> {
  if (!outbox) return { status: 'failed', clientUid: prepared.clientUid };
  try {
    const cancelled = prepared.kind === KIND_AUTOSAVE ? await cancelSuperseded(outbox, waiting, prepared) : new Set<string>();
    const previous = predecessor(waiting, cancelled, prepared);
    const entryId = await outbox.enqueue({
      module: HK_MODULE,
      kind: prepared.kind,
      method: 'POST',
      path: prepared.path,
      body: { ...prepared.body, queued: true },
      ...(previous ? { dependsOn: previous.id } : {}),
    });
    if (prepared.subject) subjects.set(entryId, { ...prepared.subject });
    return { status: 'queued', entryId, clientUid: prepared.clientUid, reason };
  } catch {
    return { status: 'failed', clientUid: prepared.clientUid };
  }
}

async function execute(prepared: Prepared): Promise<LiveResult> {
  const outbox = getOutbox();
  const waiting = await waitingEntries(outbox);
  const online = getNetMonitor().isOnline();
  if (chooseRoute({ online, pending: waiting.length }) === 'live') {
    try {
      const { data } = await api.post<unknown>(prepared.path, prepared.body, { idempotencyKey: prepared.clientUid });
      return { status: 'sent', data, clientUid: prepared.clientUid };
    } catch (error) {
      if (isApiError(error) && classifyFailure(error) === 'reject') return { status: 'rejected', error, clientUid: prepared.clientUid };
      return keep(outbox, waiting, prepared, 'failed');
    }
  }
  return keep(outbox, waiting, prepared, online ? 'pending' : 'offline');
}

/** One write after another, in the order they were tapped. */
let chain: Promise<unknown> = Promise.resolve();

/**
 * Sends one write of My rooms by the live-first rule above. It never throws: the answer says what happened (`sent`, `queued`,
 * `rejected` or `failed`). `hooks.onBegin` runs before this function returns, with the `client_uid` and tap time the write carries.
 */
export function sendLiveFirst(request: LiveRequest, hooks: LiveHooks = {}): Promise<LiveResult> {
  const prepared = prepare(request);
  hooks.onBegin?.(prepared);
  const run = chain.then(
    () => execute(prepared),
    () => execute(prepared),
  );
  chain = run.catch(() => undefined);
  return run.catch(() => ({ status: 'failed', clientUid: prepared.clientUid }) as LiveResult);
}

/** Forgets what the module remembers about waiting writes. For the tests and for sign-out. */
export function resetLive(): void {
  subjects.clear();
  chain = Promise.resolve();
}

// What one person's phone remembered about their waiting writes must not reach the next person on a shared phone.
registerWipeHook('hk.live', () => {
  resetLive();
});
