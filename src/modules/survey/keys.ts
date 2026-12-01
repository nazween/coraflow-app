import type { QueryKey } from '@tanstack/react-query';

import { canonicalId, keys, type DetailId, type ModuleQueryKey } from '@/lib/query';
import type { ChangeNotice } from '@/lib/modules';

import { cleanFilters, type ResultFilters } from './schemas';

/**
 * Query keys of the Surveys module. Every key starts with `survey` (master plan section 9.4):
 *
 *   ['survey', 'list']                          the rounds
 *   ['survey', 'detail', id]                    one round with its links and the filter choices
 *   ['survey', 'results', id, {filters}]        the averages of one round, one query per filter set
 *   ['survey', 'suggestions', id, {filters}]    the free-text answers of one round, one query per filter set
 *
 * The round id is always the number (`canonicalId`), so the id of a route and the id of a change notice give one key.
 */
export const surveyKeys = keys('survey');

export function roundKey(id: DetailId) {
  return surveyKeys.detail(id);
}

/** The key of the results for one filter set. `['survey', 'results', id]` is its prefix and matches every filter set. */
export function resultsKey(id: DetailId, filters: ResultFilters = {}): ModuleQueryKey {
  return surveyKeys.custom('results', canonicalId(id), cleanFilters(filters));
}

export function suggestionsKey(id: DetailId, filters: ResultFilters = {}): ModuleQueryKey {
  return surveyKeys.custom('suggestions', canonicalId(id), cleanFilters(filters));
}

/**
 * What a change notice makes stale (the manifest's `onNotice`).
 *
 * A "responded" notice (somebody answered on the public page; the portal sends at most one per round per ten minutes on
 * purpose) refreshes the round and its results, and nothing else. Every other notice (an HR write, from this phone or
 * another) also refreshes the list of rounds and the suggestions. A notice without an id stands for every round.
 * Only queries that are on screen are fetched again (`invalidateForNotice`), so nothing is downloaded for a closed screen.
 */
export function surveyNoticeKeys(notice: Pick<ChangeNotice, 'id' | 'action'>): QueryKey[] {
  const whole = notice.id === null || notice.id === undefined;
  const detail: QueryKey = whole ? surveyKeys.custom('detail') : roundKey(notice.id as DetailId);
  const results: QueryKey = whole ? surveyKeys.custom('results') : surveyKeys.custom('results', canonicalId(notice.id as DetailId));
  if (notice.action === 'responded') return [detail, results];
  const suggestions: QueryKey = whole
    ? surveyKeys.custom('suggestions')
    : surveyKeys.custom('suggestions', canonicalId(notice.id as DetailId));
  return [[...surveyKeys.list()], detail, results, suggestions];
}
