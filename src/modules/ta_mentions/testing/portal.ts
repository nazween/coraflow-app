/**
 * A stand-in for the TripAdvisor mentions endpoints of the portal (wave C section 12, task C-BE-TA-01), for tests only. It keeps
 * the batches in memory and answers as the real routes do:
 *
 *  - the logging routes answer 403 for a person without `ta_mentions.log`; My mentions and the current total answer everybody;
 *  - a bad body is a 422 with the website's own field names (`month`, `period_label`, `entries`, `entries.0.employee_id`,
 *    `entries.1.mention_count`), and nothing is written on a refusal;
 *  - edit and delete follow the author-or-admin rule: 404 for an unknown id, then 403 for anybody else;
 *  - a new batch makes one feed post (and so one all-staff push), an edit changes that same post, a delete removes it.
 *
 * The clock of the stand-in is fixed at 24 November 2026, so the running period (21 Nov to 20 Dec) and its totals are the same in
 * every test. Every person, batch and date here is invented.
 */
import {
  apiError,
  created,
  createFakeServer,
  meFixture,
  noContent,
  notFound,
  ok,
  paged,
  validationFailed,
  type FakeReply,
  type FakeRequest,
  type FakeServer,
} from '@/testing';

export const PORTAL_MODULE = 'ta_mentions';

/** The day the stand-in thinks it is: the running period is then 21 Nov to 20 Dec 2026. */
export const PORTAL_NOW = '2026-11-24T10:00:00+05:00';
/** The running period, as the website's texts give it. */
export const PERIOD_MONTH = '2026-12';
export const PERIOD_NAME = 'December 2026';
export const PERIOD_LABEL = 'Nov 21 - Dec 20, 2026';
/** What `GET /ta-mentions` says the log form starts on. */
export const DEFAULT_MONTH = '2026-11';
/** The website's page size. */
export const PAGE_SIZE = 20;
/** v1's own limit on the rows of one batch. */
export const MAX_ROWS = 300;

/** The running period, by the day each batch was logged. */
const PERIOD_START = Date.parse('2026-11-21T00:00:00+05:00');
const PERIOD_END = Date.parse('2026-12-21T00:00:00+05:00');

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "November 2026" for "2026-11"; a text that is not a month is given back as it is, as the portal does. */
export function monthLabel(month: string): string {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  return match ? `${MONTHS[Number(match[2]) - 1]} ${match[1]}` : month;
}

export interface PortalPerson {
  id: number;
  staff_id: string;
  name: string;
  department: string | null;
  position: string | null;
}

export interface PortalEntry {
  person: PortalPerson;
  count: number;
}

export interface PortalBatch {
  id: number;
  /** "YYYY-MM". */
  month: string;
  period_label: string | null;
  /** users.id of the person who logged it. */
  author_id: number;
  /** ISO 8601 with the resort offset. */
  created_at: string;
  entries: PortalEntry[];
}

/** The body of a create and of an edit. */
interface BatchBody {
  month: string;
  period_label?: unknown;
  entries: { employee_id: number; mention_count: number }[];
}

/** The signed-in person, as the routes read them for `can_edit` and the author rule. */
export interface PortalViewer {
  id: number;
  /** The portal's role name, as `GET /me` gives it (null for an account without one). */
  role: string | null;
}

const employee = meFixture('employee').user;
const admin = meFixture('admin').user;
const hod = meFixture('hod').user;

/** The authors of the seed batches: the harness's fixture people, so a test can sign in as one of them. */
export const ADMIN = { id: admin.id, staff_id: admin.staff_id, name: admin.name } as const;
export const HOD = { id: hod.id, staff_id: hod.staff_id, name: hod.name } as const;

/**
 * The fixture "employee", whom the harness can sign in as. A batch can mention them, so My mentions has something to show.
 */
export const EMPLOYEE: PortalPerson = {
  id: employee.id,
  staff_id: employee.staff_id,
  name: employee.name,
  department: employee.department,
  position: employee.position,
};

/** The people the picker offers: everybody Active, as the website's list. */
export const PEOPLE: PortalPerson[] = [
  EMPLOYEE,
  { id: 101, staff_id: 'TEST0101', name: 'Test Person One', department: 'Front Office', position: 'Test Agent' },
  { id: 102, staff_id: 'TEST0102', name: 'Test Person Two', department: 'Housekeeping', position: 'Test Attendant' },
  { id: 103, staff_id: 'TEST0103', name: 'Test Person Three', department: 'Kitchen', position: 'Test Cook' },
  { id: 104, staff_id: 'TEST0104', name: 'Test Person Four', department: 'Spa', position: 'Test Therapist' },
  { id: 105, staff_id: 'TEST0105', name: 'Test Person Five', department: 'Kitchen', position: 'Test Steward' },
  { id: 106, staff_id: 'TEST0106', name: 'Test Person Six', department: 'Front Office', position: 'Test Bell' },
  { id: 107, staff_id: 'TEST0107', name: 'Test Person Seven', department: 'Maintenance', position: 'Test Technician' },
  { id: 108, staff_id: 'TEST0108', name: 'Test Person Eight', department: 'Spa', position: 'Test Receptionist' },
  { id: 109, staff_id: 'TEST0109', name: 'Test Person Nine', department: 'Garden', position: 'Test Gardener' },
];

const personOf = (id: unknown): PortalPerson | undefined => PEOPLE.find((person) => person.id === Number(id));

/** The entries of a batch as every answer orders them: the highest count first, then by name (case does not matter), then by id. */
function ranked(entries: readonly PortalEntry[]): PortalEntry[] {
  return [...entries].sort(
    (a, b) => b.count - a.count || a.person.name.toLowerCase().localeCompare(b.person.name.toLowerCase()) || a.person.id - b.person.id,
  );
}

function authorOf(batch: PortalBatch): { id: number; staff_id: string; name: string } | null {
  if (batch.author_id === ADMIN.id) return { ...ADMIN };
  if (batch.author_id === HOD.id) return { ...HOD };
  return null;
}

function canEdit(batch: PortalBatch, viewer: PortalViewer | undefined): boolean {
  if (!viewer) return false;
  return batch.author_id === viewer.id || viewer.role === 'Admin' || viewer.role === 'Super Admin';
}

/** A batch as the lists give it. */
export function summaryJson(batch: PortalBatch, viewer?: PortalViewer) {
  const entries = ranked(batch.entries);
  return {
    id: batch.id,
    month: batch.month,
    month_label: monthLabel(batch.month),
    period_label: batch.period_label,
    created_by: authorOf(batch),
    created_at: batch.created_at,
    entries_count: entries.length,
    total_mentions: entries.reduce((sum, entry) => sum + entry.count, 0),
    can_edit: canEdit(batch, viewer),
  };
}

/** A batch with its entries, as one batch, a create and an edit answer it. */
export function detailJson(batch: PortalBatch, viewer?: PortalViewer) {
  return {
    ...summaryJson(batch, viewer),
    entries: ranked(batch.entries).map((entry) => ({ employee: { ...entry.person }, count: entry.count })),
  };
}

/** The ids of the seed batches. */
export const SEED = { OCTOBER: 1, FIRST_PERIOD: 2, RUNNING: 3 } as const;

/** The batches of every test: two of the running month and one of the month before. */
export function seedBatches(): PortalBatch[] {
  const one = personOf(101) as PortalPerson;
  const two = personOf(102) as PortalPerson;
  const three = personOf(103) as PortalPerson;
  const four = personOf(104) as PortalPerson;
  const five = personOf(105) as PortalPerson;
  return [
    {
      id: SEED.OCTOBER,
      month: '2026-10',
      period_label: null,
      author_id: HOD.id,
      created_at: '2026-10-28T09:15:00+05:00',
      entries: [
        { person: one, count: 4 },
        { person: EMPLOYEE, count: 2 },
        { person: two, count: 2 },
      ],
    },
    {
      id: SEED.FIRST_PERIOD,
      month: '2026-11',
      period_label: '21 Oct - 20 Nov 2026',
      author_id: ADMIN.id,
      created_at: '2026-11-18T14:30:00+05:00',
      entries: [
        { person: three, count: 7 },
        { person: one, count: 5 },
        { person: EMPLOYEE, count: 3 },
        { person: four, count: 1 },
      ],
    },
    {
      id: SEED.RUNNING,
      month: '2026-11',
      period_label: PERIOD_LABEL,
      author_id: ADMIN.id,
      created_at: '2026-11-23T10:00:00+05:00',
      entries: [
        { person: EMPLOYEE, count: 6 },
        { person: five, count: 3 },
        { person: one, count: 1 },
      ],
    },
  ];
}

/** What the fixture employee was mentioned, by the seed batches: 2 in October, 3 + 6 in November, 6 in the running period. */
export const EMPLOYEE_TOTALS = { october: 2, november: 9, runningPeriod: 6, allTime: 11 } as const;

const viewerOf = (request: FakeRequest): PortalViewer | undefined => (request.user ? request.user.me.user : undefined);
const canLog = (request: FakeRequest): boolean => (request.user?.me.capabilities.includes('ta_mentions.log') ?? false);
const LOG_REFUSAL = apiError('forbidden', "You don't have access to this.", 403);
/** The website's own sentence for a person who may log, but did not log this batch. */
export const EDIT_REFUSAL_MESSAGE = 'You can only change the mentions you logged.';

/** The website's validation, field by field. Null when the body may be saved. */
function validate(body: unknown): Record<string, string[]> | null {
  const input = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  const fields: Record<string, string[]> = {};

  const month = typeof input.month === 'string' ? input.month : '';
  if (month === '') fields.month = ['The month field is required.'];
  else if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) fields.month = ['The month must be in the format Y-m.'];

  if (typeof input.period_label === 'string' && input.period_label.length > 255) {
    fields.period_label = ['The period label may not be greater than 255 characters.'];
  }

  const entries = Array.isArray(input.entries) ? input.entries : [];
  if (!Array.isArray(input.entries)) fields.entries = ['The entries field is required.'];
  else if (entries.length === 0) fields.entries = ['The entries field must have at least 1 item.'];
  else if (entries.length > MAX_ROWS) fields.entries = [`A batch can list at most ${MAX_ROWS} people.`];

  const firstRowAt = new Map<number, number>();
  entries.forEach((value, index) => {
    const row = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
    const id = Number(row.employee_id);
    if (!personOf(id)) fields[`entries.${index}.employee_id`] = ['The selected employee id is invalid.'];
    const first = firstRowAt.get(id);
    if (first !== undefined) {
      // Both rows are named, as on the website.
      fields[`entries.${first}.employee_id`] = [`The entries.${first}.employee id field has a duplicate value.`];
      fields[`entries.${index}.employee_id`] = [`The entries.${index}.employee id field has a duplicate value.`];
    } else {
      firstRowAt.set(id, index);
    }
    const count = row.mention_count;
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > 999) {
      fields[`entries.${index}.mention_count`] = [
        typeof count === 'number' && count > 999
          ? `The entries.${index}.mention count may not be greater than 999.`
          : `The entries.${index}.mention count must be at least 1.`,
      ];
    }
  });

  return Object.keys(fields).length === 0 ? null : fields;
}

/** A time the person was mentioned: the entry, and the batch it was logged in. */
type Mention = { batch: PortalBatch; entry: PortalEntry };

/** Every time the person was mentioned, and their total by month (newest month first), as the website computes them. */
function mineOf(source: readonly PortalBatch[], userId: number) {
  const times: Mention[] = source.flatMap((batch) =>
    batch.entries.filter((entry) => entry.person.id === userId).map((entry) => ({ batch, entry })),
  );
  const byMonth = new Map<string, number>();
  for (const { batch, entry } of times) byMonth.set(batch.month, (byMonth.get(batch.month) ?? 0) + entry.count);
  return {
    times,
    monthly_summary: [...byMonth.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([month, total_mentions]) => ({ month, month_label: monthLabel(month), total_mentions })),
  };
}

/** The running-period total: the mentions in the batches that were logged from the 21st to the 20th. */
function inPeriod(times: readonly Mention[]): number {
  return times
    .filter(({ batch }) => Date.parse(batch.created_at) >= PERIOD_START && Date.parse(batch.created_at) < PERIOD_END)
    .reduce((sum, { entry }) => sum + entry.count, 0);
}

/**
 * The answer of TA-03 (`GET /ta-mentions/mine`) for a person, from a list of batches: the months, the 100 newest rows of
 * the history and the running-period total. Exported so that a test can hold the real answer back, and then give it.
 */
export function mineJson(source: readonly PortalBatch[], userId: number) {
  const { times, monthly_summary } = mineOf(source, userId);
  return {
    monthly_summary,
    history: [...times]
      .sort((a, b) => Date.parse(b.batch.created_at) - Date.parse(a.batch.created_at))
      .slice(0, 100)
      .map(({ batch, entry }) => ({
        id: batch.id * 1000 + entry.person.id,
        batch_id: batch.id,
        month: batch.month,
        month_label: monthLabel(batch.month),
        period_label: batch.period_label,
        mention_count: entry.count,
        logged_by: authorOf(batch),
        created_at: batch.created_at,
      })),
    current_period_total: inPeriod(times),
    current_period: PERIOD_NAME,
    period_label: PERIOD_LABEL,
  };
}

export interface TaMentionsPortal {
  server: FakeServer;
  batches: PortalBatch[];
  /** What happened to the feed, in order: "feed post" (with its all-staff push), "feed post updated", "feed post removed". */
  told: string[];
}

/**
 * A portal with the seed batches (or the batches given), ready for `renderWithApp({ server })`. The fixture "employee" is
 * mentioned by every seed batch; the Admin authored two and the fixture HOD one.
 */
export function taMentionsPortal(initial: PortalBatch[] = seedBatches()): TaMentionsPortal {
  const server = createFakeServer();
  const batches = initial;
  const told: string[] = [];
  let nextId = Math.max(0, ...batches.map((batch) => batch.id)) + 1;

  const find = (id: unknown) => batches.find((batch) => batch.id === Number(id));
  /** The website looks the batch up first (404) and asks who may change it after that (403). */
  const editable = (request: FakeRequest): { batch: PortalBatch } | { reply: FakeReply } => {
    const batch = find(request.params.id);
    if (!batch) return { reply: notFound() };
    return canEdit(batch, viewerOf(request)) ? { batch } : { reply: apiError('forbidden', EDIT_REFUSAL_MESSAGE, 403) };
  };
  /** The order of every list on the website: the day the batch was logged, newest first (then the newest id). */
  const newestFirst = () =>
    [...batches].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id);

  // TA-01: the month the form starts on and the five newest batches.
  server.get('/ta-mentions', (request) => {
    if (!canLog(request)) return LOG_REFUSAL;
    return ok({ default_month: DEFAULT_MONTH, recent: newestFirst().slice(0, 5).map((batch) => summaryJson(batch, viewerOf(request))) });
  });

  // TA-02: a new batch.
  server.post(
    '/ta-mentions',
    (request) => {
      if (!canLog(request)) return LOG_REFUSAL;
      const fields = validate(request.body);
      if (fields) return validationFailed(fields, 'Please check the form.');
      const viewer = viewerOf(request);
      const body = request.body as BatchBody;
      const label = typeof body.period_label === 'string' ? body.period_label : '';
      const batch: PortalBatch = {
        id: nextId,
        month: body.month,
        period_label: label.trim() === '' ? null : label,
        author_id: viewer?.id ?? 0,
        created_at: PORTAL_NOW,
        entries: body.entries.map((row) => ({ person: personOf(row.employee_id) as PortalPerson, count: row.mention_count })),
      };
      nextId += 1;
      batches.push(batch);
      told.push('feed post');
      return created({ batch: detailJson(batch, viewer) });
    },
    { idempotency: 'required' },
  );

  // TA-02: the people the form can list.
  server.get('/ta-mentions/employees', (request) => {
    if (!canLog(request)) return LOG_REFUSAL;
    const q = String(request.query.q ?? '').trim().toLowerCase();
    const found = [...PEOPLE]
      .sort((a, b) => a.name.localeCompare(b.name))
      .filter((person) => q === '' || [person.name, person.staff_id, person.department ?? ''].some((part) => part.toLowerCase().includes(q)));
    return ok(found.slice(0, 50));
  });

  // TA-03: the signed-in person's own mentions.
  server.get('/ta-mentions/mine', (request) => ok(mineJson(batches, viewerOf(request)?.id ?? 0)));

  // TA-04: the signed-in person's total in the running period.
  server.get('/ta-mentions/current', (request) => {
    const total = inPeriod(mineOf(batches, viewerOf(request)?.id ?? 0).times);
    if (total === 0) return ok({ has_data: false, total: 0, month: null, month_name: null, period_label: null });
    return ok({ has_data: true, total, month: PERIOD_MONTH, month_name: monthLabel(PERIOD_MONTH), period_label: PERIOD_LABEL });
  });

  // TA-05: the batches, 20 a page.
  server.get('/ta-mentions/batches', (request) => {
    if (!canLog(request)) return LOG_REFUSAL;
    const asked = Number(Array.isArray(request.query.page) ? request.query.page[0] : request.query.page);
    const last = Math.max(1, Math.ceil(batches.length / PAGE_SIZE));
    const page = Number.isInteger(asked) && asked >= 1 ? Math.min(asked, last) : 1;
    const items = newestFirst().slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    return paged(
      items.map((batch) => summaryJson(batch, viewerOf(request))),
      { page, per_page: PAGE_SIZE, total: batches.length },
    );
  });

  // TA-06: one batch.
  server.get('/ta-mentions/batches/:id', (request) => {
    if (!canLog(request)) return LOG_REFUSAL;
    const batch = find(request.params.id);
    return batch ? ok(detailJson(batch, viewerOf(request))) : notFound();
  });

  // TA-07: edit. The same feed post is changed in place; nobody is told again. The right to log is not asked for: the
  // website's rule is the author or an Admin, so an author who lost the right may still change their own batch.
  server.patch('/ta-mentions/batches/:id', (request) => {
    const found = editable(request);
    if ('reply' in found) return found.reply;
    const { batch } = found;
    const fields = validate(request.body);
    if (fields) return validationFailed(fields, 'Please check the form.');
    const body = request.body as BatchBody;
    const label = typeof body.period_label === 'string' ? body.period_label.trim() : '';
    batch.month = body.month;
    batch.period_label = label === '' ? null : label;
    batch.entries = body.entries.map((row) => ({ person: personOf(row.employee_id) as PortalPerson, count: row.mention_count }));
    told.push('feed post updated');
    return ok({ batch: detailJson(batch, viewerOf(request)) });
  });

  // TA-08: delete. The batch and its feed post go together. As with an edit, only the author-or-admin rule applies.
  server.delete(
    '/ta-mentions/batches/:id',
    (request) => {
      const found = editable(request);
      if ('reply' in found) return found.reply;
      const { batch } = found;
      batches.splice(batches.indexOf(batch), 1);
      told.push('feed post removed');
      return noContent();
    },
    { idempotency: 'required' },
  );

  return { server, batches, told };
}
