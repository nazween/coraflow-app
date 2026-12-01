import {
  BASE,
  COMMENT_ADD_KIND,
  COMMENT_REMOVE_KIND,
  CREATE_KIND,
  DELETE_KIND,
  PAGE_SIZE,
  STATUS_KIND,
  UPDATE_KIND,
  changedFields,
  commentAddEntry,
  commentRemoveEntry,
  createBody,
  createEntry,
  deleteEntry,
  statusEntry,
  taskQuery,
  updateEntry,
} from '../api';
import { taskKeys, taskListKey, taskNoticeKeys } from '../keys';
import type { TaskFields } from '../types';

const VALUES: TaskFields = {
  title: '  Check the cold room  ',
  assign_to: ' TEST0011 ',
  start_date: '2026-11-20',
  due_date: '2026-11-22',
  priority: 'High',
  notes: '  Take the log book.  ',
};

describe('the filter query', () => {
  it('asks for the scope and a page, and nothing else when no filter is set', () => {
    expect(taskQuery({ scope: 'to_me' })).toEqual({ scope: 'to_me', limit: PAGE_SIZE });
    expect(taskQuery({ scope: 'history' })).toEqual({ scope: 'history', limit: PAGE_SIZE });
  });

  it('adds every filter that is set, in the words the server reads', () => {
    expect(
      taskQuery({ scope: 'by_me', q: ' cold ', status: 'On-Going', priority: 'Urgent', assignee: 'TEST0011', due_from: '2026-11-01', due_to: '2026-11-30' }, 'abc'),
    ).toEqual({
      scope: 'by_me',
      q: 'cold',
      status: 'On-Going',
      priority: 'Urgent',
      assignee: 'TEST0011',
      due_from: '2026-11-01',
      due_to: '2026-11-30',
      cursor: 'abc',
      limit: PAGE_SIZE,
    });
  });

  it('leaves out an empty search, and sends the assignee only on "By me"', () => {
    expect(taskQuery({ scope: 'to_me', q: '   ', assignee: 'TEST0011' })).toEqual({ scope: 'to_me', limit: PAGE_SIZE });
    expect(taskQuery({ scope: 'history', assignee: 'TEST0011' })).not.toHaveProperty('assignee');
    expect(taskQuery({ scope: 'by_me', assignee: 'TEST0011' })).toHaveProperty('assignee', 'TEST0011');
  });

  it('gives one cache key to filters that mean the same, and another to a different one', () => {
    expect(taskListKey({ scope: 'to_me' })).toEqual(['task', 'list', { scope: 'to_me' }]);
    expect(taskListKey({ scope: 'to_me', q: '' })).toEqual(taskListKey({ scope: 'to_me' }));
    expect(taskListKey({ scope: 'to_me', q: 'cold' })).toEqual(['task', 'list', { scope: 'to_me', q: 'cold' }]);
    expect(taskListKey({ scope: 'by_me' })).not.toEqual(taskListKey({ scope: 'to_me' }));
  });
});

describe('the writes as outbox entries', () => {
  it('creates with the trimmed words, and leaves the notes out when there are none', () => {
    const entry = createEntry(VALUES);
    expect(entry).toEqual({
      module: 'task',
      kind: CREATE_KIND,
      method: 'POST',
      path: BASE,
      body: {
        title: 'Check the cold room',
        assign_to: 'TEST0011',
        start_date: '2026-11-20',
        due_date: '2026-11-22',
        priority: 'High',
        notes: 'Take the log book.',
      },
    });
    expect(createBody({ ...VALUES, notes: '   ' })).not.toHaveProperty('notes');
  });

  it('edits with only what changed, to the task\'s own path', () => {
    expect(updateEntry(12, { due_date: '2026-11-23' })).toEqual({
      module: 'task',
      kind: UPDATE_KIND,
      method: 'PATCH',
      path: '/tasks/12',
      body: { due_date: '2026-11-23' },
    });
  });

  it('changes the status with the API\'s own spelling, without a start time (the Undo window adds it)', () => {
    const entry = statusEntry(12, 'Canceled');
    expect(entry).toEqual({ module: 'task', kind: STATUS_KIND, method: 'PATCH', path: '/tasks/12/status', body: { status: 'Canceled' } });
    expect(entry).not.toHaveProperty('notBefore');
  });

  it('deletes a task, adds a comment and removes one', () => {
    expect(deleteEntry(12)).toMatchObject({ kind: DELETE_KIND, method: 'DELETE', path: '/tasks/12' });
    expect(commentAddEntry(12, 'On my way')).toEqual({
      module: 'task',
      kind: COMMENT_ADD_KIND,
      method: 'POST',
      path: '/tasks/12/comments',
      body: { body: 'On my way' },
    });
    expect(commentRemoveEntry(12, 77)).toMatchObject({ kind: COMMENT_REMOVE_KIND, method: 'DELETE', path: '/tasks/12/comments/77' });
  });
});

describe('changedFields', () => {
  const original: TaskFields = {
    title: 'Check the cold room',
    assign_to: 'TEST0011',
    start_date: '2026-11-20',
    due_date: '2026-11-22',
    priority: 'High',
    notes: 'Take the log book.',
  };

  it('is empty when nothing differs, even by spaces', () => {
    expect(changedFields(original, { ...original, title: ' Check the cold room ' })).toEqual({});
  });

  it('lists only the fields that differ', () => {
    expect(changedFields(original, { ...original, due_date: '2026-11-25', priority: 'Low', notes: '' })).toEqual({
      due_date: '2026-11-25',
      priority: 'Low',
      notes: '',
    });
  });
});

describe('the notice keys', () => {
  it('refreshes the lists, the counts, the task and its thread, and the Inbox counts and Home summary', () => {
    const notice = { module: 'task', entity: 'task', id: 12, action: 'status_changed', version: 4 };
    expect(taskNoticeKeys(notice)).toEqual([
      ['task', 'list'],
      ['task', 'counts'],
      ['task', 'detail', 12],
      ['task', 'comments', 12],
      ['notification', 'counts'],
      ['home', 'summary'],
    ]);
  });

  it('answers a comment notice, whose id is the task\'s, with that task\'s thread', () => {
    expect(taskNoticeKeys({ module: 'task', entity: 'comment', id: '12', action: 'created', version: 5 })).toContainEqual(['task', 'comments', 12]);
  });

  it('refreshes every task when the notice names none', () => {
    expect(taskNoticeKeys({ module: 'task', entity: 'task', id: null, action: 'updated', version: 6 })).toContainEqual(taskKeys.all());
  });
});
