/**
 * The calls and fixed names of the Admin Home extras (task A-APP-11). The Home module's own calls are in `../api.ts`; these are
 * the two it does not have:
 *
 *   getHomeCard(id)          GET /home/cards/{id}      one card again (the retry of a card that came back in state "error")
 *   PUT /me/quick-actions    {order}                   the saved order of the tiles; it is queued, never sent from here (see
 *                                                      quickActions.ts)
 *
 * Nothing here logs an answer.
 */
import { z } from 'zod';

import { api } from '@/lib/api';

import { parseHomeCard } from '../schemas';
import type { HomeCard } from '../types';

/** The outbox kind of a change of the tile order, declared in the manifest as `outbox.reorder`. */
export const REORDER_KIND = 'reorder';

/** Where the order is saved (wave A plan 3.1). The answer is `{order}`: the server's normalised list. */
export const QUICK_ACTIONS_PATH = '/me/quick-actions';

/** GET /home/cards/{id}: the card in the shape of an item of the cards grid. A card that fails to compute still answers 200 with `state: "error"`. */
export async function getHomeCard(id: string, signal?: AbortSignal): Promise<HomeCard> {
  const { data } = await api.get<unknown>(`/home/cards/${encodeURIComponent(id)}`, { signal });
  return parseHomeCard(data);
}

const orderAnswerSchema = z.object({ order: z.array(z.string()) });

/** The `order` of the answer of PUT /me/quick-actions, or null when the answer is not that. */
export function parseOrderAnswer(data: unknown): string[] | null {
  const parsed = orderAnswerSchema.safeParse(data);
  return parsed.success ? parsed.data.order : null;
}
