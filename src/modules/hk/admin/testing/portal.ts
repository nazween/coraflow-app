/**
 * A stand-in for the portal's housekeeping admin endpoints (`api-v1/hk-admin.md`), for the tests of this module. Tests only: the app never
 * imports this file.
 *
 * It keeps the rules a test can notice: a reminder save is refused (422, `fields["user_ids.<n>"]`) for every recipient who is not one of the
 * card's pickable people and nothing is saved then; a reset needs a reason of 3 to 200 characters and an Idempotency-Key; an editor answer
 * carries what was saved; and a visit that does not exist is 404. A test changes `portal` before or between renders, or registers its own
 * route of the same pattern after this one to replace an answer, and reads what really ran from the fake server's log.
 */
import { notFound, ok, validationFailed, type FakeReply, type FakeServer } from '@/testing';

import { DAY, PEOPLE, attendantsJson, dashboardJson, editorJson, gatewayJson, housekeepingReportJson, logStatusJson, minibarReportJson, rolloverCard, roomsBoardJson, summary, type Raw } from './fixtures';

export const ADMIN = '/housekeeping/admin';

/** "We couldn't find that visit." is the portal's own sentence. */
export const VISIT_NOT_FOUND = "We couldn't find that visit.";
export const ROLLOVER_SAVED = 'Rollover reminder settings saved.';
export const LOG_SAVED = 'Log reminder settings saved.';
export const CHOOSE_FROM_LIST = 'Choose recipients from the list.';

export interface AdminPortal {
  /** The service day. Another date in the dashboard's query answers an empty day. */
  date: string;
  gateway: Raw;
  /** The ids each reminder save accepts: the people its card's picker offers. */
  accepts: { reminders: number[]; log: number[] };
  /** The reminder saves the portal applied, oldest first. */
  saved: { reminders: Raw[]; log: Raw[] };
  /** The resets the portal applied: the visit, the reason and the key. */
  resets: { id: number; reason: string; key: string | null }[];
  /** What was last saved on each visit editor (the body of its PUT, by id): the portal keeps what it is given. */
  visitEdits: Record<string, Raw>;
}

export function createPortal(overrides: Partial<AdminPortal> = {}): AdminPortal {
  return {
    date: DAY,
    gateway: gatewayJson(),
    accepts: { reminders: [PEOPLE.admin.id, PEOPLE.adminTwo.id, PEOPLE.portalAdmin.id], log: [PEOPLE.admin.id, PEOPLE.adminTwo.id] },
    saved: { reminders: [], log: [] },
    resets: [],
    visitEdits: {},
    ...overrides,
  };
}

/** The editor's answer for one visit, with what was last saved laid over it: a re-read after a save returns what the portal stored. */
function editorOf(portal: AdminPortal, id: string): Raw {
  const data = editorJson();
  const form: Raw = { ...(data.form as Raw), ...(portal.visitEdits[id] ?? {}) };
  const visit: Raw = { ...(data.visit as Raw), pax: form.pax, comment: form.comment, status: form.status, dnd: form.dnd, refused: form.refused, double_lock: form.double_lock, refused_items: form.refused_items, form };
  return { ...data, visit, form };
}

/** The 422 for every recipient the card does not offer. */
function refused(field: 'user_ids' | 'log_user_ids', ids: unknown, accepted: readonly number[]): FakeReply | null {
  if (!Array.isArray(ids)) return validationFailed({ [field]: ['Choose recipients from the list.'] });
  const fields: Record<string, string[]> = {};
  ids.forEach((id, index) => {
    if (!accepted.includes(Number(id))) fields[`${field}.${index}`] = [CHOOSE_FROM_LIST];
  });
  return Object.keys(fields).length > 0 ? validationFailed(fields) : null;
}

export function installAdminRoutes(server: FakeServer, overrides: Partial<AdminPortal> = {}): AdminPortal {
  const portal = createPortal(overrides);

  server.get(`${ADMIN}/dashboard`, (req) => {
    const date = typeof req.query.date === 'string' ? req.query.date : '';
    if (date !== '' && date !== portal.date) return ok({ date, summary: summary({ total: 0, completed: 0, in_progress: 0, dnd: 0, refused: 0, refused_items: 0, dnd_refused: 0 }), visits: [], rollover_notice: null });
    return ok(dashboardJson());
  });

  server.get(`${ADMIN}/rooms`, () => ok(roomsBoardJson()));

  server.get(`${ADMIN}/attendants`, () => ok(attendantsJson({ reminder_card: rolloverCard({ gateway: null }) })));

  server.get(`${ADMIN}/reminders/gateway`, () => ok(portal.gateway));

  server.get(`${ADMIN}/visits/:id`, (req) => (Number(req.params.id) === 501 ? ok(editorOf(portal, req.params.id)) : notFound(VISIT_NOT_FOUND)));

  server.put(`${ADMIN}/visits/:id`, (req) => {
    const { id } = req.params;
    portal.visitEdits[id] = { ...(portal.visitEdits[id] ?? {}), ...((req.body ?? {}) as Raw) };
    // The portal answers `{visit}` only: the visit as stored, its own `form` included.
    return ok({ visit: editorOf(portal, id).visit });
  });

  server.post(
    `${ADMIN}/visits/:id/reset`,
    (req) => {
      const reason = typeof (req.body as Raw | null)?.reason === 'string' ? (req.body as { reason: string }).reason : '';
      if (reason.trim().length < 3 || reason.trim().length > 200) return validationFailed({ reason: ['The reason must be between 3 and 200 characters.'] });
      portal.resets.push({ id: Number(req.params.id), reason, key: req.idempotencyKey });
      return ok({ reset: true, date: portal.date });
    },
    { idempotency: 'required' },
  );

  server.put(`${ADMIN}/reminders`, (req) => {
    const body = (req.body ?? {}) as Raw;
    const reply = refused('user_ids', body.user_ids, portal.accepts.reminders);
    if (reply) return reply;
    portal.saved.reminders.push(body);
    return ok({ message: ROLLOVER_SAVED });
  });

  server.put(`${ADMIN}/log-reminders`, (req) => {
    const body = (req.body ?? {}) as Raw;
    const reply = refused('log_user_ids', body.log_user_ids, portal.accepts.log);
    if (reply) return reply;
    portal.saved.log.push(body);
    return ok({ message: LOG_SAVED });
  });

  server.get(`${ADMIN}/log-status`, (req) => {
    const slot = req.query.slot === 'evening' ? 'evening' : 'morning';
    const date = typeof req.query.date === 'string' && req.query.date !== '' ? req.query.date : DAY;
    return ok(logStatusJson({ date, slot, cutoff: slot === 'evening' ? '22:00' : '17:00', is_final: slot === 'evening' }));
  });

  server.get(`${ADMIN}/reports`, () => ok(housekeepingReportJson()));
  server.get(`${ADMIN}/minibar/reports`, () => ok(minibarReportJson()));

  return portal;
}

/** The bodies of the visit saves the portal received: `PUT /housekeeping/admin/visits/:id`, oldest first. */
export function editsOf(server: FakeServer): unknown[] {
  return server.requests('PUT /housekeeping/admin/visits/:id').map((request) => request.body);
}
