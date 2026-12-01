import { canonicalId, keys, type ModuleQueryKey } from '@/lib/query';

/**
 * Query keys of the Reviews module. Every key starts with `ta_mentions` (master plan section 9.4):
 *
 *   ['ta_mentions', 'log']                 the log form's answer: the month it starts on and the five newest batches
 *   ['ta_mentions', 'batches']             the batches, 20 a page (an infinite query)
 *   ['ta_mentions', 'batch', id]           one batch with its ranked entries
 *   ['ta_mentions', 'mine']                the signed-in person's mentions: months, history and the running total
 *   ['ta_mentions', 'current']             the running-period total alone, for the first paint of My mentions
 *
 * A batch id is a number in the key whatever the route gave (a change notice carries a number too), so one
 * invalidation reaches what the screen asked for.
 */
export const TA_MODULE = 'ta_mentions';
export const taKeys = keys(TA_MODULE);

/** The key of one batch. `'7'` and `7` give the same key. */
export function taBatchKey(id: string | number): ModuleQueryKey {
  return taKeys.custom('batch', canonicalId(id));
}

/** The root of every batch query: what a notice that names no batch makes stale. */
export function taBatchRoot(): readonly [string, 'batch'] {
  return [TA_MODULE, 'batch'] as const;
}

/** `['home', 'summary']`: the Home query, whose Reviews card and tile change with every batch (wave-A.md 2.5). */
export function homeSummaryKey(): readonly [string, string] {
  return ['home', 'summary'] as const;
}

/** `['feed', 'list']`: the Feed query. A new batch is a feed card and a delete takes that card away (wave-A.md 2.5). */
export function feedListKey(): readonly [string, string] {
  return ['feed', 'list'] as const;
}
