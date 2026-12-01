/**
 * The Tasks section of the Inbox (acceptance 2 and 8): the first three open tasks given to this person and "See all", with no title
 * and no count of its own (the Inbox tab draws those), refreshed by the module's change notices.
 */
import React from 'react';
import { configure, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { createRegistry } from '@/lib/modules';
import { resetNetMonitor } from '@/lib/net';
import { invalidateForNotice } from '@/lib/query';
import { apiError, forbidden } from '@/testing';

import { InboxSection } from '../components/InboxSection';
import manifest from '../module';
import { openScreen } from '../testing/open';
import { byMe, toMe } from '../testing/portal';

// A loaded machine (many test runs at once) can be slow to settle an animation or a request: wait longer than the default second.
configure({ asyncUtilTimeout: 15000 });

beforeEach(() => resetNetMonitor());

const open = (options: Parameters<typeof openScreen>[1] = {}) => openScreen(<InboxSection />, options);

describe('the Inbox section', () => {
  it('draws at most three of the open tasks given to me, and "See all", with no title and no count of its own', async () => {
    const { server } = await open({
      portal: { tasks: [toMe(1, { title: 'First job' }), toMe(2, { title: 'Second job' }), toMe(3, { title: 'Third job' }), toMe(4, { title: 'Fourth job' }), byMe(5, { title: 'Given out' })] },
    });

    expect(await screen.findByText('First job')).toBeTruthy();
    expect(screen.getByText('Second job')).toBeTruthy();
    expect(screen.getByText('Third job')).toBeTruthy();
    expect(screen.queryByText('Fourth job')).toBeNull();
    expect(screen.queryByText('Given out')).toBeNull();
    expect(screen.getByRole('button', { name: 'See all' })).toBeTruthy();
    // The host (the Inbox tab) draws the title and the count.
    expect(screen.queryByText('Tasks')).toBeNull();
    expect(screen.queryByText('4')).toBeNull();
    // It reads the "To me" list, and nothing else.
    expect(server.requests('GET /tasks')[0].query).toMatchObject({ scope: 'to_me' });
    expect(server.requests('GET /tasks/counts')).toHaveLength(0);
  });

  it('shows the row as a task row: the priority, the due day and who gave it', async () => {
    await open({ portal: { tasks: [toMe(1, { title: 'First job', priority: 'Urgent' })] } });
    expect(await screen.findByText('First job')).toBeTruthy();
    expect(screen.getByText('From Test Hod')).toBeTruthy();
    expect(screen.getByText('Urgent')).toBeTruthy();
  });

  it('opens a task from its row and the task lists from "See all"', async () => {
    const { app } = await open({ portal: { tasks: [toMe(1, { title: 'First job' })] } });
    await fireEvent.press(await screen.findByTestId('task-row-1'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/task/1');
    await fireEvent.press(screen.getByRole('button', { name: 'See all' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/task');
  });

  it('says there is nothing open when the list is empty', async () => {
    await open();
    expect(await screen.findByText('No open tasks')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'See all' })).toBeNull();
  });

  it('shows an error with "Try again", and "no access" for a 403', async () => {
    const first = await open({ customize: (server) => server.get('/tasks', apiError('server_error', 'Something went wrong.', 500)) });
    expect(await screen.findByText("Couldn't load your tasks", {}, { timeout: 20_000 })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(first.server.requests('GET /tasks').length).toBeGreaterThan(0);
  }, 40_000);

  it('says "no access" for a 403', async () => {
    await open({ customize: (server) => server.get('/tasks', forbidden()) });
    expect(await screen.findByTestId('task-inbox-forbidden')).toBeTruthy();
  });

  it("follows the module's change notices: a new task shows up when the notice is handled", async () => {
    const registry = createRegistry([manifest], { strict: true });
    const { app, portal, server } = await open({ portal: { tasks: [toMe(1, { title: 'First job' })] } });
    expect(await screen.findByText('First job')).toBeTruthy();

    portal.tasks.unshift(toMe(2, { title: 'Brand new job', due_date: '2026-11-01' }));
    await invalidateForNotice(app.client, registry.noticeKeys({ module: 'task', entity: 'task', id: 2, action: 'created', version: 3 }));

    expect(await screen.findByText('Brand new job')).toBeTruthy();
    await waitFor(() => expect(server.requests('GET /tasks').length).toBeGreaterThan(1));
  });
});
