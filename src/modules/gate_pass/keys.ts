import { canonicalId, keys, type DetailId, type ModuleQueryKey } from '@/lib/query';

/**
 * Query keys of the Gate pass module. Every key starts with `gate_pass` (master plan section 9.4):
 *   ['gate_pass', 'list', {scope}]        a list: `all`, `mine`, or `approvals` (the To approve tab and the Inbox section)
 *   ['gate_pass', 'detail', id]           one pass
 *   ['gate_pass', 'counts']               {approvals_pending}, the number on the To approve tab
 *   ['gate_pass', 'units', q]             the unit suggestions of the item sheet
 *   ['gate_pass', 'qr-links', id]         the two public form links of a pass (a capability URL: never written to disk)
 */
export const gatePassKeys = keys('gate_pass');

export const GATE_PASS_MODULE = 'gate_pass';

/** Which list a screen reads. `approvals` is `GET /gate-passes/approvals`; the other two are `GET /gate-passes?scope=`. */
export type ListScope = 'all' | 'mine' | 'approvals';

/** The key of one list. The scope is the only filter, so a refresh of `['gate_pass', 'list']` reaches all three. */
export function gatePassListKey(scope: ListScope): ModuleQueryKey {
  return gatePassKeys.list({ scope });
}

/** The root of every list, to patch or refresh all of them. */
export function gatePassListRoot(): ModuleQueryKey {
  return gatePassKeys.list();
}

/** The unit suggestions for what was typed (an empty text is the default list). */
export function gatePassUnitsKey(q: string): ModuleQueryKey {
  return gatePassKeys.custom('units', q.trim().toLowerCase());
}

/** The two public form links of one pass. */
export function gatePassQrKey(id: DetailId): ModuleQueryKey {
  return gatePassKeys.custom('qr-links', canonicalId(id));
}

/** The root of every qr-links query (a notice without an id). */
export function gatePassQrRoot(): ModuleQueryKey {
  return gatePassKeys.custom('qr-links');
}

/** The root of every detail query. */
export function gatePassDetailRoot(): ModuleQueryKey {
  return gatePassKeys.custom('detail');
}
