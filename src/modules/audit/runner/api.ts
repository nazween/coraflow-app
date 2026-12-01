/**
 * The calls the runner and the report make on top of the gateway client of the core task (C-APP-AUD-01; imported, never edited).
 * Paths, field names and answer shapes are the website's (portal docs/coraflow-native/api-v1/audit.md and audit-files.md, and
 * the private methods of AuditController):
 *
 *   GET  /audit/inspections/{id}/access   {editable: bool}      may this person still change the inspection (AUD-03)
 *   read get_inspection {id}                                    the inspection with its sections, answers, photos, signatures
 *   read get_email_templates                                    the saved recipients, subject and text of a template's report
 *   read inspection_report_status {token}                       {state} the progress of a report sent by e-mail (AUD-90)
 *   write delete_inspection_photo {photo_id}                    online only (AUD-24)
 *   write save_annotated_photo {photo_id, image_data}           online only (AUD-25)
 *   write save_signature {inspection_id, signature_data, ...}   online only (AUD-26)
 *   write send_inspection_report {inspection_id, to, subject, message}   online only, behind confirm() (AUD-89)
 *   GET  /audit/inspections/{id}/pdf                            the website's PDF, a download (AUD-05)
 *
 * The answers, photos and Complete that may happen offline go through the outbox kinds of the core (`queue.ts`), not here.
 */
import { api } from '@/lib/api';
import type { ApiFetched, ModuleQueryKey } from '@/lib/query';

import { auditRead, auditWrite, type AuditMeta } from '../api';
import { auditKeys } from '../keys';
import { parseInspection, type Inspection } from '../schemas';
import {
  parseEmailTemplates,
  parseInspectionAccess,
  parseReportStatus,
  parseSentReport,
  type EmailTemplate,
  type InspectionAccess,
  type ReportStatus,
  type SentReport,
} from './schemas';

const UNREADABLE = "We couldn't read that inspection. Try again.";

/** Where the files task serves the three plain routes. */
export function accessPath(inspectionId: number): string {
  return `/audit/inspections/${String(inspectionId)}/access`;
}

/** The PDF of an inspection (a download, not JSON; the slowest call of the module). */
export function pdfPath(inspectionId: number): string {
  return `/audit/inspections/${String(inspectionId)}/pdf`;
}

/** The key of one inspection: the core's. The runner and the report share the cached, persisted copy. */
export function inspectionKey(inspectionId: number): ModuleQueryKey {
  return auditKeys.inspection(inspectionId);
}

/** The key of the access answer: the core's inspection key plus "access", so it sits next to the inspection (and is persisted with it). */
export function accessKey(inspectionId: number): ModuleQueryKey {
  return [...auditKeys.inspection(inspectionId), 'access'];
}

/**
 * Asks whether this person may still change the inspection: `GET /audit/inspections/{id}/access`. The website decides (in
 * progress; or the audit permission "all"; or the inspector or a completer within 120 minutes of the first completion), and this
 * only reads the answer. Null when the answer says nothing.
 */
export async function getInspectionAccess(inspectionId: number, signal?: AbortSignal): Promise<ApiFetched<InspectionAccess | null>> {
  const { data } = await api.get<unknown>(accessPath(inspectionId), { signal });
  return { data: parseInspectionAccess(data) };
}

/** True when the server said that the thing asked for does not exist (a 404, with or without the envelope's code). */
export function isNotFound(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as { status?: unknown; code?: unknown };
  return status === 404 || code === 'not_found';
}

/** `get_inspection`, checked with the core's schema. Rejects with a plain sentence when the answer is not an inspection. */
export async function fetchInspection(inspectionId: number, signal?: AbortSignal): Promise<ApiFetched<Inspection, AuditMeta>> {
  const { data, meta } = await auditRead<unknown>('get_inspection', { id: inspectionId }, { signal });
  const raw = typeof data === 'object' && data !== null ? (data as Record<string, unknown>).inspection : null;
  const inspection = parseInspection(raw);
  if (!inspection) throw new Error(UNREADABLE);
  return { data: inspection, meta };
}

/** Deletes a photo of an inspection. Online only. */
export async function deleteInspectionPhoto(photoId: number): Promise<void> {
  await auditWrite('delete_inspection_photo', { photo_id: photoId });
}

/**
 * Replaces a photo by the annotated picture (base64, no `data:` prefix, as the website sends it). Answers the new address of
 * the picture. Online only.
 */
export async function saveAnnotatedPhoto(photoId: number, imageData: string): Promise<string | null> {
  const { data } = await auditWrite<{ new_url?: unknown }>('save_annotated_photo', { photo_id: photoId, image_data: imageData });
  return typeof data?.new_url === 'string' && data.new_url !== '' ? data.new_url : null;
}

/** Stores a signature (a base64 PNG, with or without the `data:image/png;base64,` prefix). Answers its address. Online only. */
export async function saveSignature(
  inspectionId: number,
  signatureData: string,
  signer: { signer_name?: string; signer_role?: string } = {},
): Promise<string | null> {
  const { data } = await auditWrite<{ url?: unknown }>('save_signature', { inspection_id: inspectionId, signature_data: signatureData, ...signer });
  return typeof data?.url === 'string' && data.url !== '' ? data.url : null;
}

export interface SendReportInput {
  inspection_id: number;
  /** Comma separated addresses. */
  to: string;
  subject: string;
  message?: string;
}

/**
 * Sends the report by e-mail: the portal builds the PDF and sends it from its queue, and answers the token the progress is
 * read with. It is the one write whose effect leaves the portal: the screen asks first (confirm()) and passes one
 * Idempotency-Key for the attempt, reused when a lost answer is sent again. Online only.
 */
export async function sendInspectionReport(input: SendReportInput, idempotencyKey?: string): Promise<SentReport> {
  const { data } = await auditWrite<unknown>('send_inspection_report', input, idempotencyKey ? { idempotencyKey } : {});
  return parseSentReport(data);
}

/** The progress of a sent report, or null when the server knows nothing about the token. */
export async function fetchReportStatus(token: string, signal?: AbortSignal): Promise<ReportStatus | null> {
  const { data } = await auditRead<unknown>('inspection_report_status', { token }, { signal });
  return parseReportStatus(data);
}

/** The saved e-mail templates (what the website offers as recipients, subject and text). */
export async function fetchEmailTemplates(signal?: AbortSignal): Promise<ApiFetched<EmailTemplate[], AuditMeta>> {
  const { data, meta } = await auditRead<unknown>('get_email_templates', undefined, { signal });
  return { data: parseEmailTemplates(data), meta };
}
