/**
 * The typed calls of the Gate pass module (wave B, section 3.2). All paths are below `/api/v1`.
 *
 *   GET  /gate-passes?scope=all|mine&cursor=     one page of the list (`GatePassRow[]`, cursor-paged, newest first)
 *   GET  /gate-passes/approvals?cursor=          the passes that wait for this person (the To approve tab)
 *   GET  /gate-passes/counts                     {approvals_pending}
 *   GET  /gate-passes/units?q=                   unit suggestions (`string[]`)
 *   GET  /gate-passes/{id}                       one pass in full
 *   GET  /gate-passes/{id}/qr-links              {receiver, items_received}: the two public form links
 *   GET  /gate-passes/{id}/pdf                   the PDF (`downloadAndShare`)
 *   POST /gate-passes                            a new pass          (outbox kind `create`)
 *   POST /gate-passes/{id}/approve {remarks?}    approve the step    (outbox kind `approve`)
 *   POST /gate-passes/{id}/reject {reason}       reject the pass     (outbox kind `reject`)
 *
 * The three writes are queued by the screens (they need the outbox, the Undo and the optimistic change); this file only
 * names their paths and bodies. Nothing here logs a supplier, an item or a link.
 */
import { api } from '@/lib/api';
import type { CursorPageMeta } from '@/lib/query';

import type { ListScope } from './keys';
import {
  parseApprovalsPending,
  parseGatePass,
  parseGatePassRows,
  parseQrLinks,
  parseUnits,
  type GatePass,
  type GatePassRow,
  type QrLinks,
} from './schemas';

/** How many passes one page holds. */
export const PAGE_SIZE = 25;

const BASE = '/gate-passes';

/** A route id as a path part. It comes from the route, so it is encoded: a crafted link cannot reach another path. */
function part(id: number | string): string {
  return encodeURIComponent(String(id));
}

export const CREATE_PATH = BASE;

export function passPath(id: number | string): string {
  return `${BASE}/${part(id)}`;
}

export function approvePath(id: number | string): string {
  return `${passPath(id)}/approve`;
}

export function rejectPath(id: number | string): string {
  return `${passPath(id)}/reject`;
}

/** The path of a pass's PDF, for `downloadAndShare`. It starts with a slash, so it is taken relative to the API base. */
export function pdfPath(id: number | string): string {
  return `${passPath(id)}/pdf`;
}

/** The file name the share sheet shows: `GatePass-GP-0012.pdf`, the name the server gives it too. */
export function pdfFileName(number: string): string {
  const clean = number.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return `GatePass-${clean === '' ? 'pass' : clean}.pdf`;
}

/** GET /gate-passes or /gate-passes/approvals: one cursor page of rows. */
export async function fetchPassPage(
  scope: ListScope,
  cursor: string | undefined,
  signal?: AbortSignal,
): Promise<{ data: GatePassRow[]; meta: CursorPageMeta }> {
  const path = scope === 'approvals' ? `${BASE}/approvals` : BASE;
  const query = scope === 'approvals' ? { cursor, limit: PAGE_SIZE } : { scope, cursor, limit: PAGE_SIZE };
  const { data, meta } = await api.get<unknown, CursorPageMeta>(path, { query, signal });
  return { data: parseGatePassRows(data), meta };
}

/** GET /gate-passes/{id}. */
export async function fetchPass(id: number | string, signal?: AbortSignal): Promise<GatePass> {
  const { data } = await api.get<unknown>(passPath(id), { signal });
  return parseGatePass(data);
}

/** GET /gate-passes/counts: how many passes wait for this person (the number on the To approve tab). */
export async function fetchApprovalsPending(signal?: AbortSignal): Promise<number> {
  const { data } = await api.get<unknown>(`${BASE}/counts`, { signal });
  return parseApprovalsPending(data);
}

/** GET /gate-passes/units?q=. An empty text asks for the default list. */
export async function fetchUnits(q: string, signal?: AbortSignal): Promise<string[]> {
  const query = q.trim() === '' ? undefined : { q: q.trim() };
  const { data } = await api.get<unknown>(`${BASE}/units`, { query, signal });
  return parseUnits(data);
}

/** GET /gate-passes/{id}/qr-links. The answer holds capability URLs: it is never cached on disk (`persist: false`). */
export async function fetchQrLinks(id: number | string, signal?: AbortSignal): Promise<QrLinks> {
  const { data } = await api.get<unknown>(`${passPath(id)}/qr-links`, { signal });
  return parseQrLinks(data);
}
