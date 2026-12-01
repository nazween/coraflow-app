/**
 * Changes to the cached lists of part 2: what a decision leaves behind in them, and putting things back when the server refuses.
 *
 * A list is an infinite query (`{ pages: [{ data: ExitPass[], meta }], pageParams }`). Every function keeps that shape and the
 * age of the query, so a tap does not make a list look freshly fetched. Nothing here logs.
 */
import type { QueryClient, QueryKey } from '@tanstack/react-query';

import { capture as capturePassQueries, patchPass, restore as restorePassQueries, type Captured } from '../cache';
import type { ExitPass, PassCan } from '../types';
import { approvalsRoot, departuresKey, gateKey } from './keys';
import type { ApprovalFilters, GateDecision } from './types';

interface Page {
  data?: unknown;
  meta?: Record<string, unknown>;
}
interface Pages {
  pages: Page[];
  pageParams?: unknown[];
}

function isPages(data: unknown): data is Pages {
  return typeof data === 'object' && data !== null && Array.isArray((data as Pages).pages);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

const NO_CAN: PassCan = { edit: false, delete: false, approve: false, reject: false, security_approve: false, security_reject: false };

/** A cached query as it was: where a refused gate action puts it back. */
export interface SavedQuery {
  queryKey: QueryKey;
  data: unknown;
  updatedAt: number;
}

/** What a gate action changed in the cache: the lists and detail of part 1, and the gate and departures lists. */
export interface GateSnapshot {
  passes: Captured;
  gate: SavedQuery[];
}

function savedUnder(client: QueryClient, root: QueryKey): SavedQuery[] {
  return client
    .getQueryCache()
    .findAll({ queryKey: root })
    .filter((query) => query.state.data !== undefined)
    .map((query) => ({ queryKey: query.queryKey, data: query.state.data, updatedAt: query.state.dataUpdatedAt }));
}

function putBack(client: QueryClient, saved: readonly SavedQuery[]): void {
  for (const { queryKey, data, updatedAt } of saved) client.setQueryData(queryKey, data, { updatedAt });
}

/** Rewrites every cached list under `root`. `change` answers the new pages, or null to leave that list alone. */
function rewrite(client: QueryClient, root: QueryKey, change: (pages: Page[], queryKey: QueryKey) => Page[] | null): void {
  for (const query of client.getQueryCache().findAll({ queryKey: root })) {
    const data = query.state.data;
    if (!isPages(data)) continue;
    const pages = change(data.pages, query.queryKey);
    if (pages) client.setQueryData(query.queryKey, { ...data, pages }, { updatedAt: query.state.dataUpdatedAt });
  }
}

function rowsOf(page: Page): ExitPass[] {
  return Array.isArray(page?.data) ? (page.data as ExitPass[]) : [];
}

/** The `status` of an approvals list, read from its key. */
export function statusOfKey(queryKey: QueryKey): ApprovalFilters['status'] | undefined {
  const filters = queryKey[2];
  return isRecord(filters) && typeof filters.status === 'string' ? (filters.status as ApprovalFilters['status']) : undefined;
}

/**
 * The server has answered an approver's decision: the pass leaves every pending list and the pending count goes down by one. The
 * Approved and Rejected lists are asked again by the caller, which marks the module stale.
 */
export function dropFromApprovals(client: QueryClient, id: number): void {
  rewrite(client, approvalsRoot(), (pages, queryKey) => {
    const pending = statusOfKey(queryKey) === 'pending';
    let touched = false;
    const next = pages.map((page, index) => {
      if (!page || typeof page !== 'object') return page;
      let out = page;
      if (pending && rowsOf(page).some((row) => row.id === id)) {
        out = { ...out, data: rowsOf(page).filter((row) => row.id !== id) };
        touched = true;
      }
      // The first page's meta carries the unfiltered count; every list of the screen says the same number.
      const counts = index === 0 && isRecord(out.meta?.counts) ? (out.meta.counts as Record<string, unknown>) : null;
      if (counts && typeof counts.pending === 'number') {
        out = { ...out, meta: { ...out.meta, counts: { ...counts, pending: Math.max(0, counts.pending - 1) } } };
        touched = true;
      }
      return out;
    });
    return touched ? next : null;
  });
}

// ---------------------------------------------------------------------------------------------------------
// The gate
// ---------------------------------------------------------------------------------------------------------

/** What the pass looks like once the gate has acted: the last step of its route done or refused, and nothing left to do with it. */
function afterGate(pass: ExitPass, decision: GateDecision, reason: string | null): Partial<ExitPass> {
  const steps = pass.steps.map((step) =>
    step.key === 'security' ? { ...step, state: decision === 'cleared' ? ('done' as const) : ('rejected' as const) } : step,
  );
  return decision === 'cleared'
    ? { stage: 'cleared', can: { ...NO_CAN }, steps }
    : { stage: 'gate_rejected', can: { ...NO_CAN }, steps, reject_reason: reason, rejected_at_step: 'security' };
}

function adjustSummary(meta: Record<string, unknown> | undefined, decision: GateDecision, wasReady: boolean): Record<string, unknown> | undefined {
  const summary = meta?.summary;
  if (!meta || !isRecord(summary)) return meta;
  const number = (key: string) => (typeof summary[key] === 'number' ? (summary[key] as number) : 0);
  return {
    ...meta,
    summary: {
      ...summary,
      ready: wasReady ? Math.max(0, number('ready') - 1) : number('ready'),
      cleared: decision === 'cleared' ? number('cleared') + 1 : number('cleared'),
      stopped: decision === 'gate_rejected' ? number('stopped') + 1 : number('stopped'),
    },
  };
}

/**
 * Takes what a gate action will change, so that a refusal can put it back: the lists and the detail of part 1, the gate list and
 * today's departures.
 */
export function captureGate(client: QueryClient, id: number): GateSnapshot {
  return { passes: capturePassQueries(client, id), gate: [...savedUnder(client, gateKey()), ...savedUnder(client, departuresKey())] };
}

export function restoreGate(client: QueryClient, snapshot: GateSnapshot): void {
  restorePassQueries(client, snapshot.passes);
  putBack(client, snapshot.gate);
}

/**
 * Shows a gate action at once: the pass leaves the ready list, its row in today's departures says "Let through" (or "Stopped") and
 * the summary moves one pass, and the lists and detail of part 1 agree. It works on a phone with no connection: it only edits the
 * cache.
 */
export function applyGate(client: QueryClient, pass: ExitPass, decision: GateDecision, reason: string | null = null): void {
  const changes = afterGate(pass, decision, reason);
  patchPass(client, pass.id, changes);

  rewrite(client, gateKey(), (pages) => {
    if (!pages.some((page) => rowsOf(page).some((row) => row.id === pass.id))) return null;
    return pages.map((page) => (rowsOf(page).some((row) => row.id === pass.id) ? { ...page, data: rowsOf(page).filter((row) => row.id !== pass.id) } : page));
  });

  rewrite(client, departuresKey(), (pages) => {
    const listed = pages.some((page) => rowsOf(page).some((row) => row.id === pass.id));
    if (!listed) return null;
    const wasReady = pages.some((page) => rowsOf(page).some((row) => row.id === pass.id && row.stage === 'approved'));
    return pages.map((page, index) => {
      const rows = rowsOf(page);
      const patched = rows.some((row) => row.id === pass.id) ? rows.map((row) => (row.id === pass.id ? { ...row, ...changes } : row)) : rows;
      const meta = index === 0 ? adjustSummary(page.meta, decision, wasReady) : page.meta;
      return { ...page, data: patched, meta };
    });
  });
}
