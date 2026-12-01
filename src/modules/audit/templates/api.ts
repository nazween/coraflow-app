/**
 * The reads and writes of the templates (task C-APP-AUD-04), on top of the gateway client of the core (../api, never edited here).
 *
 *   get_templates      read by the core's `fetchTemplates` (../core/data): the list needs nothing more than its rows
 *   get_template       one template with its sections and questions (AUD-12)
 *   save_template      one nested payload: the whole template (AUD-13). Needs `audit.templates`
 *   publish_template   {id, publish: 1 or 0} (AUD-14). Needs `audit.templates`
 *   delete_template    {id}: the website archives the template; it leaves every list (AUD-15). Needs `audit.templates`
 *
 * Every write is online only and is sent from the screen, not through the outbox: a template is edited on purpose, with the server's
 * answer in front of the person. A write that answers only "ok" gives `data: {}`.
 */
import type { ApiFetched } from '@/lib/query';

import { auditRead, auditWrite, type AuditMeta } from '../api';
import { toId } from '../schemas';
import { auditNoticeKeys } from '../keys';
import { parseTemplateDetail, type TemplateDetail } from './schemas';
import type { SaveTemplatePayload } from './builder/payload';

const UNREADABLE = "We couldn't read that answer. Try again.";

/** The query keys a change to one template makes stale: the core's rule for a notice of the audit module about a template. */
export function templateNotice(id: number) {
  return auditNoticeKeys({ module: 'audit', entity: 'template', id, action: 'updated', version: 0 });
}

function field(data: unknown, name: string): unknown {
  return typeof data === 'object' && data !== null ? (data as Record<string, unknown>)[name] : undefined;
}

/** One template with its sections and questions. A template that is not there is the server's 404 "Template not found". */
export async function fetchTemplate(id: number | string, signal: AbortSignal): Promise<ApiFetched<TemplateDetail, AuditMeta>> {
  const { data, meta } = await auditRead<unknown>('get_template', { id }, { signal });
  const template = parseTemplateDetail(field(data, 'template'));
  if (template === null || template.id !== toId(id)) throw new Error(UNREADABLE);
  return { data: template, meta };
}

/** Saves the whole template and answers its id: the one sent, or the one the server gave a new template. */
export async function saveTemplate(payload: SaveTemplatePayload, idempotencyKey?: string): Promise<number> {
  const { data } = await auditWrite<unknown>('save_template', payload, { idempotencyKey });
  const id = toId(field(data, 'id'));
  if (id === null) throw new Error(UNREADABLE);
  return id;
}

/** Publishes the template, or takes it back to a draft. */
export async function setTemplatePublished(id: number, published: boolean, idempotencyKey?: string): Promise<void> {
  await auditWrite('publish_template', { id, publish: published ? 1 : 0 }, { idempotencyKey });
}

/** Deletes the template: the website archives it, so it leaves every list and stays on the inspections that used it. */
export async function deleteTemplate(id: number, idempotencyKey?: string): Promise<void> {
  await auditWrite('delete_template', { id }, { idempotencyKey });
}
