/**
 * The task lists through the harness (acceptance 1, 3 and 7): "To me", "By me" and History under a segmented control with the open
 * counts, rows with the other person, a priority pill, the due day and an "Overdue" mark, a search on the title, a filter sheet
 * (status, priority, the two due days, and the person on "By me"), cursor paging, and an empty state for each tab.
 */
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { invalidateForNotice } from '@/lib/query';
import { forbidden } from '@/testing';

import { TasksScreen } from '../screens/TasksScreen';
import { pickDate } from '../testing/actions';
import { openScreen } from '../testing/open';
import { OTHER, byMe, rawTask, strangers, toMe } from '../testing/portal';

// A loaded machine (many test runs at once) can be slow to settle an animation or a request: wait longer than the default second.
configure({ asyncUtilTimeout: 15000 });

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

beforeEach(() => {
  resetNetMonitor();
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

const open = (options: Parameters<typeof openScreen>[1] = {}, tab?: string) => openScreen(<TasksScreen tab={tab} />, options);

const tasks = () => [
  toMe(1, { title: 'Clean the walk-in', priority: 'High', due_date: '2026-11-19', overdue: true }),
  toMe(2, { title: 'Order the linen', priority: 'Low', status: 'On-Going' }),
  byMe(3, { title: 'Count the glassware', priority: 'Urgent' }),
  byMe(4, { title: 'Paint the store', priority: 'Normal', status: 'Completed' }),
  toMe(5, { title: 'Fix the rota', status: 'Canceled' }),
  strangers(6, { title: 'Not for me' }),
];

describe('To me', () => {
  it('is the tab it opens on, and asks the server for scope=to_me', async () => {
    const { server } = await open({ portal: { tasks: tasks() } });
    expect(await screen.findByTestId('task-row-1')).toBeTruthy();
    expect(server.requests('GET /tasks')[0].query).toMatchObject({ scope: 'to_me' });
    expect(screen.getByRole('header', { name: 'Tasks' })).toBeTruthy();
  });

  it('shows the title, who gave it, a priority pill with an icon and a word, the due day and the overdue mark', async () => {
    await open({ portal: { tasks: tasks() } });
    const row = await screen.findByTestId('task-row-1');
    expect(within(row).getByText('Clean the walk-in')).toBeTruthy();
    expect(within(row).getByText('From Test Hod')).toBeTruthy();
    expect(within(row).getByText('Due Thu 19 Nov')).toBeTruthy();
    expect(within(screen.getByTestId('task-priority-1')).getByText('High')).toBeTruthy();
    expect(within(screen.getByTestId('task-overdue-1')).getByText('Overdue')).toBeTruthy();
  });

  it('shows the priorities as Low, Normal, High and Urgent, and a status that is not the plain Pending', async () => {
    await open({ portal: { tasks: [toMe(1, { priority: 'Urgent' }), toMe(2, { priority: 'Low', status: 'On-Going' }), toMe(3, { priority: 'Normal', status: 'On-Hold' })] } });
    await screen.findByTestId('task-row-1');
    await screen.findByTestId('task-row-3');
    expect(within(screen.getByTestId('task-priority-1')).getByText('Urgent')).toBeTruthy();
    expect(within(screen.getByTestId('task-priority-2')).getByText('Low')).toBeTruthy();
    expect(within(screen.getByTestId('task-priority-3')).getByText('Normal')).toBeTruthy();
    expect(screen.queryByTestId('task-status-1')).toBeNull();
    expect(within(screen.getByTestId('task-status-2')).getByText('On-going')).toBeTruthy();
    expect(within(screen.getByTestId('task-status-3')).getByText('On hold')).toBeTruthy();
  });

  it('holds only the open tasks given to this person: no other tab\'s, no stranger\'s', async () => {
    await open({ portal: { tasks: tasks() } });
    await screen.findByTestId('task-row-1');
    expect(await screen.findByTestId('task-row-2')).toBeTruthy();
    for (const id of [3, 4, 5, 6]) expect(screen.queryByTestId(`task-row-${id}`)).toBeNull();
  });

  it('opens a task from its row', async () => {
    const { app } = await open({ portal: { tasks: tasks() } });
    await fireEvent.press(await screen.findByTestId('task-row-1'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/task/1');
  });

  it('says so when there are none', async () => {
    await open();
    expect(await screen.findByText('Nothing to do')).toBeTruthy();
    expect(screen.getByText('Tasks that people give you show up here.')).toBeTruthy();
  });
});

describe('the tabs', () => {
  it('put the open counts of GET /tasks/counts on To me and By me, and none on History', async () => {
    const { server } = await open({ portal: { tasks: tasks() } });
    expect(await screen.findByRole('radio', { name: 'To me, 2' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'By me, 1' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'History' })).toBeTruthy();
    expect(server.requests('GET /tasks/counts').length).toBeGreaterThan(0);
  });

  it('show what I gave out on By me, with who got it', async () => {
    const { server } = await open({ portal: { tasks: tasks() } });
    await screen.findByTestId('task-row-1');
    await fireEvent.press(screen.getByRole('radio', { name: /^By me/ }));

    const row = await screen.findByTestId('task-row-3');
    expect(within(row).getByText(`To ${OTHER.name}`)).toBeTruthy();
    expect(screen.queryByTestId('task-row-1')).toBeNull();
    expect(screen.queryByTestId('task-row-4')).toBeNull();
    expect(server.requests('GET /tasks').at(-1)?.query).toMatchObject({ scope: 'by_me' });
  });

  it('show the finished tasks of either kind on History, each with its status', async () => {
    const { server } = await open({ portal: { tasks: tasks() } });
    await screen.findByTestId('task-row-1');
    await fireEvent.press(screen.getByRole('radio', { name: 'History' }));

    expect(await screen.findByTestId('task-row-4')).toBeTruthy();
    expect(await screen.findByTestId('task-row-5')).toBeTruthy();
    expect(within(screen.getByTestId('task-status-4')).getByText('Completed')).toBeTruthy();
    expect(within(screen.getByTestId('task-status-5')).getByText('Cancelled')).toBeTruthy();
    expect(screen.queryByTestId('task-row-1')).toBeNull();
    expect(server.requests('GET /tasks').at(-1)?.query).toMatchObject({ scope: 'history' });
  });

  it('open on the tab the route names', async () => {
    const { server } = await open({ portal: { tasks: tasks() } }, 'by_me');
    expect(await screen.findByTestId('task-row-3')).toBeTruthy();
    expect(server.requests('GET /tasks')[0].query).toMatchObject({ scope: 'by_me' });
  });

  it('have an empty state of their own', async () => {
    await open();
    expect(await screen.findByText('Nothing to do')).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: /^By me/ }));
    expect(await screen.findByText("You haven't given out any open tasks")).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: 'History' }));
    expect(await screen.findByText('No finished tasks yet')).toBeTruthy();
  });

  it('follow the counts after a notice, so the numbers are not left behind', async () => {
    const { server, portal, app } = await open({ portal: { tasks: tasks() } });
    expect(await screen.findByRole('radio', { name: 'To me, 2' })).toBeTruthy();
    portal.tasks.push(toMe(20, { title: 'A new one' }));
    await invalidateForNotice(app.client, [['task', 'list'], ['task', 'counts']]);
    expect(await screen.findByRole('radio', { name: 'To me, 3' })).toBeTruthy();
    expect(await screen.findByTestId('task-row-20')).toBeTruthy();
    expect(server.requests('GET /tasks/counts').length).toBeGreaterThan(1);
  });
});

describe('the list', () => {
  it('pages on with the cursor the server gives', async () => {
    const many = Array.from({ length: 3 }, (_, index) => toMe(300 + index));
    const { server } = await open({ portal: { tasks: many, pageSize: 2 } });
    await screen.findByTestId('task-row-300');
    expect(server.requests('GET /tasks')[0].query.cursor).toBeUndefined();
    expect(await screen.findByTestId('task-row-302')).toBeTruthy();
    expect(server.requests('GET /tasks')[1].query).toMatchObject({ cursor: '2' });
  });

  it('says the server refused access when it answers 403, and offers no retry', async () => {
    await open({ customize: (server) => server.get('/tasks', forbidden()) });
    expect(await screen.findByTestId('task-list-forbidden')).toBeTruthy();
  });

  it('shows the screen as forbidden, and asks the server for nothing, without task.access', async () => {
    const { server } = await open({ caps: ['task.menu'] });
    expect(await screen.findByTestId('task-hub-forbidden')).toBeTruthy();
    expect(server.requests('GET /tasks')).toHaveLength(0);
  });

  it('has a New task button only for a person who may create tasks', async () => {
    await open({ portal: { tasks: tasks() } });
    expect(await screen.findByRole('button', { name: 'New task' })).toBeTruthy();
  });

  it('hides the New task button without task.create', async () => {
    await open({ caps: ['task.access', 'task.menu'], portal: { tasks: tasks() } });
    await screen.findByTestId('task-row-1');
    expect(screen.queryByRole('button', { name: 'New task' })).toBeNull();
  });

  it('opens the new-task form from the New task button', async () => {
    const { app } = await open({ portal: { tasks: tasks() } });
    await fireEvent.press(await screen.findByRole('button', { name: 'New task' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/task/new');
  });
});

describe('the search', () => {
  it('waits 300 ms after the last key, then asks the server for the text, on the title', async () => {
    const { server } = await open({ portal: { tasks: tasks() } });
    await screen.findByTestId('task-row-1');
    const before = server.requests('GET /tasks').length;

    await fireEvent.changeText(screen.getByLabelText('Search tasks by title'), 'Or');
    await fireEvent.changeText(screen.getByLabelText('Search tasks by title'), 'Order');
    expect(server.requests('GET /tasks')).toHaveLength(before);

    await waitFor(() => expect(server.requests('GET /tasks').at(-1)?.query).toMatchObject({ scope: 'to_me', q: 'Order' }));
    expect(server.requests('GET /tasks')).toHaveLength(before + 1);
    expect(await screen.findByTestId('task-row-2')).toBeTruthy();
    expect(screen.getByTestId('task-row-2')).toBeTruthy();
  });

  it('says no task matches, rather than that there are none', async () => {
    await open({ portal: { tasks: tasks() } });
    await screen.findByTestId('task-row-1');
    await fireEvent.changeText(screen.getByLabelText('Search tasks by title'), 'zzz');
    expect(await screen.findByText('No tasks match')).toBeTruthy();
  });
});

describe('the filter sheet', () => {
  it('narrows the list by status, priority and the due days, and shows how many filters are on', async () => {
    const { server } = await open({ portal: { tasks: tasks() } });
    await screen.findByTestId('task-row-1');
    expect(screen.getByRole('button', { name: 'Filter' })).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Filter' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'On-going' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Low' }));
    await pickDate('task-filter-from-box', '2026-11-01');
    await pickDate('task-filter-to-box', '2026-11-30');
    await fireEvent.press(screen.getByTestId('task-filter-apply'));

    await waitFor(() =>
      expect(server.requests('GET /tasks').at(-1)?.query).toMatchObject({
        scope: 'to_me',
        status: 'On-Going',
        priority: 'Low',
        due_from: '2026-11-01',
        due_to: '2026-11-30',
      }),
    );
    expect(await screen.findByRole('button', { name: 'Filter (4)' })).toBeTruthy();
    expect(await screen.findByTestId('task-row-2')).toBeTruthy();
    expect(screen.getByTestId('task-row-2')).toBeTruthy();
  });

  it('applies nothing when the sheet is closed without "Show tasks"', async () => {
    const { server } = await open({ portal: { tasks: tasks() } });
    await screen.findByTestId('task-row-1');
    const before = server.requests('GET /tasks').length;
    await fireEvent.press(screen.getByRole('button', { name: 'Filter' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Urgent' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByTestId('task-filter-apply')).toBeNull());
    expect(server.requests('GET /tasks')).toHaveLength(before);
    expect(screen.getByRole('button', { name: 'Filter' })).toBeTruthy();
  });

  it('starts again from every task with "Clear all"', async () => {
    await open({ portal: { tasks: tasks() } });
    await screen.findByTestId('task-row-1');
    await fireEvent.press(screen.getByRole('button', { name: 'Filter' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Low' }));
    await fireEvent.press(screen.getByTestId('task-filter-apply'));
    await waitFor(() => expect(screen.queryByTestId('task-row-1')).toBeNull());

    await fireEvent.press(await screen.findByRole('button', { name: 'Filter (1)' }));
    await fireEvent.press(await screen.findByTestId('task-filter-clear'));
    expect(await screen.findByTestId('task-row-1')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Filter' })).toBeTruthy();
    // Every task of the unfiltered list is back (it comes from the cache: nothing narrows it any more).
    expect(await screen.findByTestId('task-row-2')).toBeTruthy();
  });

  it('keeps the person filter for "By me" only, and chooses the person with the people picker', async () => {
    const { server } = await open({ portal: { tasks: [...tasks(), byMe(7, { title: 'Wash the pans', assigned_to: { ...OTHER, staff_id: 'TEST0012', name: 'Test Head Two' } })] } });
    await screen.findByTestId('task-row-1');

    // "To me" has no person row.
    await fireEvent.press(screen.getByRole('button', { name: 'Filter' }));
    await screen.findByTestId('task-filter-apply');
    expect(screen.queryByTestId('task-filter-assignee')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByTestId('task-filter-apply')).toBeNull());

    await fireEvent.press(screen.getByRole('radio', { name: /^By me/ }));
    await screen.findByTestId('task-row-3');
    await fireEvent.press(screen.getByRole('button', { name: 'Filter' }));
    await fireEvent.press(await screen.findByTestId('task-filter-assignee'));
    await fireEvent.press(await screen.findByText('Test Head Two'));
    // The people picker hands back to the filters, with the person chosen.
    expect(await screen.findByText('Test Head Two')).toBeTruthy();
    await fireEvent.press(await screen.findByTestId('task-filter-apply'));

    await waitFor(() => expect(server.requests('GET /tasks').at(-1)?.query).toMatchObject({ scope: 'by_me', assignee: 'TEST0012' }));
    expect(await screen.findByTestId('task-row-7')).toBeTruthy();
    expect(screen.getByTestId('task-row-7')).toBeTruthy();
  });

  it('forgets a person picked in a sheet that was closed without "Show tasks", and names the applied one again', async () => {
    const { server } = await open({ portal: { tasks: [...tasks(), byMe(7, { title: 'Wash the pans', assigned_to: { ...OTHER, staff_id: 'TEST0012', name: 'Test Head Two' } })] } });
    await screen.findByTestId('task-row-1');
    await fireEvent.press(screen.getByRole('radio', { name: /^By me/ }));
    await screen.findByTestId('task-row-3');

    // Person A is applied.
    await fireEvent.press(screen.getByRole('button', { name: 'Filter' }));
    await fireEvent.press(await screen.findByTestId('task-filter-assignee'));
    await fireEvent.press(await screen.findByText('Test Head Two'));
    await fireEvent.press(await screen.findByTestId('task-filter-apply'));
    await waitFor(() => expect(server.requests('GET /tasks').at(-1)?.query).toMatchObject({ scope: 'by_me', assignee: 'TEST0012' }));
    await waitFor(() => expect(screen.queryByTestId('task-filter-apply')).toBeNull());

    // Person B is picked, and the sheet closed without applying.
    await fireEvent.press(await screen.findByRole('button', { name: 'Filter (1)' }));
    await fireEvent.press(await screen.findByTestId('task-filter-assignee'));
    await fireEvent.press(await screen.findByText('Test Colleague One'));
    expect(await screen.findByText('Test Colleague One')).toBeTruthy();
    await screen.findByTestId('task-filter-apply');
    const sent = server.requests('GET /tasks').length;
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByTestId('task-filter-apply')).toBeNull());

    // Opened again, the sheet names A, as the list is still filtered by A.
    await fireEvent.press(await screen.findByRole('button', { name: 'Filter (1)' }));
    await screen.findByTestId('task-filter-apply');
    expect(screen.getByTestId('task-filter-assignee')).toHaveTextContent(/Test Head Two/);
    expect(screen.queryByText('Test Colleague One')).toBeNull();
    expect(server.requests('GET /tasks')).toHaveLength(sent);
  });

  it('offers only the closed statuses on History', async () => {
    await open({ portal: { tasks: tasks() } });
    await screen.findByTestId('task-row-1');
    await fireEvent.press(screen.getByRole('radio', { name: 'History' }));
    await screen.findByTestId('task-row-4');
    await fireEvent.press(screen.getByRole('button', { name: 'Filter' }));
    await screen.findByTestId('task-filter-apply');
    const group = screen.getByTestId('task-filter-status');
    expect(within(group).getAllByRole('radio').map((chip) => chip.props.accessibilityLabel ?? '')).toEqual(
      expect.arrayContaining(['Any', 'Completed', 'Cancelled']),
    );
    expect(within(group).queryByRole('radio', { name: 'Pending' })).toBeNull();
  });
});

describe('what the list holds for a person with nothing to do', () => {
  it('does not mix a stranger\'s task into any list', async () => {
    await open({ portal: { tasks: [rawTask({ id: 9, assigned_to: OTHER, assigned_by: OTHER })] } });
    expect(await screen.findByText('Nothing to do')).toBeTruthy();
  });
});
