/**
 * A stand-in for the task endpoints of the portal (wave B plan 3.6, task B-BE-09), for tests only. It keeps tasks and comments in
 * memory and answers as the real routes do: the same JSON, the same scopes, `can` worked out for whoever is signed in, 404 for a
 * stranger, 201 for a create, 204 for a delete. Everything here is made up: the people, the titles and the numbers belong to
 * nobody.
 */
import {
  created,
  forbidden,
  noContent,
  notFound,
  ok,
  page,
  validationFailed,
  type FakeRequest,
  type FakeServer,
} from '@/testing';

export type RawTask = Record<string, any>;
export type RawComment = Record<string, any>;

/** "Today" for the stand-in, in the tests' fake calendar. */
export const TODAY = '2026-11-20';

export const ME = { id: 9004, staff_id: 'TEST0004', name: 'Test Employee', department: 'Test Kitchen', position: 'Test Cook', avatar_url: null };
export const BOSS = { id: 9002, staff_id: 'TEST0002', name: 'Test Hod', department: 'Test Kitchen', position: 'Test Head', avatar_url: null };
export const OTHER = { id: 9011, staff_id: 'TEST0011', name: 'Test Colleague One', department: 'Test Kitchen', position: 'Test Baker', avatar_url: null };
export const HOD_TWO = { id: 9012, staff_id: 'TEST0012', name: 'Test Head Two', department: 'Test Rooms', position: 'Test Head', avatar_url: null };
export const STRANGER = { id: 9020, staff_id: 'TEST0020', name: 'Test Stranger', department: 'Test Rooms', position: 'Test Clerk', avatar_url: null };

export const ASSIGNEES = [ME, BOSS, OTHER, HOD_TWO];
/** The people the assignees route lists when `only=hod` is asked for. */
export const HODS = [BOSS, HOD_TWO];

const CLOSED = ['Completed', 'Canceled'];

/** A task row as the API sends it, as seen by the person with staff ID `me`. Pass anything to override a field. */
export function rawTask(overrides: RawTask = {}, me: string = ME.staff_id): RawTask {
  const assignedTo = (overrides.assigned_to as typeof ME | undefined) ?? ME;
  const assignedBy = (overrides.assigned_by as typeof ME | null | undefined) === undefined ? BOSS : (overrides.assigned_by as typeof ME | null);
  const isAssignee = assignedTo.staff_id.toLowerCase() === me.toLowerCase();
  const isAssigner = assignedBy !== null && assignedBy.staff_id.toLowerCase() === me.toLowerCase();
  const participant = isAssignee || isAssigner;
  return {
    id: 101,
    title: 'Test task',
    priority: 'Normal',
    status: 'Pending',
    start_date: '2026-11-18',
    due_date: '2026-11-25',
    assigned_to: assignedTo,
    assigned_by: assignedBy,
    is_audit: false,
    overdue: false,
    can: { view: participant, comment: participant, status: participant, edit: isAssigner, delete: isAssigner },
    notes: null,
    photos: [],
    comments_count: 0,
    ...overrides,
  };
}

/** A task the signed-in employee has been given. */
export const toMe = (id: number, overrides: RawTask = {}): RawTask => rawTask({ id, title: `Test task ${id}`, assigned_to: ME, assigned_by: BOSS, ...overrides });

/** A task the signed-in employee gave to somebody else. */
export const byMe = (id: number, overrides: RawTask = {}): RawTask => rawTask({ id, title: `Test task ${id}`, assigned_to: OTHER, assigned_by: ME, ...overrides });

/** A task between two other people: the signed-in employee has no part in it. */
export const strangers = (id: number, overrides: RawTask = {}): RawTask => rawTask({ id, title: `Test task ${id}`, assigned_to: OTHER, assigned_by: BOSS, ...overrides });

export const comment = (id: number, overrides: RawComment = {}): RawComment => ({
  id,
  body: `Test comment ${id}`,
  author: BOSS,
  created_at: '2026-11-19T09:30:00+05:00',
  mine: false,
  ...overrides,
});

export interface TaskPortal {
  tasks: RawTask[];
  /** The comments of each task, by task id, oldest first. */
  comments: Record<number, RawComment[]>;
  /** The next ids a create and a comment hand out. */
  nextId: number;
  nextCommentId: number;
  /** How many tasks one page holds. */
  pageSize: number;
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * The task as the signed-in person sees it: the same row, with `can` worked out for them. A test that wants the server to say
 * something else gives the row a `fixedCan`.
 */
function viewOf(task: RawTask, me: string): RawTask {
  const { can: _can, fixedCan, ...rest } = task;
  const view = rawTask(rest, me);
  return fixedCan ? { ...view, can: fixedCan } : view;
}

function isParticipant(task: RawTask, me: string): boolean {
  return same(task.assigned_to.staff_id, me) || (task.assigned_by !== null && same(task.assigned_by.staff_id, me));
}

function inScope(task: RawTask, scope: string, me: string): boolean {
  const closed = CLOSED.includes(task.status);
  if (scope === 'history') return closed && isParticipant(task, me);
  if (closed) return false;
  if (scope === 'by_me') return task.assigned_by !== null && same(task.assigned_by.staff_id, me);
  return same(task.assigned_to.staff_id, me);
}

function matches(task: RawTask, query: FakeRequest['query'], me: string): boolean {
  const scope = typeof query.scope === 'string' ? query.scope : 'to_me';
  const status = typeof query.status === 'string' ? query.status : null;
  if (status) {
    // A status filter replaces "open only" on the two open lists and narrows the closed ones of History.
    if (task.status !== status) return false;
    const mine =
      scope === 'history'
        ? isParticipant(task, me) && CLOSED.includes(task.status)
        : scope === 'by_me'
          ? task.assigned_by !== null && same(task.assigned_by.staff_id, me)
          : same(task.assigned_to.staff_id, me);
    if (!mine) return false;
  } else if (!inScope(task, scope, me)) {
    return false;
  }
  const q = typeof query.q === 'string' ? query.q.toLowerCase() : '';
  if (q && !String(task.title).toLowerCase().includes(q)) return false;
  if (typeof query.priority === 'string' && task.priority !== query.priority) return false;
  if (typeof query.assignee === 'string' && !same(task.assigned_to.staff_id, query.assignee)) return false;
  if (typeof query.due_from === 'string' && (task.due_date ?? '') < query.due_from) return false;
  if (typeof query.due_to === 'string' && (task.due_date ?? '9999') > query.due_to) return false;
  return true;
}

function whoAmI(req: FakeRequest): string {
  return req.user?.me.user.staff_id ?? ME.staff_id;
}

/** Installs the routes. A later route of the same pattern (a test's own) replaces the stand-in's. */
export function installTaskRoutes(server: FakeServer, initial: Partial<TaskPortal> = {}): TaskPortal {
  const portal: TaskPortal = { tasks: [], comments: {}, nextId: 500, nextCommentId: 900, pageSize: 25, ...initial };

  server.get('/tasks/counts', (req) => {
    const me = whoAmI(req);
    return ok({
      to_me_open: portal.tasks.filter((task) => inScope(task, 'to_me', me)).length,
      by_me_open: portal.tasks.filter((task) => inScope(task, 'by_me', me)).length,
    });
  });

  server.get('/tasks/assignees', (req) => {
    const q = typeof req.query.q === 'string' ? req.query.q.toLowerCase() : '';
    const source = req.query.only === 'hod' ? HODS : ASSIGNEES;
    return ok(source.filter((person) => !q || `${person.name} ${person.staff_id}`.toLowerCase().includes(q)));
  });

  server.get('/tasks', (req) => {
    const me = whoAmI(req);
    const rows = portal.tasks.filter((task) => matches(task, req.query, me));
    const start = typeof req.query.cursor === 'string' ? Number(req.query.cursor) : 0;
    const slice = rows.slice(start, start + portal.pageSize).map((task) => viewOf(task, me));
    const next = start + portal.pageSize < rows.length ? String(start + portal.pageSize) : null;
    return page(slice, next);
  });

  server.get('/tasks/:id', (req) => {
    const me = whoAmI(req);
    const task = portal.tasks.find((row) => String(row.id) === req.params.id);
    if (!task || !isParticipant(task, me)) return notFound();
    return ok({ ...viewOf(task, me), comments_count: (portal.comments[task.id] ?? []).length });
  });

  server.post(
    '/tasks',
    (req) => {
      const me = whoAmI(req);
      const body = req.body as RawTask;
      if (typeof body.title !== 'string' || body.title.trim() === '') return validationFailed({ title: ['The title field is required.'] });
      const assignee = ASSIGNEES.find((person) => same(person.staff_id, String(body.assign_to)));
      if (!assignee) return validationFailed({ assign_to: ['That person cannot be given a task.'] });
      const assigner = ASSIGNEES.find((person) => same(person.staff_id, me)) ?? ME;
      const made = rawTask(
        {
          id: portal.nextId++,
          title: body.title,
          priority: body.priority,
          start_date: body.start_date,
          due_date: body.due_date,
          assigned_to: assignee,
          assigned_by: assigner,
          notes: null,
        },
        me,
      );
      portal.tasks.unshift(made);
      return created(viewOf(made, me));
    },
    { idempotency: 'required' },
  );

  server.patch('/tasks/:id/status', (req) => {
    const me = whoAmI(req);
    const task = portal.tasks.find((row) => String(row.id) === req.params.id);
    if (!task || !isParticipant(task, me)) return notFound();
    const status = (req.body as RawTask).status;
    if (!['Pending', 'On-Going', 'On-Hold', 'Completed', 'Canceled'].includes(status)) return validationFailed({ status: ['The selected status is invalid.'] });
    task.status = status;
    return ok(viewOf(task, me));
  });

  server.patch('/tasks/:id', (req) => {
    const me = whoAmI(req);
    const task = portal.tasks.find((row) => String(row.id) === req.params.id);
    if (!task || !isParticipant(task, me)) return notFound();
    if (!task.assigned_by || !same(task.assigned_by.staff_id, me)) return forbidden();
    const body = { ...(req.body as RawTask) };
    if (typeof body.assign_to === 'string') {
      const assignee = ASSIGNEES.find((person) => same(person.staff_id, body.assign_to));
      if (!assignee) return validationFailed({ assign_to: ['That person cannot be given a task.'] });
      task.assigned_to = assignee;
      delete body.assign_to;
    }
    Object.assign(task, body);
    return ok({ ...viewOf(task, me), comments_count: (portal.comments[task.id] ?? []).length });
  });

  server.delete(
    '/tasks/:id',
    (req) => {
      const me = whoAmI(req);
      const index = portal.tasks.findIndex((row) => String(row.id) === req.params.id);
      if (index < 0 || !isParticipant(portal.tasks[index], me)) return notFound();
      if (!portal.tasks[index].assigned_by || !same(portal.tasks[index].assigned_by.staff_id, me)) return forbidden();
      portal.tasks.splice(index, 1);
      return noContent();
    },
    { idempotency: 'required' },
  );

  server.get('/tasks/:id/comments', (req) => {
    const me = whoAmI(req);
    const task = portal.tasks.find((row) => String(row.id) === req.params.id);
    if (!task || !isParticipant(task, me)) return notFound();
    const mine = ASSIGNEES.find((person) => same(person.staff_id, me))?.id;
    return ok((portal.comments[task.id] ?? []).map((row) => ({ ...row, mine: row.author.id === mine })));
  });

  server.post(
    '/tasks/:id/comments',
    (req) => {
      const me = whoAmI(req);
      const task = portal.tasks.find((row) => String(row.id) === req.params.id);
      if (!task || !isParticipant(task, me)) return notFound();
      const body = (req.body as RawTask).body;
      if (typeof body !== 'string' || body.trim() === '') return validationFailed({ body: ['The body field is required.'] });
      const author = ASSIGNEES.find((person) => same(person.staff_id, me)) ?? ME;
      const made = comment(portal.nextCommentId++, { body, author, created_at: '2026-11-20T10:00:00+05:00', mine: true });
      (portal.comments[task.id] ??= []).push(made);
      return created(made);
    },
    { idempotency: 'required' },
  );

  server.delete(
    '/tasks/:id/comments/:commentId',
    (req) => {
      const me = whoAmI(req);
      const task = portal.tasks.find((row) => String(row.id) === req.params.id);
      if (!task || !isParticipant(task, me)) return notFound();
      const thread = portal.comments[task.id] ?? [];
      const index = thread.findIndex((row) => String(row.id) === req.params.commentId);
      if (index < 0) return notFound();
      const mine = ASSIGNEES.find((person) => same(person.staff_id, me))?.id;
      if (thread[index].author.id !== mine) return forbidden();
      thread.splice(index, 1);
      return noContent();
    },
    { idempotency: 'required' },
  );

  return portal;
}

