/**
 * The query keys this task adds to the core's (task C-APP-AUD-03). They start with the core's roots, so a change notice of the module
 * reaches them through `auditNoticeKeys` (`../keys`); nothing here is a root of its own.
 *
 *   ['audit', 'investigations', status]      the investigations with one status, which the phone filters (the server takes none)
 *   ['audit', 'issues', { status, category }]   the issues list under its filters (the filters are always there, see `issueList`)
 *   ['audit', 'issues', 'choices']           every issue, for the Linked issue step of the investigation form
 *   ['audit', <record>, id, 'history']       the activity log rows about one record (its history), under the record's own key
 */
import { keys, type ModuleQueryKey } from '@/lib/query';

import { auditKeys } from '../keys';

import type { InvestigationStatusFilter, WorkKind } from './format';
import type { IssueFilters } from './api';

const base = keys('audit');

/** The core's key of one record, by kind. */
const RECORD: Record<WorkKind, (id: number) => ModuleQueryKey> = {
  action: auditKeys.action,
  issue: auditKeys.issue,
  investigation: auditKeys.investigation,
};

export const workKeys = {
  investigationsBy: (status: InvestigationStatusFilter): ModuleQueryKey => base.custom('investigations', status),

  /**
   * The key of the issues list. The filters are part of it always, also when they are "all": the core's `auditKeys.issues()` drops
   * filters that mean "no filter", and without them the list would sit on the bare family key `['audit', 'issues']`, which any other
   * reader of the issues may use with another shape of answer (the list keeps pages, `issueChoices` keeps one page). Two queries must
   * never share a key with different data.
   */
  issueList: (filters: IssueFilters): ModuleQueryKey => auditKeys.issues({ status: filters.status, category: filters.category }),

  /** Every issue, for the Linked issue step of the investigation form. Not the list's key: see `issueList`. */
  issueChoices: (): ModuleQueryKey => base.custom('issues', 'choices'),

  /**
   * The activity log rows about one record. The key sits under the record's own key (as the runner keeps its access answer under an
   * inspection), so a notice about that record, or about its whole family, makes the history stale and nothing else does: under the
   * activity family every notice of the module would read the log again for an open action.
   */
  history: (kind: WorkKind, id: number): ModuleQueryKey => base.custom(...RECORD[kind](id).slice(1), 'history'),
};
