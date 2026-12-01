/**
 * Stand-in answers for the schedule, asset and training actions the core stand-in does not implement
 * (task C-APP-AUD-06). Tests only. Registers nothing of its own: the core route is first and wins,
 * so these live on `portal.overrides`.
 *
 * Day of week `0` (Sunday) is stored as 0. The legacy PHP writer treats 0 as empty; this stand-in does not.
 */
import { notFound, ok, type FakeReply, type FakeRequest } from '@/testing';

import { TEST_META, type Row } from '../../core/testing/fixtures';
import { readInput, type AuditPortal } from '../../core/testing/portal';

export interface ManageState {
  schedules: Row[];
  assets: Row[];
  programs: Row[];
  sessions: Row[];
  attendance: Row[];
  nextId: number;
  /** When set, that action answers this and changes nothing. */
  refuse: Record<string, FakeReply>;
  log: Row[];
}

const NOW = '2026-11-26 09:00:00';

function number(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

function idOf(value: unknown): number | null {
  const parsed = number(value);
  return parsed !== null && Number.isInteger(parsed) && parsed >= 1 ? parsed : null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value);
}

function bodyOf(request: FakeRequest): Row {
  return typeof request.body === 'object' && request.body !== null ? (request.body as Row) : {};
}

function labelOf(rows: readonly Row[], id: unknown): string | null {
  const found = rows.find((row) => row.id === number(id));
  if (!found || found.name === null || found.name === undefined || found.name === '') return null;
  return String(found.name);
}

function personName(portal: AuditPortal, id: unknown): string | null {
  return labelOf(portal.users, id) ?? labelOf(portal.employees, id);
}

function clockOf(value: unknown): string {
  const match = /^(\d{2}:\d{2})/.exec(text(value));
  return match ? match[1] : '09:00';
}

function flag(value: unknown): number {
  return value === 1 || value === true || value === '1' || value === 'true' ? 1 : 0;
}

function byText(rows: readonly Row[], key: string): Row[] {
  return [...rows].sort((a, b) => String(a[key] ?? '').localeCompare(String(b[key] ?? '')));
}

/** Answers the manage reads and writes on the core stand-in. */
export function installManage(portal: AuditPortal, seed: Partial<ManageState> = {}): ManageState {
  const state: ManageState = {
    schedules: seed.schedules ?? [],
    assets: seed.assets ?? [],
    programs: seed.programs ?? [],
    sessions: seed.sessions ?? [],
    attendance: seed.attendance ?? [],
    nextId: seed.nextId ?? 50,
    refuse: seed.refuse ?? {},
    log: [],
  };

  const refused = (action: string): FakeReply | null => state.refuse[action] ?? null;
  const note = (action: string, body: Row) => {
    state.log.push({ action, body: { ...body } });
  };

  const schedules = (): Row[] =>
    byText(state.schedules, 'next_due').map((row) => ({
      ...row,
      template_name: labelOf(portal.templates, row.template_id),
      assigned_name: personName(portal, row.assigned_to),
      location_name: labelOf(portal.locations, row.location_id),
    }));

  const assets = (input: Record<string, unknown>): Row[] => {
    const search = text(input.search).trim().toLowerCase();
    const category = text(input.category);
    const locationId = input.location_id === undefined ? null : number(input.location_id);
    return byText(
      state.assets.filter((row) => {
        if (row.status === 'retired') return false;
        if (search !== '' && !text(row.name).toLowerCase().includes(search)) return false;
        if (category !== '' && row.category !== category) return false;
        if (locationId !== null && number(row.location_id) !== locationId) return false;
        return true;
      }),
      'name',
    ).map((row) => ({ ...row, location_name: labelOf(portal.locations, row.location_id) }));
  };

  const programs = (): Row[] =>
    byText(state.programs, 'name').map((row) => ({
      ...row,
      session_count: state.sessions.filter((session) => session.program_id === row.id).length,
    }));

  const sessions = (): Row[] =>
    [...state.sessions]
      .sort((a, b) => String(a.scheduled_date ?? '9999').localeCompare(String(b.scheduled_date ?? '9999')) || Number(a.id) - Number(b.id))
      .map((row) => ({ ...row, program_name: labelOf(state.programs, row.program_id) }));

  const attendance = (input: Record<string, unknown>): Row[] => {
    const sessionId = number(input.session_id);
    return state.attendance
      .filter((row) => number(row.session_id) === sessionId)
      .map((row) => ({ ...row, user_name: text(row.user_name) !== '' ? row.user_name : personName(portal, row.user_id) }));
  };

  const certifications = (): Row[] => {
    const rows = state.attendance
      .filter((row) => row.status === 'attended')
      .map((row): Row => {
        const session = state.sessions.find((item) => item.id === number(row.session_id));
        return {
          ...row,
          program_name: session ? labelOf(state.programs, session.program_id) : null,
          user_name: text(row.user_name) !== '' ? row.user_name : personName(portal, row.user_id),
        };
      });
    rows.sort((a, b) => {
      const left = a.certified_until;
      const right = b.certified_until;
      const leftEmpty = left === null || left === undefined || left === '';
      const rightEmpty = right === null || right === undefined || right === '';
      if (leftEmpty && rightEmpty) return 0;
      if (leftEmpty) return 1;
      if (rightEmpty) return -1;
      return String(left).localeCompare(String(right));
    });
    return rows;
  };

  const takeId = (): number => {
    const id = state.nextId;
    state.nextId += 1;
    return id;
  };

  portal.overrides['read:get_schedules'] = () => refused('get_schedules') ?? ok({ schedules: schedules() }, TEST_META);
  portal.overrides['read:get_assets'] = (request) => refused('get_assets') ?? ok({ assets: assets(readInput(request)) }, TEST_META);
  portal.overrides['read:get_programs'] = () => refused('get_programs') ?? ok({ programs: programs() }, TEST_META);
  portal.overrides['read:get_sessions'] = () => refused('get_sessions') ?? ok({ sessions: sessions() }, TEST_META);
  portal.overrides['read:get_session_attendance'] = (request) => refused('get_session_attendance') ?? ok({ attendance: attendance(readInput(request)) }, TEST_META);
  portal.overrides['read:get_certifications'] = () => refused('get_certifications') ?? ok({ certifications: certifications() }, TEST_META);

  portal.overrides['write:save_schedule'] = (request) => {
    const body = bodyOf(request);
    const blocked = refused('save_schedule');
    if (blocked) return blocked;
    note('save_schedule', body);
    const existing = idOf(body.id);
    let row = existing === null ? undefined : state.schedules.find((item) => item.id === existing);
    if (existing !== null && row === undefined) return notFound('Schedule not found');
    if (row === undefined) {
      row = { id: takeId(), created_at: NOW };
      state.schedules.push(row);
    }
    const time = text(body.time_of_day) || '09:00';
    Object.assign(row, {
      template_id: idOf(body.template_id),
      title: text(body.title),
      frequency: text(body.frequency) || 'daily',
      day_of_week: number(body.day_of_week),
      day_of_month: number(body.day_of_month),
      time_of_day: time,
      assigned_to: idOf(body.assigned_to),
      location_id: idOf(body.location_id),
      is_active: flag(body.is_active),
      next_due: `2026-11-27 ${clockOf(time)}:00`,
    });
    return ok({ id: row.id }, TEST_META);
  };

  portal.overrides['write:delete_schedule'] = (request) => {
    const body = bodyOf(request);
    const blocked = refused('delete_schedule');
    if (blocked) return blocked;
    note('delete_schedule', body);
    const id = idOf(body.id);
    state.schedules = state.schedules.filter((row) => row.id !== id);
    return ok({}, TEST_META);
  };

  portal.overrides['write:save_asset'] = (request) => {
    const body = bodyOf(request);
    const blocked = refused('save_asset');
    if (blocked) return blocked;
    note('save_asset', body);
    const existing = idOf(body.id);
    let row = existing === null ? undefined : state.assets.find((item) => item.id === existing);
    if (existing !== null && row === undefined) return notFound('Asset not found');
    if (row === undefined) {
      row = { id: takeId(), created_at: NOW };
      state.assets.push(row);
    }
    Object.assign(row, {
      name: text(body.name),
      category: text(body.category) || 'other',
      location_id: idOf(body.location_id),
      serial_number: text(body.serial_number) === '' ? null : text(body.serial_number),
      status: text(body.status) || 'active',
      next_inspection_due: body.next_inspection_due === null || text(body.next_inspection_due) === '' ? null : text(body.next_inspection_due),
      notes: text(body.notes) === '' ? null : text(body.notes),
    });
    return ok({ id: row.id }, TEST_META);
  };

  portal.overrides['write:delete_asset'] = (request) => {
    const body = bodyOf(request);
    const blocked = refused('delete_asset');
    if (blocked) return blocked;
    note('delete_asset', body);
    const row = state.assets.find((item) => item.id === idOf(body.id));
    if (row !== undefined) row.status = 'retired';
    return ok({}, TEST_META);
  };

  portal.overrides['write:save_program'] = (request) => {
    const body = bodyOf(request);
    const blocked = refused('save_program');
    if (blocked) return blocked;
    note('save_program', body);
    const existing = idOf(body.id);
    let row = existing === null ? undefined : state.programs.find((item) => item.id === existing);
    if (existing !== null && row === undefined) return notFound('Programme not found');
    if (row === undefined) {
      row = { id: takeId(), created_at: NOW, created_by: 1 };
      state.programs.push(row);
    }
    Object.assign(row, {
      name: text(body.name),
      description: text(body.description) === '' ? null : text(body.description),
      category: text(body.category) || 'Other',
      duration_hours: number(body.duration_hours),
      is_mandatory: flag(body.is_mandatory),
    });
    return ok({ id: row.id }, TEST_META);
  };

  portal.overrides['write:delete_program'] = (request) => {
    const body = bodyOf(request);
    const blocked = refused('delete_program');
    if (blocked) return blocked;
    note('delete_program', body);
    const id = idOf(body.id);
    const sessionIds = new Set(state.sessions.filter((row) => row.program_id === id).map((row) => row.id));
    state.sessions = state.sessions.filter((row) => row.program_id !== id);
    state.attendance = state.attendance.filter((row) => !sessionIds.has(row.session_id));
    state.programs = state.programs.filter((row) => row.id !== id);
    return ok({}, TEST_META);
  };

  portal.overrides['write:save_session'] = (request) => {
    const body = bodyOf(request);
    const blocked = refused('save_session');
    if (blocked) return blocked;
    note('save_session', body);
    const existing = idOf(body.id);
    let row = existing === null ? undefined : state.sessions.find((item) => item.id === existing);
    if (existing !== null && row === undefined) return notFound('Session not found');
    if (row === undefined) {
      row = { id: takeId(), created_at: NOW, status: 'scheduled' };
      state.sessions.push(row);
    }
    Object.assign(row, {
      program_id: idOf(body.program_id),
      instructor: text(body.instructor) === '' ? null : text(body.instructor),
      scheduled_date: body.scheduled_date === null || text(body.scheduled_date) === '' ? null : text(body.scheduled_date),
      location: text(body.location) === '' ? null : text(body.location),
      notes: text(body.notes) === '' ? null : text(body.notes),
    });
    return ok({ id: row.id }, TEST_META);
  };

  portal.overrides['write:save_attendance'] = (request) => {
    const body = bodyOf(request);
    const blocked = refused('save_attendance');
    if (blocked) return blocked;
    note('save_attendance', body);
    const sessionId = idOf(body.session_id);
    const userId = idOf(body.user_id);
    let row = state.attendance.find((item) => number(item.session_id) === sessionId && number(item.user_id) === userId);
    if (row === undefined) {
      row = { id: takeId(), session_id: sessionId, user_id: userId };
      state.attendance.push(row);
    }
    Object.assign(row, {
      status: text(body.status) || 'attended',
      score: number(body.score),
      certified_until: body.certified_until === null || text(body.certified_until) === '' ? null : text(body.certified_until),
      created_at: NOW,
      user_name: text(row.user_name) !== '' ? row.user_name : personName(portal, userId),
    });
    return ok({}, TEST_META);
  };

  return state;
}
