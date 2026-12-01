/**
 * The hooks of the Minibar screens:
 *
 *   useMinibarBoard        the board of the service day (read when the screen opens, when it comes back into focus and on a notice)
 *   useAdoptDrafts         keeps what this phone typed in step with what the portal holds
 *   useFlushWaitingDrafts  sends what is still waiting on the cards when the phone is back online, or the screen opens with it
 *   useCardEvents          what a card logs while it is used (sent live, one after another)
 *   usePendingSaves      the cards whose save is waiting on the phone
 *   enqueueSave          puts a save in the outbox (`minibar.save` or `minibar.second`)
 *   useAdminActions      the two admin routes, online only and behind confirm()
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient, type UseQueryResult } from '@tanstack/react-query';

import { useLiveQuery } from '@/features/opskit';
import { isApiError } from '@/lib/api';
import { useIsOnline, requireOnline } from '@/lib/net';
import { getOutbox, useOutbox } from '@/lib/outbox';
import type { ApiPage } from '@/lib/query';
import { confirm, errorSentence, toast, type SheetProps } from '@/ui';

import { HK_MODULE, KIND_MINIBAR_SAVE, KIND_MINIBAR_SECOND } from '../api';
import { MINIBAR_ROOT } from '../keys';
import { useBindHkClient } from '../outbox';
import {
  adminClear,
  adminOpenSecond,
  boardKey,
  cardPath,
  eventBody,
  fetchBoard,
  patchProgress,
  postEvent,
  type EventInput,
} from './api';
import type { CardView } from './board';
import { draftBook, sheetOfProgress } from './progress';
import type { MinibarBoard } from './schemas';

export type MinibarQuery = UseQueryResult<ApiPage<MinibarBoard>, Error>;

/** The board of the service day. It is always asked: the portal's 403 is the forbidden state. */
export function useMinibarBoard(): MinibarQuery {
  // The outbox handlers of the module write into the query client of the screen that is open.
  useBindHkClient();
  return useLiveQuery(boardKey, ({ signal }) => fetchBoard(signal));
}

/**
 * After every answer of the board: what the portal holds for a card replaces the draft's fields that are not waiting, and a card
 * that is saved loses the quantities typed on this phone (they are the card's own now; the note stays).
 */
export function useAdoptDrafts(board: MinibarBoard | null): void {
  useEffect(() => {
    if (!board) return;
    const itemKeys = board.items.map((item) => item.key);
    for (const card of board.cards) {
      const saved = board.saved[card.id];
      // A saved card owns its standard fill; the second sheet keeps what is typed while it is open and unfilled.
      if (saved && saved.outcome !== 'open') draftBook.dropItems(card.id, itemKeys);
      if (!saved || !saved.second.open || saved.second.saved) draftBook.dropSecond(card.id, itemKeys);
      // An answer the portal read before this phone's last auto-save landed does not put the older progress back (`readAt`).
      draftBook.adopt(card.id, board.date, sheetOfProgress(board.progress[card.id], itemKeys), board.readAt);
    }
  }, [board]);
}

/** Logs what was tapped on a card, as the website's page does. Without a connection nothing is logged: an event is not kept. */
export function useCardEvents(date: string): (card: string, event: EventInput) => void {
  const online = useIsOnline();
  return useCallback(
    (card: string, event: EventInput) => {
      if (online) postEventInLine(card, eventBody(event, date));
    },
    [online, date],
  );
}

/**
 * The event of a card that is on its way, by card id. A card's events go out one after another, as on the website's page, so they
 * reach the portal in the order they were tapped: sent all at once, a quick open-and-count could arrive the other way round and
 * the board's "Last:" line would show the older action.
 */
const eventLines = new Map<string, Promise<boolean>>();

/** Puts the card's event at the end of its line. The line is forgotten once its last event is answered. */
function postEventInLine(card: string, body: Record<string, unknown>): void {
  const next = (eventLines.get(card) ?? Promise.resolve(false)).then(
    () => postEvent(card, body),
    () => postEvent(card, body),
  );
  eventLines.set(card, next);
  void next.then(() => {
    if (eventLines.get(card) === next) eventLines.delete(card);
  });
}

/** Forgets the lines (the module's tests): an answer that never came then holds no next event back. */
export function resetCardEvents(): void {
  eventLines.clear();
}

/**
 * Sends what is still waiting on the cards when the connection comes back with the sheets closed, and when the screen opens with
 * something waiting (typed in a dead spot, then the screen left and opened again). The open sheet sends its own card
 * (`useProgressAutosave`); the others have only this. It runs once each time the connection comes back and once per screen, never
 * on every board answer: what is being typed waits for its 800 ms.
 */
export function useFlushWaitingDrafts(board: MinibarBoard | null, online: boolean): void {
  // Set when the screen opens and each time the connection changes: something may be waiting that nobody else sends.
  const owed = useRef(true);
  useEffect(() => {
    owed.current = true;
  }, [online]);
  const itemKeys = useMemo(() => board?.items.map((item) => item.key) ?? null, [board]);
  const date = board?.date ?? null;
  useEffect(() => {
    if (!owed.current || !online || !itemKeys || date === null) return;
    owed.current = false;
    void draftBook.flushWaiting(patchProgress, itemKeys, date);
  });
}

// ---------------------------------------------------------------------------------------------------------
// The saves
// ---------------------------------------------------------------------------------------------------------

export type SaveKind = typeof KIND_MINIBAR_SAVE | typeof KIND_MINIBAR_SECOND;
export type PendingSave = 'standard' | 'second';

/** The card a Minibar route names (`/housekeeping/minibar/111-master-bedroom/second`), or null. */
export function cardOfPath(path: string): string | null {
  const match = /^\/housekeeping\/(?:admin\/)?minibar\/([^/]+)(?:\/|$)/.exec(path);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

/** The cards whose save is still on the phone or on its way, by card id. */
export function usePendingSaves(): ReadonlyMap<string, PendingSave> {
  const { entries } = useOutbox(HK_MODULE);
  return useMemo(() => {
    const pending = new Map<string, PendingSave>();
    for (const entry of entries) {
      if (entry.state !== 'pending' && entry.state !== 'sending') continue;
      const card = cardOfPath(entry.path);
      if (!card) continue;
      if (entry.kind === KIND_MINIBAR_SAVE) pending.set(card, 'standard');
      else if (entry.kind === KIND_MINIBAR_SECOND) pending.set(card, 'second');
    }
    return pending;
  }, [entries]);
}

export const NO_OUTBOX_MESSAGE = "We couldn't save that on this phone. Try again.";

/**
 * Puts the save of a card in the outbox with the card's version. The entry's id is the key the request carries, so a send that is
 * tried again never saves twice. Answers false when there is no outbox (the shell registers one before any screen opens).
 */
export async function enqueueSave(kind: SaveKind, card: string, body: Record<string, unknown>): Promise<boolean> {
  const outbox = getOutbox();
  if (!outbox) return false;
  await outbox.enqueue({
    module: HK_MODULE,
    kind,
    method: 'POST',
    path: cardPath(card, kind === KIND_MINIBAR_SAVE ? 'save' : 'second'),
    body,
  });
  return true;
}

// ---------------------------------------------------------------------------------------------------------
// The admin actions
// ---------------------------------------------------------------------------------------------------------

export type AdminAction = 'reopen' | 'open-second';

export interface AdminActionWords {
  title: string;
  message: string;
  confirmLabel: string;
  /** The toast once the portal did it. */
  done: string;
  /** The confirm button is drawn as a destructive choice: the action clears what was saved. */
  destructive: boolean;
}

export const ADMIN_ACTIONS: Record<AdminAction, AdminActionWords> = {
  reopen: {
    title: 'Reopen this card?',
    message: 'Its saved outcome and quantities are cleared, and the attendant can fill the card again. The note stays.',
    confirmLabel: 'Reopen card',
    done: 'Card reopened. The attendant can fill it again now.',
    destructive: true,
  },
  'open-second': {
    title: 'Open a second refill?',
    message: 'The attendant gets a second sheet on this card, to fill once.',
    confirmLabel: 'Open second refill',
    done: 'Second refill opened.',
    destructive: false,
  },
};

export type OpenerRef = NonNullable<SheetProps['opener']>;

/** What the sheet of a card shows while an admin action is on its way. */
export type AdminBusy = AdminAction | null;

/**
 * The two things a housekeeping admin may do with a card: reopen a saved one, and open the second refill of a refilled one. Each asks
 * first (`confirm()`), works only while the phone is online (it does not wait on the phone: offline it says "Needs a connection"), and
 * calls the admin route with the version the screen holds. What the portal says back is shown as it comes.
 */
export function useAdminActions(): { busy: AdminBusy; ask: (action: AdminAction, view: CardView, date: string, opener?: OpenerRef) => void } {
  const client = useQueryClient();
  const [busy, setBusy] = useState<AdminBusy>(null);

  const ask = useCallback(
    (action: AdminAction, view: CardView, date: string, opener?: OpenerRef) => {
      requireOnline(
        () => {
          void (async () => {
            const words = ADMIN_ACTIONS[action];
            const yes = await confirm({ title: words.title, message: words.message, confirmLabel: words.confirmLabel, destructive: words.destructive, opener });
            if (!yes) return;
            setBusy(action);
            try {
              if (action === 'reopen') await adminClear(view.card.id, view.version, date);
              else await adminOpenSecond(view.card.id, view.version, date);
              toast({ message: words.done });
              // What the portal stored is on the board: read it again (the portal's notice does the same a moment later).
              await client.invalidateQueries({ queryKey: MINIBAR_ROOT, refetchType: 'active' });
            } catch (error) {
              toast({ message: errorSentence(error as Parameters<typeof errorSentence>[0]), tone: 'danger' });
              // The card changed since the board was read (409): read it again, so the sheet holds the card as it is and the next
              // try carries its version. The sheet covers the pull to refresh, so the admin could not do it alone.
              if (isApiError(error) && error.isConflict()) {
                await client.invalidateQueries({ queryKey: MINIBAR_ROOT, refetchType: 'active' });
              }
            } finally {
              setBusy(null);
            }
          })();
        },
        { toast },
      );
    },
    [client],
  );

  return { busy, ask };
}
