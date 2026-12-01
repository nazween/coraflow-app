/**
 * A stand-in for the food safety endpoints of the portal (wave C, tasks C-BE-FSMS-01 and C-APP-FSMS-01), for tests only. It answers as
 * the gateway does: the website's own JSON without its `status` key, `meta: {tz, datetime_format}`, a refusal as 422 with the
 * website's sentence, a write only with an Idempotency-Key. The data it answers with is in fixtures.ts.
 */
import { apiError, forbidden, ok, type FakeRequest, type FakeServer } from '@/testing';

import { FORMS, META, OUTLETS, TODAY, decodeInput, defaultEvaluate, defaultMe, rawBoard, type Raw } from './fixtures';

export * from './fixtures';

// ---------------------------------------------------------------------------------------------------------
// The portal
// ---------------------------------------------------------------------------------------------------------

export interface FsmsPortal {
  /** The person the bootstrap describes (the capabilities are the harness's `caps`). */
  me: Raw;
  outlets: { id: number; name: string }[];
  /** The board of any outlet and day; a function answers per outlet and date. */
  board: Raw | ((outletId: number, date: string) => Raw);
  /** Records by id, as the `record` read answers them. */
  records: Record<number, Raw>;
  dayLog: Raw[];
  sheet: Raw | null;
  /** What the server thinks of the typed values. Default: an actual temperature over 8 is a deviation. */
  evaluate: (data: Raw, input: Raw) => Raw;
  /** A refusal for a write: its sentence and status. Removed after it was used once when `once` is set. */
  refuse: Partial<Record<string, { status?: number; message: string; once?: boolean }>>;
  /** The bodies of the `save_entry` writes the server applied. */
  saved: Raw[];
  /** The writes the server applied, by action: `{action, body}`. */
  writes: { action: string; body: Raw }[];
  /** How many times each read was asked. */
  reads: Record<string, number>;
  /** The requests of each read, as the server saw them (query values). */
  queries: Record<string, Record<string, string | string[]>[]>;
}

const one = (value: string | string[] | undefined): string => (Array.isArray(value) ? (value[0] ?? '') : (value ?? ''));

/** Adds the food safety routes to a fake server and answers the portal state they read and change. */
export function installFsmsRoutes(server: FakeServer, overrides: Partial<FsmsPortal> = {}): FsmsPortal {
  const portal: FsmsPortal = {
    me: defaultMe(),
    outlets: OUTLETS,
    board: rawBoard(),
    records: {},
    dayLog: [],
    sheet: null,
    evaluate: defaultEvaluate,
    refuse: {},
    saved: [],
    writes: [],
    reads: {},
    queries: {},
    ...overrides,
  };

  const read = (name: string, request: FakeRequest) => {
    portal.reads[name] = (portal.reads[name] ?? 0) + 1;
    (portal.queries[name] ??= []).push(request.query);
  };

  const outletOf = (request: FakeRequest): number | null => {
    const id = Number(one(request.query.outlet_id));
    const listed = portal.outlets.some((outlet) => outlet.id === id);
    return listed ? id : null;
  };

  server.get('/fsms/bootstrap', (request) => {
    read('bootstrap', request);
    return ok({
      me: portal.me,
      outlets: portal.outlets,
      forms: FORMS,
      unit_types: { chiller: 'Chiller', freezer: 'Freezer', dishwasher: 'Dishwasher' },
      services: { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner' },
      today: TODAY,
    });
  });

  server.get('/fsms/read/board', (request) => {
    read('board', request);
    const outletId = outletOf(request);
    if (outletId === null) return apiError('forbidden', 'You do not work in this outlet', 403);
    const date = one(request.query.date) || TODAY;
    const board = typeof portal.board === 'function' ? portal.board(outletId, date) : portal.board;
    return ok({ ...board, date }, META);
  });

  server.get('/fsms/read/evaluate', (request) => {
    read('evaluate', request);
    const input = decodeInput(request.query.input);
    return ok(portal.evaluate((input.data ?? {}) as Raw, { ...request.query, ...input }), META);
  });

  server.get('/fsms/read/record', (request) => {
    read('record', request);
    const record = portal.records[Number(one(request.query.record_id))];
    return record ? ok(record, META) : apiError('validation_failed', 'Record not found', 422);
  });

  server.get('/fsms/read/day_log', (request) => {
    read('day_log', request);
    return outletOf(request) === null ? forbidden('You do not work in this outlet') : ok({ rows: portal.dayLog }, META);
  });

  server.get('/fsms/read/sheet', (request) => {
    read('sheet', request);
    if (outletOf(request) === null) return forbidden('You do not work in this outlet');
    return portal.sheet ? ok({ sheet: portal.sheet }, META) : apiError('validation_failed', 'Unknown record', 422);
  });

  const refused = (action: string) => {
    const refusal = portal.refuse[action];
    if (!refusal) return null;
    if (refusal.once) delete portal.refuse[action];
    const status = refusal.status ?? 422;
    return apiError(status === 403 ? 'forbidden' : 'validation_failed', refusal.message, status);
  };

  const write = (action: string, answer: (body: Raw) => unknown) => {
    server.post(
      `/fsms/write/${action}`,
      (request) => {
        const refusal = refused(action);
        if (refusal) return refusal;
        const body = (request.body ?? {}) as Raw;
        portal.writes.push({ action, body });
        return ok(answer(body), META);
      },
      { idempotency: 'required' },
    );
  };

  write('save_entry', (body) => {
    portal.saved.push(body);
    const evaluation = portal.evaluate((body.data ?? {}) as Raw, body);
    return { entry_id: 900 + portal.saved.length, record_id: 501, flag: evaluation.flag, messages: evaluation.messages };
  });
  for (const action of ['delete_entry', 'submit', 'verify', 'reject', 'reopen']) write(action, () => ({}));

  return portal;
}
