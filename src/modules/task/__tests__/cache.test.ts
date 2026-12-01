import { QueryClient } from '@tanstack/react-query';

import {
  adjustCounts,
  appendComment,
  capture,
  listWants,
  patchTask,
  prependCreated,
  putTask,
  removeComment,
  removeTask,
  restore,
} from '../cache';
import { taskCommentsKey, taskCountsKey, taskDetailKey, taskListKey } from '../keys';
import { taskIdOfPath } from '../outbox';
import { rejectionFromEntry, rejectionFromError, sentenceFor, STALE_SENTENCE } from '../rejections';
import { parseComment, parseTask, parseTaskDetail } from '../schemas';
import { byMe, comment, toMe } from '../testing/portal';
import type { Task, TaskComment, TaskDetail, TaskFilters } from '../types';

const task = (raw: Record<string, unknown>) => parseTask(raw) as Task;
const detail = (raw: Record<string, unknown>) => parseTaskDetail(raw) as TaskDetail;
const remark = (raw: Record<string, unknown>) => parseComment(raw) as TaskComment;

function listOf(client: QueryClient, filters: TaskFilters): number[] {
  const data = client.getQueryData(taskListKey(filters)) as { pages: { data: Task[] }[] } | undefined;
  return data ? data.pages.flatMap((page) => page.data.map((row) => row.id)) : [];
}

function seed(client: QueryClient, filters: TaskFilters, rows: Task[]) {
  client.setQueryData(taskListKey(filters), { pages: [{ data: rows, meta: {} }], pageParams: [undefined] });
}

describe('which list shows a task', () => {
  it('puts open tasks on To me and By me and closed ones on History', () => {
    expect(listWants({ scope: 'to_me' }, 'Pending')).toBe(true);
    expect(listWants({ scope: 'to_me' }, 'On-Going')).toBe(true);
    expect(listWants({ scope: 'to_me' }, 'Completed')).toBe(false);
    expect(listWants({ scope: 'by_me' }, 'Canceled')).toBe(false);
    expect(listWants({ scope: 'history' }, 'Completed')).toBe(true);
    expect(listWants({ scope: 'history' }, 'Pending')).toBe(false);
  });

  it('lets a status filter replace "open only" on the open lists, and narrow History', () => {
    expect(listWants({ scope: 'to_me', status: 'Completed' }, 'Completed')).toBe(true);
    expect(listWants({ scope: 'to_me', status: 'Completed' }, 'Pending')).toBe(false);
    expect(listWants({ scope: 'history', status: 'Completed' }, 'Canceled')).toBe(false);
    expect(listWants({ scope: 'history', status: 'Pending' }, 'Pending')).toBe(false);
  });
});

describe('the optimistic changes', () => {
  it('takes a completed task out of the open lists and keeps it where it still belongs', () => {
    const client = new QueryClient();
    seed(client, { scope: 'to_me' }, [task(toMe(1)), task(toMe(2))]);
    seed(client, { scope: 'to_me', priority: 'Low' }, [task(toMe(1))]);
    seed(client, { scope: 'history' }, [task(toMe(9, { status: 'Completed' }))]);
    client.setQueryData(taskDetailKey(1), { data: detail(toMe(1)), meta: {} });

    patchTask(client, 1, { status: 'Completed' });

    expect(listOf(client, { scope: 'to_me' })).toEqual([2]);
    expect(listOf(client, { scope: 'to_me', priority: 'Low' })).toEqual([]);
    expect(listOf(client, { scope: 'history' })).toEqual([9]);
    expect((client.getQueryData(taskDetailKey(1)) as { data: TaskDetail }).data.status).toBe('Completed');
  });

  it('changes a field in the lists and the detail without moving the row', () => {
    const client = new QueryClient();
    seed(client, { scope: 'by_me' }, [task(byMe(1)), task(byMe(2))]);
    client.setQueryData(taskDetailKey(2), { data: detail(byMe(2)), meta: {} });
    patchTask(client, 2, { title: 'Renamed' });
    const rows = (client.getQueryData(taskListKey({ scope: 'by_me' })) as { pages: { data: Task[] }[] }).pages[0].data;
    expect(rows.map((row) => row.title)).toEqual(['Test task 1', 'Renamed']);
    expect((client.getQueryData(taskDetailKey(2)) as { data: TaskDetail }).data.title).toBe('Renamed');
  });

  it('keeps a query as old as it was, so a tap does not make a list look freshly fetched', () => {
    const client = new QueryClient();
    client.setQueryData(taskListKey({ scope: 'to_me' }), { pages: [{ data: [task(toMe(1))], meta: {} }], pageParams: [undefined] }, { updatedAt: 1234 });
    patchTask(client, 1, { priority: 'Urgent' });
    expect(client.getQueryState(taskListKey({ scope: 'to_me' }))?.dataUpdatedAt).toBe(1234);
  });

  it('removes a deleted task from every list', () => {
    const client = new QueryClient();
    seed(client, { scope: 'by_me' }, [task(byMe(1)), task(byMe(2))]);
    seed(client, { scope: 'history' }, [task(byMe(2, { status: 'Completed' }))]);
    removeTask(client, 2);
    expect(listOf(client, { scope: 'by_me' })).toEqual([1]);
    expect(listOf(client, { scope: 'history' })).toEqual([]);
  });

  it('puts everything back from a capture, lists, counts, detail and thread alike', () => {
    const client = new QueryClient();
    seed(client, { scope: 'to_me' }, [task(toMe(1))]);
    client.setQueryData(taskCountsKey(), { data: { to_me_open: 1, by_me_open: 0 }, meta: {} });
    client.setQueryData(taskDetailKey(1), { data: detail(toMe(1)), meta: {} });
    client.setQueryData(taskCommentsKey(1), { data: [remark(comment(5))], meta: {} });
    const before = capture(client, 1);
    expect(before.map(([key]) => key[1])).toEqual(expect.arrayContaining(['list', 'counts', 'detail', 'comments']));

    patchTask(client, 1, { status: 'Completed' });
    adjustCounts(client, { to_me: -1 });
    removeComment(client, 1, 5);
    restore(client, before);

    expect(listOf(client, { scope: 'to_me' })).toEqual([1]);
    expect((client.getQueryData(taskCountsKey()) as { data: { to_me_open: number } }).data.to_me_open).toBe(1);
    expect((client.getQueryData(taskDetailKey(1)) as { data: TaskDetail }).data.status).toBe('Pending');
    expect((client.getQueryData(taskCommentsKey(1)) as { data: TaskComment[] }).data).toHaveLength(1);
  });
});

describe('the answers of the server', () => {
  it('puts a row answer over the row in every list, and into the detail without losing its notes', () => {
    const client = new QueryClient();
    seed(client, { scope: 'to_me' }, [task(toMe(1))]);
    client.setQueryData(taskDetailKey(1), { data: detail(toMe(1, { notes: 'Keep me' })), meta: {} });
    putTask(client, task(toMe(1, { priority: 'High' })));
    expect((client.getQueryData(taskDetailKey(1)) as { data: TaskDetail }).data).toMatchObject({ priority: 'High', notes: 'Keep me' });
    const rows = (client.getQueryData(taskListKey({ scope: 'to_me' })) as { pages: { data: Task[] }[] }).pages[0].data;
    expect(rows[0].priority).toBe('High');
  });

  it('drops a task from a list its new status does not belong to', () => {
    const client = new QueryClient();
    seed(client, { scope: 'to_me' }, [task(toMe(1))]);
    putTask(client, task(toMe(1, { status: 'Canceled' })));
    expect(listOf(client, { scope: 'to_me' })).toEqual([]);
  });

  it('puts a task someone has just made at the top of "By me" once, and leaves filtered lists alone', () => {
    const client = new QueryClient();
    seed(client, { scope: 'by_me' }, [task(byMe(1))]);
    seed(client, { scope: 'by_me', q: 'x' }, [task(byMe(1))]);
    seed(client, { scope: 'to_me' }, [task(toMe(2))]);
    const made = detail(byMe(7));
    prependCreated(client, made);
    prependCreated(client, made);
    expect(listOf(client, { scope: 'by_me' })).toEqual([7, 1]);
    expect(listOf(client, { scope: 'by_me', q: 'x' })).toEqual([1]);
    expect(listOf(client, { scope: 'to_me' })).toEqual([2]);
  });

  it('never lets a count go below nothing, and ignores counts that are not loaded', () => {
    const client = new QueryClient();
    adjustCounts(client, { to_me: -1 });
    expect(client.getQueryData(taskCountsKey())).toBeUndefined();
    client.setQueryData(taskCountsKey(), { data: { to_me_open: 0, by_me_open: 2 }, meta: {} });
    adjustCounts(client, { to_me: -1, by_me: -1 });
    expect((client.getQueryData(taskCountsKey()) as { data: unknown }).data).toEqual({ to_me_open: 0, by_me_open: 1 });
  });
});

describe('the thread', () => {
  it('adds a comment once and counts it, and takes one away and counts that', () => {
    const client = new QueryClient();
    client.setQueryData(taskCommentsKey(4), { data: [remark(comment(1))], meta: {} });
    client.setQueryData(taskDetailKey(4), { data: detail(toMe(4, { comments_count: 1 })), meta: {} });

    appendComment(client, 4, remark(comment(2)));
    appendComment(client, 4, remark(comment(2)));
    expect((client.getQueryData(taskCommentsKey(4)) as { data: TaskComment[] }).data.map((row) => row.id)).toEqual([1, 2]);
    expect((client.getQueryData(taskDetailKey(4)) as { data: TaskDetail }).data.comments_count).toBe(2);

    removeComment(client, 4, 1);
    removeComment(client, 4, 99);
    expect((client.getQueryData(taskCommentsKey(4)) as { data: TaskComment[] }).data.map((row) => row.id)).toEqual([2]);
    expect((client.getQueryData(taskDetailKey(4)) as { data: TaskDetail }).data.comments_count).toBe(1);
  });
});

describe('what the outbox handlers read from an entry', () => {
  it('finds the task id in every path the module writes to', () => {
    expect(taskIdOfPath('/tasks/12')).toBe(12);
    expect(taskIdOfPath('/tasks/12/status')).toBe(12);
    expect(taskIdOfPath('/tasks/12/comments')).toBe(12);
    expect(taskIdOfPath('/tasks/12/comments/7')).toBe(12);
    expect(taskIdOfPath('/tasks')).toBeNull();
    expect(taskIdOfPath('/exit-passes/12')).toBeNull();
  });

  it("uses the server's own sentence, and words of its own when there is none", () => {
    expect(rejectionFromError({ status: 409, code: 'stale', message: 'Somebody was first.' }).message).toBe('Somebody was first.');
    expect(rejectionFromError({ status: 409, code: 'stale' }).message).toBe(STALE_SENTENCE);
    expect(sentenceFor(403, 'forbidden')).toContain("can't");
    expect(sentenceFor(404, 'not_found')).toContain("couldn't find");
    expect(sentenceFor(500, undefined)).toContain('Try again');
  });

  it('reads the status and the code of a refused entry from its lastError once the sentence is out of memory', () => {
    expect(rejectionFromEntry({ lastError: '409 stale' }).code).toBe('stale');
    expect(rejectionFromEntry({ lastError: '403 forbidden' }).status).toBe(403);
    expect(rejectionFromEntry({ lastError: null }).message).toBeTruthy();
  });
});
