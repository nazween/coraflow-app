/**
 * The task form through the harness (acceptance 6 and 8): a new task with a title, a person from the assignees search (a "Heads of
 * department only" switch adds only=hod, and the person can be oneself), a start and a due day (the due day never before the start
 * day), a priority and notes, saved to the outbox and sent once; the edit form that sends only what changed; and the form that
 * reopens with the values of a task the server refused.
 */
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { configure, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { todayYmd } from '@/features/datetime';
import { resetNetMonitor } from '@/lib/net';
import type { QueryClient } from '@tanstack/react-query';

import { forbidden } from '@/testing';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { createEntry } from '../api';
import { resetOutboxState } from '../outbox';
import { resetRejections } from '../rejections';
import { taskListKey } from '../keys';
import { parseTask } from '../schemas';
import { EDIT_OFFLINE_MESSAGE, EditTaskScreen, TaskFormScreen } from '../screens/TaskFormScreen';
import { choose, pickDate, type } from '../testing/actions';
import { openScreen } from '../testing/open';
import { BOSS, HOD_TWO, ME, OTHER, byMe, toMe } from '../testing/portal';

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

/** Days of this month the date pickers can always show, whatever today is. */
const MONTH = todayYmd().slice(0, 7);
const DAY_24 = `${MONTH}-24`;
const DAY_26 = `${MONTH}-26`;
const DAY_28 = `${MONTH}-28`;

const openNew = (options: Parameters<typeof openScreen>[1] = {}, retryId?: string) =>
  openScreen(<TaskFormScreen retryId={retryId} />, options);
const openEdit = (id: number, options: Parameters<typeof openScreen>[1] = {}) => openScreen(<EditTaskScreen id={id} />, options);

/** What a cached value was, one entry per change, so a test sees the optimistic step even when the answer comes straight after it. */
function watch<T>(client: QueryClient, read: () => T): T[] {
  const seen: T[] = [read()];
  client.getQueryCache().subscribe(() => {
    const next = read();
    if (JSON.stringify(seen[seen.length - 1]) !== JSON.stringify(next)) seen.push(next);
  });
  return seen;
}

const BY_ME_LIST = ['task', 'list', { scope: 'by_me' }];
const firstTitle = (client: QueryClient) => () =>
  (client.getQueryData(BY_ME_LIST) as { pages: { data: { title: string }[] }[] }).pages[0].data[0].title;

const submit = () => fireEvent.press(screen.getByRole('button', { name: /Create task|Save changes/ }));

/** Opens the people picker and chooses one person by name. */
async function pickPerson(name: string) {
  await fireEvent.press(screen.getByTestId('task-assign-row'));
  await fireEvent.press(await screen.findByText(name));
  await waitFor(() => expect(screen.queryByTestId('task-assign-picker')).toBeNull());
}

async function fillTask(options: { title?: string; person?: string; start?: string; due?: string; priority?: string; notes?: string } = {}) {
  await type('Title', options.title ?? 'Check the cold room');
  await pickPerson(options.person ?? OTHER.name);
  await pickDate('task-start-box', options.start ?? DAY_26);
  await pickDate('task-due-box', options.due ?? DAY_28);
  await choose(options.priority ?? 'High');
  if (options.notes) await type('Notes', options.notes);
}

const closed = (app: Awaited<ReturnType<typeof openNew>>['app']) =>
  (app.router?.back as jest.Mock).mock.calls.length + (app.router?.replace as jest.Mock).mock.calls.length;

describe('a new task', () => {
  it('has the title, who it is for, the two days, the priority and the notes, and starts today with a Normal priority', async () => {
    await openNew();
    expect(await screen.findByLabelText('Title')).toBeTruthy();
    expect(screen.getByTestId('task-assign-row')).toBeTruthy();
    expect(screen.getByTestId('task-start')).toBeTruthy();
    expect(screen.getByTestId('task-due')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Normal', checked: true })).toBeTruthy();
    expect(screen.getByLabelText('Notes')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create task' })).toBeTruthy();
  });

  it('limits the title to 120 characters and the notes to 5000', async () => {
    await openNew();
    expect((await screen.findByLabelText('Title')).props.maxLength).toBe(120);
    expect(screen.getByLabelText('Notes').props.maxLength).toBe(5000);
  });

  it('says what is missing, and sends nothing, when the form is empty', async () => {
    const { server, app } = await openNew();
    await screen.findByLabelText('Title');
    await submit();
    expect(await screen.findByText('Enter a title for the task.')).toBeTruthy();
    expect(screen.getByText('Choose who the task is for.')).toBeTruthy();
    expect(screen.getByText('Choose a due date.')).toBeTruthy();
    expect(await app.outbox().list({ module: 'task' })).toHaveLength(0);
    expect(server.requests('POST /tasks')).toHaveLength(0);
  });

  it('saves the task in the outbox, goes back, and the server gets it once, with the entry id as its key', async () => {
    const { app, server, portal } = await openNew();
    await screen.findByLabelText('Title');
    await fillTask({ notes: 'Take the log book.' });
    await submit();

    expect(await screen.findByText('Saved. Sending your task.')).toBeTruthy();
    await waitFor(() => expect(server.applied('POST /tasks')).toHaveLength(1));
    const [sent] = server.applied('POST /tasks');
    expect(sent.body).toEqual({
      title: 'Check the cold room',
      assign_to: OTHER.staff_id,
      start_date: DAY_26,
      due_date: DAY_28,
      priority: 'High',
      notes: 'Take the log book.',
    });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(server.requests('POST /tasks')).toHaveLength(1);
    expect(portal.tasks).toHaveLength(1);
    expect(closed(app)).toBeGreaterThan(0);
  });

  it('leaves the notes out when there are none', async () => {
    const { server } = await openNew();
    await screen.findByLabelText('Title');
    await fillTask();
    await submit();
    await waitFor(() => expect(server.applied('POST /tasks')).toHaveLength(1));
    expect(server.applied('POST /tasks')[0].body).not.toHaveProperty('notes');
  });

  it('lets a person give the task to themselves', async () => {
    const { server } = await openNew();
    await screen.findByLabelText('Title');
    await fillTask({ person: ME.name });
    await submit();
    await waitFor(() => expect(server.applied('POST /tasks')).toHaveLength(1));
    expect(server.applied('POST /tasks')[0].body).toMatchObject({ assign_to: ME.staff_id });
  });

  it('queues the task when the phone is offline, and sends it when it is back', async () => {
    const { app, server } = await openNew();
    await screen.findByLabelText('Title');
    await fillTask();
    await app.setOnline(false);
    await submit();
    expect(await screen.findByText('Saved. Sending your task.')).toBeTruthy();
    const entries = await app.outbox().list({ module: 'task', kind: 'create' });
    expect(entries).toHaveLength(1);
    expect(server.requests('POST /tasks')).toHaveLength(0);

    await app.setOnline(true);
    await waitFor(() => expect(server.applied('POST /tasks')).toHaveLength(1), { timeout: 20_000 });
  }, 40_000);

  it('keeps the due day on or after the start day: a start put after it moves it along', async () => {
    const { server } = await openNew();
    await screen.findByLabelText('Title');
    await type('Title', 'Check the cold room');
    await pickPerson(OTHER.name);
    await pickDate('task-start-box', DAY_24);
    await pickDate('task-due-box', DAY_24);
    await pickDate('task-start-box', DAY_28);
    await submit();
    await waitFor(() => expect(server.applied('POST /tasks')).toHaveLength(1));
    expect(server.applied('POST /tasks')[0].body).toMatchObject({ start_date: DAY_28, due_date: DAY_28 });
  });

  it('does not offer a due day before the start day', async () => {
    await openNew();
    await screen.findByLabelText('Title');
    await pickDate('task-start-box', DAY_28);
    await fireEvent.press(screen.getByTestId('task-due-box'));
    const early = await screen.findByTestId(`month-grid-day-${DAY_26}`);
    expect(early.props.accessibilityState?.disabled).toBe(true);
    expect((await screen.findByTestId(`month-grid-day-${DAY_28}`)).props.accessibilityState?.disabled).not.toBe(true);
  });

  it('asks before throwing away what was typed', async () => {
    await openNew();
    await type('Title', 'Half a task');
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Discard your changes?')).toBeTruthy();
  });

  it('is forbidden, and asks the server for nothing, without task.create', async () => {
    const { server } = await openNew({ caps: ['task.access', 'task.menu'] });
    expect(await screen.findByTestId('task-form-forbidden')).toBeTruthy();
    expect(server.requests('GET /tasks/assignees')).toHaveLength(0);
  });
});

describe('the people picker', () => {
  it('lists the people the assignees route gives, and finds one by name', async () => {
    const { server } = await openNew();
    await fireEvent.press(await screen.findByTestId('task-assign-row'));
    expect(await screen.findByText(OTHER.name)).toBeTruthy();
    expect(screen.getByText(ME.name)).toBeTruthy();
    expect(server.requests('GET /tasks/assignees')[0].query).not.toHaveProperty('only');

    await fireEvent.changeText(await screen.findByLabelText('Search by name or staff ID'), 'Head Two');
    await waitFor(() => expect(server.requests('GET /tasks/assignees').at(-1)?.query).toMatchObject({ q: 'Head Two' }));
    await waitFor(() => expect(screen.queryByText(OTHER.name)).toBeNull());
    expect(screen.getByText(HOD_TWO.name)).toBeTruthy();
  });

  it('adds only=hod with "Heads of department only", and then lists only them', async () => {
    const { server } = await openNew();
    await fireEvent.press(await screen.findByRole('switch', { name: 'Heads of department only' }));
    expect(screen.getByRole('switch', { name: 'Heads of department only', checked: true })).toBeTruthy();
    await fireEvent.press(screen.getByTestId('task-assign-row'));

    expect(await screen.findByText(HOD_TWO.name)).toBeTruthy();
    expect(server.requests('GET /tasks/assignees').at(-1)?.query).toMatchObject({ only: 'hod' });
    expect(screen.queryByText(OTHER.name)).toBeNull();
    expect(screen.queryByText(ME.name)).toBeNull();
  });

  it('shows the chosen person on the row', async () => {
    await openNew();
    await screen.findByLabelText('Title');
    await pickPerson(BOSS.name);
    expect(screen.getByText(BOSS.name)).toBeTruthy();
  });
});

describe('editing a task', () => {
  it('opens with the values of the task the person gave out, and sends only what changed', async () => {
    const { server } = await openEdit(3, {
      portal: { tasks: [byMe(3, { title: 'Count the glassware', priority: 'Normal', start_date: DAY_24, due_date: DAY_28, notes: 'Behind the bar.' })] },
    });
    const title = await screen.findByLabelText('Title');
    expect(title.props.value).toBe('Count the glassware');
    expect(screen.getByText(OTHER.name)).toBeTruthy();
    expect(screen.getByLabelText('Notes').props.value).toBe('Behind the bar.');
    expect(screen.getByRole('radio', { name: 'Normal', checked: true })).toBeTruthy();

    await type('Title', 'Count the glasses');
    await choose('Urgent');
    await submit();

    expect(await screen.findByText('Saved. Sending your change.')).toBeTruthy();
    await waitFor(() => expect(server.applied('PATCH /tasks/:id')).toHaveLength(1));
    const [sent] = server.applied('PATCH /tasks/:id');
    expect(sent.path).toBe('/tasks/3');
    expect(sent.body).toEqual({ title: 'Count the glasses', priority: 'Urgent' });
    expect(sent.idempotencyKey).toBeTruthy();
  });

  it('changes the person with the same picker', async () => {
    const { server } = await openEdit(3, { portal: { tasks: [byMe(3, { start_date: DAY_24, due_date: DAY_28 })] } });
    await screen.findByLabelText('Title');
    await pickPerson(HOD_TWO.name);
    await submit();
    await waitFor(() => expect(server.applied('PATCH /tasks/:id')).toHaveLength(1));
    expect(server.applied('PATCH /tasks/:id')[0].body).toEqual({ assign_to: HOD_TWO.staff_id });
  });

  it('sends nothing, and goes back, when nothing was changed', async () => {
    const { app, server } = await openEdit(3, { portal: { tasks: [byMe(3, { start_date: DAY_24, due_date: DAY_28 })] } });
    await screen.findByLabelText('Title');
    await submit();
    await waitFor(() => expect(closed(app)).toBeGreaterThan(0));
    expect(server.requests('PATCH /tasks/:id')).toHaveLength(0);
    expect(await app.outbox().list({ module: 'task' })).toHaveLength(0);
  });

  it('shows the change in the lists at once, and the server then agrees', async () => {
    const { app } = await openEdit(3, { portal: { tasks: [byMe(3, { title: 'Count the glassware', start_date: DAY_24, due_date: DAY_28 })] } });
    await screen.findByLabelText('Title');
    app.client.setQueryData(BY_ME_LIST, { pages: [{ data: [byMe(3, { title: 'Count the glassware' })], meta: {} }], pageParams: [undefined] });
    const seen = watch(app.client, firstTitle(app.client));
    await type('Title', 'Count the glasses');
    await submit();
    await waitFor(() => expect(seen).toContain('Count the glasses'));
    expect(seen[0]).toBe('Count the glassware');
  });

  it("puts the old values back and shows the server's sentence when the edit is refused", async () => {
    const { app } = await openEdit(3, {
      portal: { tasks: [byMe(3, { title: 'Count the glassware', start_date: DAY_24, due_date: DAY_28 })] },
      customize: (server) => server.patch('/tasks/:id', forbidden('Only the person who gave the task out can change it.')),
    });
    await screen.findByLabelText('Title');
    app.client.setQueryData(BY_ME_LIST, { pages: [{ data: [byMe(3, { title: 'Count the glassware' })], meta: {} }], pageParams: [undefined] });
    const seen = watch(app.client, firstTitle(app.client));
    await type('Title', 'Count the glasses');
    await submit();
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Only the person who gave the task out can change it.'), { timeout: 20_000 });
    await waitFor(() => expect(seen.at(-1)).toBe('Count the glassware'));
    // It changed at once, and went back when the server said no.
    expect(seen).toEqual(['Count the glassware', 'Count the glasses', 'Count the glassware']);
  }, 40_000);

  it("is locked for the person the task was given to: only the assigner may change it", async () => {
    await openEdit(1, { portal: { tasks: [toMe(1)] } });
    expect(await screen.findByTestId('task-form-locked')).toBeTruthy();
    expect(screen.queryByLabelText('Title')).toBeNull();
  });

  it('says there is no connection, instead of a skeleton that never ends, when only the list row of the task is on the phone', async () => {
    await openEdit(3, {
      offline: true,
      portal: { tasks: [byMe(3)] },
      beforeShow: (app) => {
        app.client.setQueryData(taskListKey({ scope: 'by_me' }), { pages: [{ data: [parseTask(byMe(3))], meta: {} }], pageParams: [undefined] });
      },
    });
    expect(await screen.findByTestId('task-form-offline')).toBeTruthy();
    expect(screen.getByText(EDIT_OFFLINE_MESSAGE)).toBeTruthy();
    expect(screen.queryByTestId('task-form-skeleton')).toBeNull();
    expect(screen.queryByLabelText('Title')).toBeNull();
  });

  it("shows the not-found state for a stranger's task, and for a parameter that is no number", async () => {
    await openEdit(999);
    expect(await screen.findByTestId('task-form-missing')).toBeTruthy();
  });

  it('shows the not-found state for a route parameter that is not a number', async () => {
    await openScreen(<EditTaskScreen id={null} />);
    expect(await screen.findByTestId('task-form-missing')).toBeTruthy();
  });
});

describe('a task the server refused', () => {
  const REFUSAL = 'That person cannot be given a task.';
  // A person the portal does not know: its answer to this create is a 422 on assign_to.
  const REFUSED = { title: 'Wash the pans', assign_to: 'TEST0099', start_date: DAY_26, due_date: DAY_28, priority: 'High' as const, notes: 'Use the big sink.' };

  /** Holds what the form reads: the id of the refused entry, known only once the portal has refused it. */
  function Retry({ holder }: { holder: { id?: string } }) {
    return <TaskFormScreen retryId={holder.id} />;
  }

  /** A form opened on a create the portal has refused: the entry is made and refused before the screen is shown. */
  async function openRefused() {
    const holder: { id?: string } = {};
    return openScreen(<Retry holder={holder} />, {
      hold: true,
      beforeShow: async (app) => {
        holder.id = await app.outbox().enqueue(createEntry(REFUSED));
        await waitFor(async () => expect((await app.outbox().list({ module: 'task' })).map((entry) => entry.state)).toEqual(['dead']), {
          timeout: 20_000,
        });
      },
    });
  }

  it('reopens with the title, the notes, the days and the priority it had, and says what the server said', async () => {
    await openRefused();
    expect((await screen.findByLabelText('Title')).props.value).toBe('Wash the pans');
    expect(screen.getByLabelText('Notes').props.value).toBe('Use the big sink.');
    expect(screen.getByRole('radio', { name: 'High', checked: true })).toBeTruthy();
    expect(screen.getByTestId('task-refused-banner')).toBeTruthy();
    expect(screen.getByText("This task wasn't sent")).toBeTruthy();
    // The 422's sentence for the person is under the "Assign to" row.
    expect(await screen.findByTestId('task-assign-error')).toBeTruthy();
    expect(screen.getByText(REFUSAL)).toBeTruthy();
  }, 40_000);

  it('replaces the refused entry with a new one when it is sent again with another person', async () => {
    const { app, server } = await openRefused();
    await screen.findByLabelText('Title');
    await pickPerson(OTHER.name);
    await submit();

    // The first send was refused (422); this one is the second, and it is accepted.
    const accepted = () => server.requests('POST /tasks').filter((sent) => sent.status === 201);
    await waitFor(() => expect(accepted()).toHaveLength(1), { timeout: 20_000 });
    expect(accepted()[0].body).toMatchObject({ title: 'Wash the pans', assign_to: OTHER.staff_id, notes: 'Use the big sink.' });
    expect(server.requests('POST /tasks')).toHaveLength(2);
    // The refused one is gone, so it is not shown again.
    await waitFor(async () => expect(await app.outbox().list({ module: 'task', states: ['dead'] })).toHaveLength(0));
  }, 40_000);
});
