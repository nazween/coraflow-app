/**
 * Approving and rejecting a device request, with the 5-second Undo (wave A plan D15, master plan 9.5).
 *
 *   1. The person presses Approve or Reject. `decide()` marks the request as leaving (its card folds away and the count drops)
 *      and puts the write into the outbox with `notBefore = now + WIFI_UNDO_MS`. Nothing reaches the server in that time.
 *   2. A toast "Approved · Ali can use 2 devices" (or "Rejected") with an Undo button stays for the same time.
 *   3. Undo cancels the outbox entry. When that works the card unfolds in place and the server never hears of it. When it does
 *      not (the write is already being sent) the toast says so and nothing is rolled back: the gateway can raise a device limit
 *      but not lower it, so a sent approval cannot be taken back.
 *   4. The handlers below (declared in the manifest) hear the server's answer: when it accepted, the request is dropped from the
 *      cached list and the counts are asked again; when it refused (422 already reviewed, 403, 404) the card is put back, the
 *      server's own sentence is shown and the list is read again.
 *
 * The request ids that are leaving come from two places so that a card is never left open under a write that is on its way: the
 * list of the pressed-and-not-yet-answered ids kept here (it answers the same frame as the press), and the outbox's own pending
 * entries of the module (they survive a restart of the app).
 *
 * The handlers know no screen: they use the query client of the last screen that bound one (`bindWifiAdminClient`). After a restart
 * there is no list to patch, so a refusal only shows the sentence. Nothing here logs a name, a reason or a code.
 */
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { InfiniteData, QueryClient } from '@tanstack/react-query';

import { ALREADY_SENT_MESSAGE, NOT_SAVED_MESSAGE } from '@/features/workflow';
import { getOutbox, useOutbox, type Outbox, type OutboxHandler, type OutboxError } from '@/lib/outbox';
import { invalidateForNotice, type ApiPage } from '@/lib/query';
import { registerWipeHook } from '@/lib/storage';
import { haptic, toast } from '@/ui';

import { plural } from '../format';
import { wifiNoticeKeys } from '../keys';
import { decisionEntry, decisionOfKind, requestIdOfPath, type DecisionKind } from './api';
import { REQUEST_APPROVE_KIND, REQUEST_REJECT_KIND, WIFI_UNDO_MS } from './constants';
import { wifiAdminKeys } from './keys';
import type { WifiRequest } from './types';

// ---------------------------------------------------------------------------------------------------------
// The requests that are leaving
// ---------------------------------------------------------------------------------------------------------

type Leaving = ReadonlyMap<number, DecisionKind>;

let leaving: Leaving = new Map();
const listeners = new Set<() => void>();

function setLeaving(next: Leaving): void {
  leaving = next;
  for (const listener of [...listeners]) listener();
}

/** The request is decided on this phone and its write has not been answered yet: its card is folded away. */
export function markLeaving(requestId: number, kind: DecisionKind): void {
  setLeaving(new Map(leaving).set(requestId, kind));
}

/** The write was undone or refused: the card is back. */
export function clearLeaving(requestId: number): void {
  if (!leaving.has(requestId)) return;
  const next = new Map(leaving);
  next.delete(requestId);
  setLeaving(next);
}

/** Forgets every request marked here. For the tests, and for sign-out. */
export function resetDecisions(): void {
  boundClient = null;
  if (leaving.size > 0) setLeaving(new Map());
}

// What one person decided on a shared phone must not show for the next person.
registerWipeHook('wifi.admin', () => {
  resetDecisions();
});

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The ids that are leaving right now, without the outbox's own entries (for tests, and for code that is not a component). */
export const getLeaving = (): Leaving => leaving;
const currentLeaving = getLeaving;

/**
 * The ids of the requests whose write is on its way (pressed, or waiting in the outbox), with which way they were decided.
 * The same Map while nothing changes, so a list does not draw again for nothing.
 */
export function useDecisions(): Leaving {
  const local = useSyncExternalStore(subscribe, currentLeaving, currentLeaving);
  const { entries } = useOutbox('wifi');
  return useMemo(() => {
    let merged: Map<number, DecisionKind> | null = null;
    for (const entry of entries) {
      if (entry.state !== 'pending' && entry.state !== 'sending') continue;
      const kind = decisionOfKind(entry.kind);
      const id = requestIdOfPath(entry.path);
      if (kind === null || id === null || local.get(id) === kind) continue;
      merged = merged ?? new Map(local);
      merged.set(id, kind);
    }
    return merged ?? local;
  }, [local, entries]);
}

// ---------------------------------------------------------------------------------------------------------
// The query client the handlers write into
// ---------------------------------------------------------------------------------------------------------

let boundClient: QueryClient | null = null;

/** Remembers the query client the handlers should write into. The requests list calls it as it mounts. */
export function bindWifiAdminClient(client: QueryClient): void {
  boundClient = client;
}

/** Binds the client of the app for as long as the component is mounted. */
export function useBindWifiAdminClient(client: QueryClient, enabled = true): void {
  useEffect(() => {
    if (enabled) bindWifiAdminClient(client);
  }, [client, enabled]);
}

type RequestPages = InfiniteData<ApiPage<WifiRequest[]>, string | undefined>;

/** Takes one request out of the cached list, as the server's answer has made it final. */
function dropRequest(client: QueryClient, requestId: number): void {
  client.setQueryData<RequestPages>(wifiAdminKeys.requests(), (data) => {
    if (!data || !Array.isArray(data.pages)) return data;
    return {
      ...data,
      pages: data.pages.map((page) => ({
        ...page,
        data: Array.isArray(page.data) ? page.data.filter((request) => request.id !== requestId) : page.data,
      })),
    };
  });
}

function refreshAfter(client: QueryClient | null): void {
  // The list, the person's own state (it counts what waits), the Inbox counts and Home's summary.
  if (client) void invalidateForNotice(client, wifiNoticeKeys());
}

/** What the toast says when the server refused: its own sentence, or a plain one. */
export function refusalSentence(kind: DecisionKind, error: OutboxError): string {
  const sentence = typeof error.message === 'string' ? error.message.trim() : '';
  if (sentence !== '') return sentence;
  return kind === 'approve' ? "That request couldn't be approved." : "That request couldn't be rejected.";
}

function decisionHandler(kind: DecisionKind): OutboxHandler {
  return {
    onDone(entry) {
      const requestId = requestIdOfPath(entry.path);
      const client = boundClient;
      // The list loses the card before the marker goes, so the card never shows again between the two.
      if (requestId !== null) {
        if (client) dropRequest(client, requestId);
        clearLeaving(requestId);
      }
      refreshAfter(client);
    },
    onRejected(entry, error) {
      const requestId = requestIdOfPath(entry.path);
      if (requestId !== null) clearLeaving(requestId);
      haptic('error');
      toast({ message: refusalSentence(kind, error), tone: 'danger' });
      refreshAfter(boundClient);
    },
  };
}

/** The two handlers of the module manifest (`outbox: ...`): kind to handler. */
export const wifiAdminOutbox: Record<string, OutboxHandler> = {
  [REQUEST_APPROVE_KIND]: decisionHandler('approve'),
  [REQUEST_REJECT_KIND]: decisionHandler('reject'),
};

// ---------------------------------------------------------------------------------------------------------
// Deciding
// ---------------------------------------------------------------------------------------------------------

/** The first word of a name: "Ali Test" is "Ali". */
export function firstNameOf(name: string): string {
  return name.trim().split(/\s+/)[0] ?? '';
}

/** "Approved · Ali can use 2 devices", or "Rejected". */
export function decisionMessage(kind: DecisionKind, request: Pick<WifiRequest, 'person' | 'requestedLimit'>): string {
  if (kind === 'reject') return 'Rejected';
  const first = firstNameOf(request.person.name);
  const who = first === '' ? 'They' : first;
  return `Approved · ${who} can use ${plural(request.requestedLimit, 'device')}`;
}

export interface DecideInput {
  request: WifiRequest;
  kind: DecisionKind;
  /** Default: the app's outbox. A test passes its own. */
  outbox?: Pick<Outbox, 'enqueue' | 'cancel'> | null;
  /** Epoch milliseconds. Default `Date.now`. */
  now?: () => number;
}

/**
 * Approves or rejects a request with the Undo window of `WIFI_UNDO_MS`. Answers the outbox entry's id, or null when nothing could
 * be saved. Never rejects. The toast belongs to the app, not to the screen: closing the screen does not cancel the Undo.
 */
export async function decide({ request, kind, outbox, now = Date.now }: DecideInput): Promise<string | null> {
  const queue = outbox === undefined ? getOutbox() : outbox;
  if (!queue) {
    // The shell has not set the outbox up yet: nothing was changed, so there is nothing to put back.
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return null;
  }

  const wait = Math.max(0, WIFI_UNDO_MS);
  markLeaving(request.id, kind);

  let entryId: string;
  try {
    entryId = await queue.enqueue({ ...decisionEntry(kind, request.id), ...(wait > 0 ? { notBefore: now() + wait } : null) });
  } catch {
    clearLeaving(request.id);
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return null;
  }

  haptic(kind === 'approve' ? 'success' : 'warning');
  const message = decisionMessage(kind, request);
  // The mockup draws a rejection in the "negative" tone.
  const tone = kind === 'reject' ? 'danger' : 'success';

  if (wait <= 0) {
    // No Undo window: the write goes out at once, so there is nothing to take back.
    toast({ message, tone });
    return entryId;
  }

  const undo = async () => {
    let cancelled = false;
    try {
      cancelled = await queue.cancel(entryId);
    } catch {
      cancelled = false;
    }
    if (cancelled) clearLeaving(request.id);
    else toast({ message: ALREADY_SENT_MESSAGE, tone: 'info' });
  };
  toast.undo(message, () => void undo(), { duration: wait, tone });
  return entryId;
}
