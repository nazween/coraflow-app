/**
 * Card retry (wave A plan 3.1): a card that came back in state "error" is pressed, and that one card is asked for again
 * (GET /home/cards/{id}) without reloading the screen.
 *
 *  - While the call runs the card shows its loading look. That is written into the cached summary like the answer is, so the
 *    screen needs no state of its own, and it is taken back if the call fails. The loading card carries no route, so the grids
 *    draw it as a busy card that cannot be pressed: a second tap neither asks again nor opens the card's module.
 *  - The server never sends a card in state "loading", so a cached one with no call on its way is a retry the app was closed
 *    in the middle of (the summary is saved to disk). `settleInterruptedRetries` turns those back into "error" cards, which can
 *    be retried; the answer brings the route back.
 *  - The answer replaces the card in place, wherever it is (the cards grid or the proposed group), in the cache entry of the
 *    layout that is on screen. The rest of the entry, and its age, are left alone.
 *  - A second failure keeps the error state and says so in a toast. A failure is the call failing, or the server answering that
 *    the card could not be worked out again (a 200 with `state: "error"`).
 *  - Offline it does not start: "Needs a connection".
 *
 * Nothing here logs an answer.
 */
import type { QueryClient } from '@tanstack/react-query';

import type { ApiMeta } from '@/lib/api';
import { NEEDS_CONNECTION_MESSAGE, getNetMonitor } from '@/lib/net';
import type { ApiPage } from '@/lib/query';
import { errorSentence, toast, type ErrorLike } from '@/ui';

import { HOME_SUMMARY_ROOT, homeSummaryKey } from '../keys';
import type { HomeCard, HomeData } from '../types';
import { getHomeCard } from './api';

type Summary = ApiPage<HomeData, ApiMeta>;
type Group = 'cards' | 'proposed';

/** Cards being asked for again, by cache entry and card, so a second press of the same card does nothing. */
const inFlight = new Set<string>();

/** The cards of the cache entry for `profile`, with the group each one is in. */
function find(summary: Summary | undefined, id: string): { card: HomeCard; group: Group } | null {
  if (!summary) return null;
  for (const group of ['cards', 'proposed'] as const) {
    const card = summary.data[group].items.find((candidate) => candidate.id === id);
    if (card) return { card, group };
  }
  return null;
}

/** Puts `card` in the place of the card with its id. The entry keeps its age: one card did not make the screen fresh. */
function put(client: QueryClient, profile: string | undefined, card: HomeCard, only?: (current: HomeCard) => boolean): void {
  const key = homeSummaryKey(profile);
  const summary = client.getQueryData<Summary>(key);
  const found = find(summary, card.id);
  if (!summary || !found || (only && !only(found.card))) return;
  const items = summary.data[found.group].items.map((candidate) => (candidate.id === card.id ? card : candidate));
  const next: Summary = { ...summary, data: { ...summary.data, [found.group]: { ...summary.data[found.group], items } } };
  client.setQueryData(key, next, { updatedAt: client.getQueryState(key)?.dataUpdatedAt });
}

/** The sentence for a card that still will not load. */
export function stillFailingMessage(label: string): string {
  return `Couldn't load ${label}. Try again in a moment.`;
}

/**
 * Asks for one card again and puts the answer in the cached summary of `profile` (undefined: the person's own layout).
 * Never rejects. Does nothing for a card that is not in that entry, or one that is already being asked for.
 */
export async function retryCard(client: QueryClient, profile: string | undefined, id: string): Promise<void> {
  const before = find(client.getQueryData<Summary>(homeSummaryKey(profile)), id);
  if (!before) return;

  const flight = `${homeSummaryKey(profile).join('/')}#${id}`;
  if (inFlight.has(flight)) return;
  if (!getNetMonitor().isOnline()) {
    toast({ message: NEEDS_CONNECTION_MESSAGE, tone: 'info' });
    return;
  }

  inFlight.add(flight);
  // No route while loading: the grids then draw the card as busy and not pressable (`back()` or the answer brings it back).
  const loading: HomeCard = { ...before.card, state: 'loading', route: null };
  put(client, profile, loading);
  // What the card goes back to when this fails. A newer answer for the card (a refresh of the whole screen) is never undone.
  const back = () => put(client, profile, before.card, (current) => current.state === 'loading');
  try {
    const fresh = await getHomeCard(id);
    if (fresh.state === 'error') {
      back();
      toast({ message: stillFailingMessage(before.card.label), tone: 'danger' });
    } else {
      put(client, profile, fresh);
    }
  } catch (error) {
    back();
    toast({ message: errorSentence(error as ErrorLike), tone: 'danger' });
  } finally {
    inFlight.delete(flight);
  }
}

/**
 * Turns every cached card in state "loading" that has no call on its way back into an "error" card: a retry the app was closed in
 * the middle of, restored from disk. The Home tab calls it once the saved cache has been restored. Entries keep their age.
 */
export function settleInterruptedRetries(client: QueryClient): void {
  for (const query of client.getQueryCache().findAll({ queryKey: [...HOME_SUMMARY_ROOT] })) {
    const summary = query.state.data as Summary | undefined;
    if (!summary?.data) continue;
    const flightOf = (id: string) => `${query.queryKey.join('/')}#${id}`;
    const stuck = (card: HomeCard) => card.state === 'loading' && !inFlight.has(flightOf(card.id));
    let changed = false;
    const settle = (items: HomeCard[] | undefined) =>
      (items ?? []).map((card) => {
        if (!stuck(card)) return card;
        changed = true;
        return { ...card, state: 'error' as const, value: null };
      });
    const cards = settle(summary.data.cards?.items);
    const proposed = settle(summary.data.proposed?.items);
    if (!changed) continue;
    const next: Summary = {
      ...summary,
      data: { ...summary.data, cards: { ...summary.data.cards, items: cards }, proposed: { ...summary.data.proposed, items: proposed } },
    };
    client.setQueryData(query.queryKey, next, { updatedAt: query.state.dataUpdatedAt });
  }
}

/** Forgets the cards that are being asked for. For tests (each call removes its own mark when it ends). */
export function resetCardRetry(): void {
  inFlight.clear();
}
