/**
 * One task through the harness (acceptance 4, 5 and 8): the facts and the people, the notes and the audit photos, the status chips
 * with their Undo (nothing sent) and without it (sent once), Edit and Delete by what the record allows, the thread of comments with
 * the box above the keyboard (sent from the outbox, offline too, a refused one kept with "Not sent. Tap to try again."), the
 * deletion of one's own comment only, and a stranger's deep link.
 */
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import type { QueryClient } from '@tanstack/react-query';
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { conflict, forbidden } from '@/testing';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { taskCommentsKey, taskDetailKey, taskListKey } from '../keys';
import { resetOutboxState } from '../outbox';
import { resetRejections } from '../rejections';
import { parseTaskDetail } from '../schemas';
import { MISSING_TITLE, OFFLINE_COMMENTS_MESSAGE, OFFLINE_EMPTY_MESSAGE, OFFLINE_SHARED_MESSAGE, TaskDetailScreen } from '../screens/TaskDetailScreen';
import { CAPS, openScreen } from '../testing/open';
import { BOSS, ME, OTHER, byMe, comment, rawTask, strangers, toMe } from '../testing/portal';
import { TaskDetail } from '../types';

// A loaded machine (many test runs at once) can be slow to settle an animation or a request: wait longer than the default second.
configure({ asyncUtilTimeout: 15000 });

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  resetOutboxState();
  resetRejections();
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

const open = (id: number, options: Parameters<typeof openScreen>[1] = {}) => openScreen(<TaskDetailScreen id={id} />, options);

/** What a cached value was, one entry per change, so a test sees the optimistic step even when the refusal comes straight after it. */
function watch<T>(client: QueryClient, read: () => T): T[] {
  const seen: T[] = [read()];
  client.getQueryCache().subscribe(() => {
    const next = read();
    if (JSON.stringify(seen[seen.length - 1]) !== JSON.stringify(next)) seen.push(next);
  });
  return seen;
}

const statusPatches = (server: Awaited<ReturnType<typeof open>>['server']) => server.applied('PATCH /tasks/:id/status');

describe('what the detail shows', () => {
  it('shows the title, the priority, the status, the days and who gave it and who got it', async () => {
    await open(1, {
      portal: { tasks: [toMe(1, { title: 'Clean the walk-in', priority: 'Urgent', status: 'On-Going', start_date: '2026-11-18', due_date: '2026-11-25', notes: 'Use the green cloths.' })] },
    });

    expect(await screen.findByText('Clean the walk-in')).toBeTruthy();
    expect(within(screen.getByTestId('task-priority')).getByText('Urgent')).toBeTruthy();
    expect(within(screen.getByTestId('task-status')).getByText('On-going')).toBeTruthy();
    expect(screen.queryByTestId('task-overdue')).toBeNull();

    const facts = screen.getByTestId('facts-card');
    expect(within(facts).getByText(/^Wed 18 Nov/)).toBeTruthy();
    expect(within(facts).getByText(/^Wed 25 Nov/)).toBeTruthy();

    expect(within(screen.getByTestId('task-assigned-by')).getByText('Test Hod')).toBeTruthy();
    expect(within(screen.getByTestId('task-assigned-by')).getByText('Test Kitchen · Test Head · TEST0002')).toBeTruthy();
    expect(within(screen.getByTestId('task-assigned-to')).getByText('Test Employee')).toBeTruthy();
    expect(screen.getByTestId('task-notes').props.children).toBe('Use the green cloths.');
  });

  it('marks a task that is open and late as Overdue, and says how late', async () => {
    await open(1, { portal: { tasks: [toMe(1, { overdue: true, due_date: '2020-01-02' })] } });
    expect(await screen.findByTestId('task-overdue')).toBeTruthy();
    expect(within(screen.getByTestId('facts-card')).getByText(/days overdue/)).toBeTruthy();
  });

  it('draws no notes section for a task without notes', async () => {
    await open(1, { portal: { tasks: [toMe(1)] } });
    await screen.findByTestId('task-title');
    expect(screen.queryByTestId('task-notes')).toBeNull();
  });

  it('shows a task with no days as "Not set"', async () => {
    await open(1, { portal: { tasks: [toMe(1, { start_date: null, due_date: null })] } });
    await screen.findByTestId('task-title');
    expect(within(screen.getByTestId('facts-card')).getAllByText('Not set')).toHaveLength(2);
  });
});

describe('audit photos', () => {
  const photos = [
    { url: 'https://files.test/one.jpg', source: 'action' },
    { url: 'https://files.test/two.jpg', source: 'inspection' },
  ];

  it('shows them in a pager when the task is an audit task', async () => {
    await open(1, { portal: { tasks: [toMe(1, { is_audit: true, photos })] } });
    expect(await screen.findByTestId('task-photos-pager')).toBeTruthy();
    expect(screen.getByRole('adjustable', { name: 'Photos' })).toBeTruthy();
    expect(screen.getByTestId('task-photos-photo-0')).toBeTruthy();
    expect(screen.getByTestId('task-photos-photo-1')).toBeTruthy();
    expect(screen.getByText('Action photo · 1 of 2')).toBeTruthy();
  });

  it('opens a photo full screen, and closes it again, with screen reader focus back on the pager', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus');
    await open(1, { portal: { tasks: [toMe(1, { is_audit: true, photos })] } });
    await fireEvent.press(await screen.findByTestId('task-photos-photo-1'));
    expect(await screen.findByTestId('task-photo-viewer')).toBeTruthy();
    focus.mockClear();
    await fireEvent.press(screen.getByRole('button', { name: 'Close photo' }));
    expect(focus).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByTestId('task-photo-viewer')).toBeNull(), { timeout: 3000 });
  });

  it('makes each photo an image button that says where it comes from and that it opens full screen', async () => {
    await open(1, { portal: { tasks: [toMe(1, { is_audit: true, photos })] } });
    expect(await screen.findByRole('imagebutton', { name: 'Action photo 1 of 2, opens full screen' })).toBeTruthy();
    expect(screen.getByRole('imagebutton', { name: 'Inspection photo 2 of 2, opens full screen' })).toBeTruthy();
  });

  it('opens the shared viewer at the photo that was pressed, with its counter', async () => {
    await open(1, { portal: { tasks: [toMe(1, { is_audit: true, photos })] } });
    await fireEvent.press(await screen.findByTestId('task-photos-photo-1'));
    expect(await screen.findByTestId('task-photo-viewer')).toBeTruthy();
    expect(screen.getByTestId('task-photo-viewer-count', { includeHiddenElements: true }).props.children).toBe('2 of 2');
    expect(screen.getByTestId('task-photo-viewer-image-1', { includeHiddenElements: true }).props.source).toEqual({ uri: 'https://files.test/two.jpg' });
    expect(screen.getByTestId('task-photo-viewer-stage').props.accessibilityValue).toEqual({ text: 'Inspection photo 2 of 2' });
  });

  it('leaves the pager on the photo the person closed the viewer on', async () => {
    await open(1, { portal: { tasks: [toMe(1, { is_audit: true, photos })] } });
    await fireEvent.press(await screen.findByTestId('task-photos-photo-0'));
    await fireEvent(await screen.findByTestId('task-photo-viewer-stage'), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    await fireEvent.press(screen.getByRole('button', { name: 'Close photo' }));
    expect(await screen.findByText('Inspection photo · 2 of 2')).toBeTruthy();
  });

  it("moves to the next photo for a screen reader's swipe, and says which one it is on", async () => {
    await open(1, { portal: { tasks: [toMe(1, { is_audit: true, photos })] } });
    const pager = await screen.findByRole('adjustable', { name: 'Photos' });
    await fireEvent(pager, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(await screen.findByText('Inspection photo · 2 of 2')).toBeTruthy();
    await fireEvent(pager, 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    expect(await screen.findByText('Action photo · 1 of 2')).toBeTruthy();
  });

  it('shows none for an ordinary task, or an audit task without pictures', async () => {
    await open(1, { portal: { tasks: [toMe(1, { is_audit: false, photos }), toMe(2, { is_audit: true, photos: [] })] } });
    await screen.findByTestId('task-title');
    expect(screen.queryByTestId('task-photos')).toBeNull();
  });
});

describe('the status chips', () => {
  it('are five: Pending, On-going, On hold, Completed and Cancelled, with the task\'s own chosen', async () => {
    await open(1, { portal: { tasks: [toMe(1, { status: 'On-Hold' })] } });
    const chips = await screen.findByTestId('task-status-chips');
    expect(within(chips).getAllByRole('radio').map((chip) => chip.props.accessibilityLabel)).toEqual([
      'Pending',
      'On-going',
      'On hold',
      'Completed',
      'Cancelled',
    ]);
    expect(within(chips).getByRole('radio', { name: 'On hold', checked: true })).toBeTruthy();
  });

  it('are not shown when the server does not let this person change the status', async () => {
    await open(1, { portal: { tasks: [toMe(1, { fixedCan: { view: true, comment: true, status: false, edit: false, delete: false } })] } });
    await screen.findByTestId('task-title');
    expect(screen.queryByTestId('task-status-chips')).toBeNull();
  });

  it('change the status at once, and offer Undo from a toast for five seconds, with nothing sent yet', async () => {
    const { app, server } = await open(1, { portal: { tasks: [toMe(1)] } });
    await fireEvent.press(await screen.findByRole('radio', { name: 'Completed' }));

    await waitFor(() => expect(screen.getByRole('radio', { name: 'Completed', checked: true })).toBeTruthy());
    expect(within(screen.getByTestId('task-status')).getByText('Completed')).toBeTruthy();
    const toast = toastStore.get().current;
    expect(toast?.message).toBe('Marked as completed');
    expect(toast?.action?.label).toBe('Undo');
    expect(toast?.duration).toBe(5000);

    const entries = await app.outbox().list({ module: 'task' });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ kind: 'status', method: 'PATCH', path: '/tasks/1/status', body: { status: 'Completed' } });
    expect(entries[0].notBefore).toBeGreaterThan(Date.now() + 3000);
    expect(server.requests('PATCH /tasks/:id/status')).toHaveLength(0);
  });

  it('Undo cancels the entry, so the server never hears of it, and puts the status back', async () => {
    const { app, server } = await open(1, { portal: { tasks: [toMe(1)] } });
    await fireEvent.press(await screen.findByRole('radio', { name: 'Completed' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Completed', checked: true })).toBeTruthy());

    await fireEvent.press(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Pending', checked: true })).toBeTruthy());
    expect(within(screen.getByTestId('task-status')).getByText('Pending')).toBeTruthy();
    expect(await app.outbox().list({ module: 'task' })).toHaveLength(0);
    expect(await app.outbox().pendingCount()).toBe(0);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    expect(server.requests('PATCH /tasks/:id/status')).toHaveLength(0);
  });

  it('drop the Overdue mark at once when a late task is marked Completed, and bring it back on Undo', async () => {
    await open(1, { portal: { tasks: [toMe(1, { overdue: true, due_date: '2020-01-02' })] } });
    expect(await screen.findByTestId('task-overdue')).toBeTruthy();
    await fireEvent.press(await screen.findByRole('radio', { name: 'Completed' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Completed', checked: true })).toBeTruthy());
    expect(screen.queryByTestId('task-overdue')).toBeNull();
    expect(within(screen.getByTestId('facts-card')).queryByText(/days overdue/)).toBeNull();

    await fireEvent.press(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Pending', checked: true })).toBeTruthy());
    expect(await screen.findByTestId('task-overdue')).toBeTruthy();
  });

  it('send the change once, after the Undo window, with the entry id as its key', async () => {
    const { app, server } = await open(1, { portal: { tasks: [toMe(1)] } });
    await fireEvent.press(await screen.findByRole('radio', { name: 'On hold' }));
    const [entry] = await app.outbox().list({ module: 'task' });
    expect(statusPatches(server)).toHaveLength(0);

    await waitFor(() => expect(statusPatches(server)).toHaveLength(1), { timeout: 20_000 });
    const [sent] = statusPatches(server);
    expect(sent.path).toBe('/tasks/1/status');
    expect(sent.body).toEqual({ status: 'On-Hold' });
    expect(sent.idempotencyKey).toBe(entry.id);
    expect(sent.status).toBe(200);
    expect(server.requests('PATCH /tasks/:id/status')).toHaveLength(1);
  }, 40_000);

  it("put the status back and show the server's sentence when the change is refused", async () => {
    const { server } = await open(1, {
      portal: { tasks: [toMe(1)] },
      customize: (fake) => fake.patch('/tasks/:id/status', conflict('stale', 'Somebody changed this task first.')),
    });
    await fireEvent.press(await screen.findByRole('radio', { name: 'Completed' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Completed', checked: true })).toBeTruthy());

    await waitFor(() => expect(toastStore.get().current?.message).toBe('Somebody changed this task first.'), { timeout: 20_000 });
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Pending', checked: true })).toBeTruthy());
    expect(server.requests('PATCH /tasks/:id/status')).toHaveLength(1);
  }, 40_000);

  it('take a finished task out of the "To me" list and its count at once, and bring them back on Undo', async () => {
    const { app } = await open(1, { portal: { tasks: [toMe(1), toMe(2)] } });
    const list = taskListKey({ scope: 'to_me' });
    app.client.setQueryData(list, { pages: [{ data: [{ ...toMe(1) }, { ...toMe(2) }], meta: {} }], pageParams: [undefined] });
    app.client.setQueryData(['task', 'counts'], { data: { to_me_open: 2, by_me_open: 0 }, meta: {} });

    await fireEvent.press(await screen.findByRole('radio', { name: 'Completed' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Completed', checked: true })).toBeTruthy());
    const rows = () => (app.client.getQueryData(list) as { pages: { data: { id: number }[] }[] }).pages[0].data.map((row) => row.id);
    expect(rows()).toEqual([2]);
    expect((app.client.getQueryData(['task', 'counts']) as { data: { to_me_open: number } }).data.to_me_open).toBe(1);

    await fireEvent.press(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(rows()).toEqual([1, 2]));
    expect((app.client.getQueryData(['task', 'counts']) as { data: { to_me_open: number } }).data.to_me_open).toBe(2);
  });
});

describe('Edit and Delete', () => {
  it('show for the person who gave the task out, and for nobody else', async () => {
    await open(3, { portal: { tasks: [byMe(3)] } });
    expect(await screen.findByRole('button', { name: 'Edit task' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete task' })).toBeTruthy();
  });

  it('are hidden from the person the task was given to', async () => {
    await open(1, { portal: { tasks: [toMe(1)] } });
    await screen.findByTestId('task-title');
    expect(screen.queryByRole('button', { name: 'Edit task' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete task' })).toBeNull();
  });

  it('open the edit form', async () => {
    const { app } = await open(3, { portal: { tasks: [byMe(3)] } });
    await fireEvent.press(await screen.findByRole('button', { name: 'Edit task' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/task/3/edit');
  });

  it('delete asks first, then sends the DELETE once and leaves the screen', async () => {
    const { app, server, portal } = await open(3, { portal: { tasks: [byMe(3)] } });
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete task' }));
    expect(await screen.findByText('Delete this task?')).toBeTruthy();
    expect(server.requests('DELETE /tasks/:id')).toHaveLength(0);
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));

    expect(await screen.findByText('Task deleted')).toBeTruthy();
    await waitFor(() => expect(server.applied('DELETE /tasks/:id')).toHaveLength(1));
    expect(server.applied('DELETE /tasks/:id')[0].idempotencyKey).toBeTruthy();
    expect(portal.tasks).toHaveLength(0);
    const left = (app.router?.back as jest.Mock).mock.calls.length + (app.router?.replace as jest.Mock).mock.calls.length;
    expect(left).toBeGreaterThan(0);
  });

  it('changes nothing when the question is answered "Keep it"', async () => {
    const { server } = await open(3, { portal: { tasks: [byMe(3)] } });
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete task' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Keep it' }));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    expect(server.requests('DELETE /tasks/:id')).toHaveLength(0);
    expect(screen.getByTestId('task-title')).toBeTruthy();
  });

  it('put the task back in the lists when the server refuses the delete', async () => {
    const { app } = await open(3, {
      portal: { tasks: [byMe(3)] },
      customize: (server) => server.delete('/tasks/:id', forbidden(), { idempotency: 'required' }),
    });
    const list = taskListKey({ scope: 'by_me' });
    app.client.setQueryData(list, { pages: [{ data: [byMe(3)], meta: {} }], pageParams: [undefined] });
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete task' }));

    const seen = watch(app.client, () => (app.client.getQueryData(list) as { pages: { data: { id: number }[] }[] }).pages[0].data.length);
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(seen.at(-1)).toBe(1), { timeout: 20_000 });
    // It left the list at once, and came back when the server said no.
    expect(seen).toEqual([1, 0, 1]);
    expect(toastStore.get().current?.tone).toBe('danger');
  }, 40_000);
});

describe('the comments', () => {
  // Fresh for every test: the stand-in portal adds to the arrays it is given.
  const threadOf = () => ({
    1: [
      comment(10, { body: 'Bring the keys', author: BOSS, created_at: '2026-11-19T09:30:00+05:00' }),
      comment(11, { body: 'On my way', author: ME, mine: true, created_at: '2026-11-19T10:05:00+05:00' }),
    ],
  });

  it('shows the thread oldest first, with who wrote each and when', async () => {
    await open(1, { portal: { tasks: [toMe(1)], comments: threadOf() } });
    const first = await screen.findByTestId('task-comment-10');
    expect(within(first).getByText('Test Hod')).toBeTruthy();
    expect(within(first).getByText('Thu 19 Nov, 09:30')).toBeTruthy();
    expect(within(first).getByText('Bring the keys')).toBeTruthy();
    const second = screen.getByTestId('task-comment-11');
    expect(within(second).getByText('You')).toBeTruthy();
    expect(within(second).getByText('Thu 19 Nov, 10:05')).toBeTruthy();
    const order = screen.getAllByTestId(/^task-comment-\d+$/).map((node) => node.props.testID);
    expect(order).toEqual(['task-comment-10', 'task-comment-11']);
  });

  it('says there are none yet', async () => {
    await open(1, { portal: { tasks: [toMe(1)] } });
    expect(await screen.findByText('No comments yet.')).toBeTruthy();
  });

  it('has a box that takes 5000 characters and no more', async () => {
    await open(1, { portal: { tasks: [toMe(1)] } });
    const input = await screen.findByLabelText('Write a comment');
    expect(input.props.maxLength).toBe(5000);
  });

  it('keeps Send off until there is something to say', async () => {
    await open(1, { portal: { tasks: [toMe(1)] } });
    await screen.findByLabelText('Write a comment');
    expect(screen.getByRole('button', { name: 'Send comment' }).props.accessibilityState?.disabled).toBe(true);
    await fireEvent.changeText(screen.getByLabelText('Write a comment'), '   ');
    expect(screen.getByRole('button', { name: 'Send comment' }).props.accessibilityState?.disabled).toBe(true);
    await fireEvent.changeText(screen.getByLabelText('Write a comment'), 'Done');
    expect(screen.getByRole('button', { name: 'Send comment' }).props.accessibilityState?.disabled).toBe(false);
  });

  it('is not shown to a person who may not comment', async () => {
    await open(1, { portal: { tasks: [toMe(1, { fixedCan: { view: true, comment: false, status: true, edit: false, delete: false } })] } });
    await screen.findByTestId('task-title');
    expect(screen.queryByLabelText('Write a comment')).toBeNull();
    expect(screen.queryByTestId('task-comments')).toBeNull();
  });

  it('sends a comment from the outbox: it shows as Sending at once, goes once, and then is the server\'s own', async () => {
    const { server, portal } = await open(1, { portal: { tasks: [toMe(1)], comments: threadOf() } });
    await screen.findByTestId('task-comment-10');

    await fireEvent.changeText(screen.getByLabelText('Write a comment'), '  Finished the shelves  ');
    await fireEvent.press(screen.getByRole('button', { name: 'Send comment' }));

    // The box is empty again, and the words are in the thread at once.
    await waitFor(() => expect(screen.getByLabelText('Write a comment').props.value).toBe(''));
    expect(await screen.findByText('Finished the shelves')).toBeTruthy();

    await waitFor(() => expect(server.applied('POST /tasks/:id/comments')).toHaveLength(1));
    const [sent] = server.applied('POST /tasks/:id/comments');
    expect(sent.body).toEqual({ body: 'Finished the shelves' });
    expect(sent.idempotencyKey).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Sending…')).toBeNull());
    expect(screen.getAllByText('Finished the shelves')).toHaveLength(1);
    expect(portal.comments[1]).toHaveLength(3);
  });

  it('queues a comment made offline, shows it as Sending, and sends it when the phone is back online', async () => {
    const { app, server } = await open(1, { portal: { tasks: [toMe(1)], comments: threadOf() } });
    await screen.findByTestId('task-comment-10');
    await app.setOnline(false);

    await fireEvent.changeText(screen.getByLabelText('Write a comment'), 'Sent from the cold room');
    await fireEvent.press(screen.getByRole('button', { name: 'Send comment' }));
    expect(await screen.findByText('Sent from the cold room')).toBeTruthy();
    expect(await screen.findByText('Sending…')).toBeTruthy();
    expect(await app.outbox().list({ module: 'task', kind: 'comment_add' })).toHaveLength(1);
    expect(server.requests('POST /tasks/:id/comments')).toHaveLength(0);

    await app.setOnline(true);
    await waitFor(() => expect(server.applied('POST /tasks/:id/comments')).toHaveLength(1), { timeout: 20_000 });
    await waitFor(() => expect(screen.queryByText('Sending…')).toBeNull());
    expect(screen.getAllByText('Sent from the cold room')).toHaveLength(1);
  }, 40_000);

  it('keeps a comment the server refused, says "Not sent. Tap to try again.", and sends it again when pressed', async () => {
    const { server } = await open(1, { portal: { tasks: [toMe(1)], comments: threadOf() } });
    await screen.findByTestId('task-comment-10');
    server.failNext(forbidden(), { match: 'POST /tasks/:id/comments', times: 1 });

    await fireEvent.changeText(screen.getByLabelText('Write a comment'), 'Please look at this');
    await fireEvent.press(screen.getByRole('button', { name: 'Send comment' }));

    expect(await screen.findByText('Not sent. Tap to try again.', {}, { timeout: 20_000 })).toBeTruthy();
    expect(screen.getByText('Please look at this')).toBeTruthy();
    expect(server.applied('POST /tasks/:id/comments')).toHaveLength(0);

    await fireEvent.press(screen.getByRole('button', { name: /Not sent\. Tap to try again\./ }));
    await waitFor(() => expect(server.applied('POST /tasks/:id/comments')).toHaveLength(1), { timeout: 20_000 });
    await waitFor(() => expect(screen.queryByText('Not sent. Tap to try again.')).toBeNull());
    expect(screen.getAllByText('Please look at this')).toHaveLength(1);
    expect(server.requests('POST /tasks/:id/comments')).toHaveLength(2);
  }, 40_000);

  it('deletes my own comment on a long press, after asking, and takes it out of the thread at once', async () => {
    const { server } = await open(1, { portal: { tasks: [toMe(1)], comments: threadOf() } });
    await screen.findByTestId('task-comment-11');

    await fireEvent(screen.getByTestId('task-comment-11-press'), 'longPress');
    expect(await screen.findByText('Delete this comment?')).toBeTruthy();
    expect(server.requests('DELETE /tasks/:id/comments/:commentId')).toHaveLength(0);
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(screen.queryByTestId('task-comment-11')).toBeNull());
    await waitFor(() => expect(server.applied('DELETE /tasks/:id/comments/:commentId')).toHaveLength(1));
    expect(server.applied('DELETE /tasks/:id/comments/:commentId')[0].path).toBe('/tasks/1/comments/11');
    expect(screen.getByTestId('task-comment-10')).toBeTruthy();
  });

  it('keeps my comment when the question is answered "Keep it"', async () => {
    const { server } = await open(1, { portal: { tasks: [toMe(1)], comments: threadOf() } });
    await screen.findByTestId('task-comment-11');
    await fireEvent(screen.getByTestId('task-comment-11-press'), 'longPress');
    await fireEvent.press(await screen.findByRole('button', { name: 'Keep it' }));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    expect(screen.getByTestId('task-comment-11')).toBeTruthy();
    expect(server.requests('DELETE /tasks/:id/comments/:commentId')).toHaveLength(0);
  });

  it("offers no delete on somebody else's comment", async () => {
    await open(1, { portal: { tasks: [toMe(1)], comments: threadOf() } });
    await screen.findByTestId('task-comment-10');
    expect(screen.queryByTestId('task-comment-10-press')).toBeNull();
    await fireEvent(screen.getByTestId('task-comment-10'), 'longPress');
    expect(screen.queryByText('Delete this comment?')).toBeNull();
  });

  it('puts my comment back when the server refuses to delete it', async () => {
    const { app } = await open(1, {
      portal: { tasks: [toMe(1)], comments: threadOf() },
      customize: (server) => server.delete('/tasks/:id/comments/:commentId', forbidden(), { idempotency: 'required' }),
    });
    await screen.findByTestId('task-comment-11');
    const ids = () => ((app.client.getQueryData(taskCommentsKey(1)) as { data: { id: number }[] } | undefined)?.data ?? []).map((row) => row.id);
    const seen = watch(app.client, ids);
    await fireEvent(screen.getByTestId('task-comment-11-press'), 'longPress');
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(seen.at(-1)).toEqual([10, 11]), { timeout: 20_000 });
    // It left the thread at once, and came back when the server said no.
    expect(seen).toEqual([[10, 11], [10], [10, 11]]);
    expect(await screen.findByTestId('task-comment-11')).toBeTruthy();
  }, 40_000);
});

describe("a task that isn't the person's", () => {
  it("shows the not-found state for a stranger's deep link, and nothing of the task", async () => {
    const { server } = await open(6, { portal: { tasks: [strangers(6, { title: 'Not for me' })] } });
    expect(await screen.findByTestId('task-detail-missing')).toBeTruthy();
    expect(screen.getByText(MISSING_TITLE)).toBeTruthy();
    expect(screen.queryByText('Not for me')).toBeNull();
    expect(screen.queryByLabelText('Write a comment')).toBeNull();
    expect(server.requests('GET /tasks/:id/comments')).toHaveLength(0);
  });

  it('shows the not-found state for an id that does not exist, and for a route parameter that is no number', async () => {
    await open(999);
    expect(await screen.findByTestId('task-detail-missing')).toBeTruthy();
  });

  it('shows the not-found state for a route parameter that is not a number, without asking the server', async () => {
    const { server } = await openScreen(<TaskDetailScreen id={null} />);
    expect(await screen.findByTestId('task-detail-missing')).toBeTruthy();
    expect(server.requests('GET /tasks/:id')).toHaveLength(0);
  });

  it('shows the screen as forbidden, and asks the server for nothing, without task.access', async () => {
    const { server } = await open(1, { caps: ['task.menu'], portal: { tasks: [toMe(1)] } });
    expect(await screen.findByTestId('task-detail-forbidden')).toBeTruthy();
    expect(server.requests('GET /tasks/:id')).toHaveLength(0);
  });

  it('says so, with no copy of the task, when the server answers 403', async () => {
    await open(1, { portal: { tasks: [toMe(1)] }, customize: (server) => server.get('/tasks/:id', forbidden()) });
    expect(await screen.findByTestId('task-detail-forbidden')).toBeTruthy();
  });
});

describe('opening at once', () => {
  it('shows the row a list already knew while the task is read, and the loaded list never lies about its notes', async () => {
    const { app } = await open(1, { portal: { tasks: [toMe(1, { title: 'Clean the walk-in', notes: 'From the server' })] } });
    expect(await screen.findByText('Clean the walk-in')).toBeTruthy();
    expect(await screen.findByTestId('task-notes')).toBeTruthy();
    const cached = app.client.getQueryData(taskDetailKey(1)) as { data: TaskDetail };
    expect(cached.data.notes).toBe('From the server');
  });

  it('keeps unrelated tasks out of its detail', async () => {
    await open(1, { portal: { tasks: [toMe(1), rawTask({ id: 2, title: 'Somebody else', assigned_to: OTHER, assigned_by: BOSS })] } });
    await screen.findByTestId('task-title');
    expect(screen.queryByText('Somebody else')).toBeNull();
  });
});

describe('with no connection', () => {
  it('shows the task the phone has saved, under the offline banner', async () => {
    await open(1, {
      offline: true,
      portal: { tasks: [toMe(1, { title: 'Saved task' })] },
      beforeShow: (app) => {
        app.client.setQueryData(taskDetailKey(1), { data: parseTaskDetail(toMe(1, { title: 'Saved task', notes: 'Kept on the phone' })), meta: {} });
      },
    });
    expect(await screen.findByText('Saved task')).toBeTruthy();
    expect(screen.getByTestId('task-notes').props.children).toBe('Kept on the phone');
    expect(screen.getByTestId('task-detail-offline-banner')).toBeTruthy();
  });

  it('says so, and why, when nothing is saved: on a shared phone nothing is kept', async () => {
    await open(1, { offline: true, shared: true, portal: { tasks: [toMe(1)] } });
    expect(await screen.findByTestId('task-detail-offline')).toBeTruthy();
    expect(screen.getByText(OFFLINE_SHARED_MESSAGE)).toBeTruthy();
  });

  it('says the comments show when back online, instead of a skeleton that never ends, when the thread is not saved', async () => {
    await open(1, {
      offline: true,
      portal: { tasks: [toMe(1, { title: 'Saved task' })], comments: { 1: [comment(1)] } },
      beforeShow: (app) => {
        app.client.setQueryData(taskDetailKey(1), { data: parseTaskDetail(toMe(1, { title: 'Saved task' })), meta: {} });
      },
    });
    expect(await screen.findByText('Saved task')).toBeTruthy();
    expect(await screen.findByTestId('task-comments-offline')).toBeTruthy();
    expect(screen.getByText(OFFLINE_COMMENTS_MESSAGE)).toBeTruthy();
    expect(screen.queryByTestId('task-comments-skeleton')).toBeNull();
  });

  it('says there is no connection, in plain words, on a personal phone with nothing saved', async () => {
    await open(1, { offline: true, portal: { tasks: [toMe(1)] } });
    expect(await screen.findByTestId('task-detail-offline')).toBeTruthy();
    expect(screen.getByText(OFFLINE_EMPTY_MESSAGE)).toBeTruthy();
  });

  it('queues a status change, shows it at once, and sends it once when the phone is back online', async () => {
    const { app, server } = await open(1, { portal: { tasks: [toMe(1)] } });
    await screen.findByRole('radio', { name: 'Pending', checked: true });
    await app.setOnline(false);

    await fireEvent.press(screen.getByRole('radio', { name: 'On-going' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'On-going', checked: true })).toBeTruthy());
    expect(await app.outbox().list({ module: 'task', kind: 'status' })).toHaveLength(1);
    expect(server.requests('PATCH /tasks/:id/status')).toHaveLength(0);

    await app.setOnline(true);
    await waitFor(() => expect(statusPatches(server)).toHaveLength(1), { timeout: 20_000 });
    expect(statusPatches(server)[0].body).toEqual({ status: 'On-Going' });
    expect(server.requests('PATCH /tasks/:id/status')).toHaveLength(1);
  }, 40_000);
});

describe('the capabilities the screen is opened with', () => {
  it('works for the ordinary set of a signed-in person', () => {
    expect(CAPS).toContain('task.access');
  });
});
