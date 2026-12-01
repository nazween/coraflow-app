/**
 * Reads and writes for schedules, assets and training (task C-APP-AUD-06), on the core gateway client.
 * All of them are online only. Upcoming inspections stay on the audit home (`get_upcoming_inspections`).
 */
import type { ApiFetched } from '@/lib/query';

import { auditRead, auditWrite, type AuditMeta } from '../api';

import {
  assetPayload,
  attendancePayload,
  parseAssets,
  parseAttendance,
  parseCertifications,
  parsePrograms,
  parseSchedules,
  parseSessions,
  programPayload,
  schedulePayload,
  sessionPayload,
  type Asset,
  type AssetFormValues,
  type Attendance,
  type AttendanceSave,
  type Certification,
  type Program,
  type ProgramFormValues,
  type Schedule,
  type ScheduleFormValues,
  type Session,
  type SessionFormValues,
} from './schemas';

const UNREADABLE = "We couldn't read that answer. Try again.";

function field(data: unknown, name: string): unknown {
  return typeof data === 'object' && data !== null ? (data as Record<string, unknown>)[name] : undefined;
}

function listIn(data: unknown, name: string): unknown {
  const rows = field(data, name);
  if (!Array.isArray(rows)) throw new Error(UNREADABLE);
  return rows;
}

function idOf(data: unknown): number {
  const id = field(data, 'id');
  const parsed = typeof id === 'number' ? id : typeof id === 'string' ? Number(id) : NaN;
  if (!Number.isInteger(parsed) || parsed < 1) throw new Error(UNREADABLE);
  return parsed;
}

export interface AssetFilters {
  search?: string;
  category?: string;
  locationId?: number;
}

export async function fetchSchedules(signal: AbortSignal): Promise<ApiFetched<Schedule[], AuditMeta>> {
  const { data, meta } = await auditRead<unknown>('get_schedules', undefined, { signal });
  return { data: parseSchedules(listIn(data, 'schedules')), meta };
}

export async function saveSchedule(values: ScheduleFormValues, id: number | undefined, idempotencyKey?: string): Promise<number> {
  const { data } = await auditWrite<unknown>('save_schedule', schedulePayload(values, id), { idempotencyKey });
  return idOf(data);
}

export async function deleteSchedule(id: number, idempotencyKey?: string): Promise<void> {
  await auditWrite('delete_schedule', { id }, { idempotencyKey });
}

export async function fetchAssets(filters: AssetFilters, signal: AbortSignal): Promise<ApiFetched<Asset[], AuditMeta>> {
  const { data, meta } = await auditRead<unknown>(
    'get_assets',
    {
      search: filters.search,
      category: filters.category,
      location_id: filters.locationId,
    },
    { signal },
  );
  return { data: parseAssets(listIn(data, 'assets')), meta };
}

export async function saveAsset(values: AssetFormValues, id: number | undefined, idempotencyKey?: string): Promise<number> {
  const { data } = await auditWrite<unknown>('save_asset', assetPayload(values, id), { idempotencyKey });
  return idOf(data);
}

export async function deleteAsset(id: number, idempotencyKey?: string): Promise<void> {
  await auditWrite('delete_asset', { id }, { idempotencyKey });
}

export async function fetchPrograms(signal: AbortSignal): Promise<ApiFetched<Program[], AuditMeta>> {
  const { data, meta } = await auditRead<unknown>('get_programs', undefined, { signal });
  return { data: parsePrograms(listIn(data, 'programs')), meta };
}

export async function saveProgram(values: ProgramFormValues, id: number | undefined, idempotencyKey?: string): Promise<number> {
  const { data } = await auditWrite<unknown>('save_program', programPayload(values, id), { idempotencyKey });
  return idOf(data);
}

export async function deleteProgram(id: number, idempotencyKey?: string): Promise<void> {
  await auditWrite('delete_program', { id }, { idempotencyKey });
}

export async function fetchSessions(signal: AbortSignal): Promise<ApiFetched<Session[], AuditMeta>> {
  const { data, meta } = await auditRead<unknown>('get_sessions', undefined, { signal });
  return { data: parseSessions(listIn(data, 'sessions')), meta };
}

export async function saveSession(values: SessionFormValues, id: number | undefined, idempotencyKey?: string): Promise<number> {
  const { data } = await auditWrite<unknown>('save_session', sessionPayload(values, id), { idempotencyKey });
  return idOf(data);
}

export async function fetchAttendance(sessionId: number, signal: AbortSignal): Promise<ApiFetched<Attendance[], AuditMeta>> {
  const { data, meta } = await auditRead<unknown>('get_session_attendance', { session_id: sessionId }, { signal });
  return { data: parseAttendance(listIn(data, 'attendance')), meta };
}

/** One person. The screen calls this once per person it is saving. */
export async function saveAttendance(mark: AttendanceSave, idempotencyKey?: string): Promise<void> {
  await auditWrite('save_attendance', attendancePayload(mark), { idempotencyKey });
}

export async function fetchCertifications(signal: AbortSignal): Promise<ApiFetched<Certification[], AuditMeta>> {
  const { data, meta } = await auditRead<unknown>('get_certifications', undefined, { signal });
  return { data: parseCertifications(listIn(data, 'certifications')), meta };
}
