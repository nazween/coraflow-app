/**
 * Corrective actions through the harness (task C-APP-AUD-03, acceptance 1, 2, 3 and 7): the list with its filters and its overdue mark,
 * creating an action with an assignee, editing one without losing what the form does not show, changing the status through an action
 * sheet with the website's statuses, commenting, deleting behind a destructive confirm, the detail with its source inspection and
 * question, and a 422's field messages under the inputs.
 */
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { env } from '@/env';
import { resetNetMonitor } from '@/lib/net';
import { apiError, forbidden, validationFailed } from '@/testing';
import { actionStore } from '@/ui/overlays/overlayStore';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { ADMIN_CAPS, INSPECTOR_CAPS, MANAGER_CAPS, VIEWER_CAPS } from '../../core/testing/open';
import { ActionDetailScreen } from '../screens/ActionDetailScreen';
import { ActionsScreen } from '../screens/ActionsScreen';
import { rawAction, rawActionComment, rawActionPhoto, rawInspectionDetail } from '../testing/fixtures';
import { NOW_TEXT, openWork, type OpenWorkOptions } from '../testing/portal';

configure({ asyncUtilTimeout: 15000 });

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

/** Due days far enough from any clock: 2020 is always over, 2099 never. */
const rows = () => [
  rawAction(1, { title: 'Replace the pool ladder', priority: 'high', status: 'open', assigned_name: 'Test Person 7', due_date: '2020-01-01', created_at: '2026-11-20 08:30:00' }),
  rawAction(2, { title: 'Log the fridge temperatures', priority: 'low', status: 'in_progress', assigned_to: null, assigned_name: null, due_date: '2099-01-01', created_at: '2026-11-21 08:30:00' }),
  rawAction(3, { title: 'Service the ice machine', priority: 'critical', status: 'completed', due_date: '2099-06-01', completed_at: '2026-11-22 09:00:00', created_at: '2026-11-22 08:30:00' }),
];

const EMPLOYEES = [
  { id: 7, name: 'Test Person 7', department: 'Quality' },
  { id: 8, name: 'Test Person 8', department: 'Kitchen' },
];

const openList = (options: OpenWorkOptions = {}) => openWork(<ActionsScreen />, { portal: { employees: EMPLOYEES }, ...options });
const openDetail = (id: number, options: OpenWorkOptions = {}) => openWork(<ActionDetailScreen id={id} />, { portal: { employees: EMPLOYEES }, ...options });

const lastQuery = (server: { requests: (match: string) => { query: Record<string, string | string[]> }[] }) => {
  const calls = server.requests('GET /audit/read/get_actions');
  return calls[calls.length - 1].query;
};

const rowIds = () => screen.getAllByTestId(/^audit-action-\d+$/).map((node) => node.props.testID);

describe('the list', () => {
  it('lists the actions newest first, each with who and when, a status and a priority', async () => {
    await openList({ work: { actions: rows() } });
    expect(await screen.findByTestId('audit-action-3')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Actions' })).toBeTruthy();
    expect(rowIds()).toEqual(['audit-action-3', 'audit-action-2', 'audit-action-1']);
    expect(within(screen.getByTestId('audit-action-3')).getByText('Service the ice machine')).toBeTruthy();
    expect(within(screen.getByTestId('audit-action-1-status')).getByText('Open')).toBeTruthy();
    expect(within(screen.getByTestId('audit-action-2-status')).getByText('In progress')).toBeTruthy();
    expect(within(screen.getByTestId('audit-action-3-status')).getByText('Completed')).toBeTruthy();
    expect(within(screen.getByTestId('audit-action-1')).getByText('High')).toBeTruthy();
    expect(within(screen.getByTestId('audit-action-2')).getByText(/^Unassigned · Due /)).toBeTruthy();
    expect(within(screen.getByTestId('audit-action-1')).getByText(/^Test Person 7 · Due Wed 1 Jan$/)).toBeTruthy();
  });

  it('marks an unfinished action whose due day is over as Overdue, with an icon and a word', async () => {
    await openList({ work: { actions: rows() } });
    await screen.findByTestId('audit-action-1');
    const late = screen.getByTestId('audit-action-1');
    expect(within(late).getByText('Overdue')).toBeTruthy();
    expect(screen.getAllByText('Overdue').length).toBe(2); // the chip and this one row
    expect(within(screen.getByTestId('audit-action-2')).queryByText('Overdue')).toBeNull();
    expect(within(screen.getByTestId('audit-action-3')).queryByText('Overdue')).toBeNull();
    // Never colour alone: a screen reader hears the title, the status, who and when, the priority and that it is late.
    expect(late.props.accessibilityLabel).toMatch(/^Replace the pool ladder, Open, Test Person 7 · Due /);
    expect(late.props.accessibilityLabel).toMatch(/High, Overdue$/);
  });

  it('opens an action when its row is pressed', async () => {
    const { app } = await openList({ work: { actions: rows() } });
    await fireEvent.press(await screen.findByTestId('audit-action-2'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/audit/actions/2');
  });
});

describe('the filters', () => {
  it('send a real status to the server', async () => {
    const { server } = await openList({ work: { actions: rows() } });
    await screen.findByTestId('audit-action-3');
    expect(lastQuery(server)).toEqual({});
    await fireEvent.press(screen.getByTestId('audit-actions-status-in_progress'));
    await waitFor(() => expect(lastQuery(server)).toEqual({ status: 'in_progress' }));
    expect(await screen.findByTestId('audit-action-2')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('audit-action-1')).toBeNull());
  });

  it('keep only the late ones for Overdue, asking the server for no status', async () => {
    const { server } = await openList({ work: { actions: rows() } });
    await screen.findByTestId('audit-action-3');
    await fireEvent.press(screen.getByTestId('audit-actions-status-overdue'));
    await waitFor(() => expect(rowIds()).toEqual(['audit-action-1']));
    expect(lastQuery(server)).toEqual({});
  });

  it('keep the priority asked for, and say so when nothing matches', async () => {
    await openList({ work: { actions: rows() } });
    await screen.findByTestId('audit-action-3');
    await fireEvent.press(screen.getByTestId('audit-actions-priority-high'));
    await waitFor(() => expect(rowIds()).toEqual(['audit-action-1']));
    await fireEvent.press(screen.getByTestId('audit-actions-priority-low'));
    await waitFor(() => expect(rowIds()).toEqual(['audit-action-2']));
    // The only late action is a high one, so Overdue and Low together match nothing.
    await fireEvent.press(screen.getByTestId('audit-actions-status-overdue'));
    expect(await screen.findByText('No actions match')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('audit-actions-priority-all'));
    await waitFor(() => expect(rowIds()).toEqual(['audit-action-1']));
  });
});

describe('create an action', () => {
  it('sends the fields with the assignee, and says first what the assignee gets', async () => {
    const { server } = await openList({ work: { actions: [] } });
    expect(await screen.findByText('No actions yet')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('audit-actions-new'));

    const title = await screen.findByTestId('audit-action-form-title');
    // The sentence is there before anything is saved.
    expect(screen.getByText('The assignee gets a task and a notification.')).toBeTruthy();
    await fireEvent.changeText(title, 'Replace the pool ladder');
    await fireEvent.changeText(screen.getByTestId('audit-action-form-description'), 'Rust on the steps');
    await fireEvent.press(screen.getByTestId('audit-action-form-priority-high'));

    // The assignee: the core's picker. The form steps aside for it and comes back with what was typed.
    await fireEvent.press(screen.getByTestId('audit-action-form-assignee-row'));
    await fireEvent.press(await screen.findByTestId('audit-action-form-picker-row-7'));
    await waitFor(() => expect(within(screen.getByTestId('audit-action-form-assignee-row')).getByText('Test Person 7')).toBeTruthy());
    expect(screen.getByTestId('audit-action-form-title').props.value).toBe('Replace the pool ladder');

    await fireEvent.press(screen.getByTestId('audit-action-form-save'));
    await waitFor(() => expect(server.applied('POST /audit/write/save_action')).toHaveLength(1));
    const [sent] = server.requests('POST /audit/write/save_action');
    expect(sent.body).toEqual({
      title: 'Replace the pool ladder',
      description: 'Rust on the steps',
      priority: 'high',
      due_date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      assigned_to: 7,
      status: 'open',
    });
    expect(sent.idempotencyKey).toBeTruthy();
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Action created'));
    expect(await screen.findByTestId('audit-action-1000')).toBeTruthy();
  });

  it('refuses to save a blank title without asking the server', async () => {
    const { server } = await openList({ work: { actions: [] } });
    await screen.findByText('No actions yet');
    await fireEvent.press(screen.getByTestId('audit-actions-new'));
    await screen.findByTestId('audit-action-form-title');
    await fireEvent.press(screen.getByTestId('audit-action-form-save'));
    expect(await screen.findByText('Enter a title.')).toBeTruthy();
    expect(server.requests('POST /audit/write/save_action')).toHaveLength(0);
  });

  it('puts the server\'s field message under the input it is about', async () => {
    await openList({
      work: { actions: [] },
      customize: (_server, portal) => {
        portal.overrides['write:save_action'] = validationFailed({ title: ['That title is already used.'] });
      },
    });
    await screen.findByText('No actions yet');
    await fireEvent.press(screen.getByTestId('audit-actions-new'));
    await fireEvent.changeText(await screen.findByTestId('audit-action-form-title'), 'Replace the pool ladder');
    await fireEvent.press(screen.getByTestId('audit-action-form-save'));
    expect(await screen.findByText('That title is already used.')).toBeTruthy();
    // The form stays open with its words.
    expect(screen.getByTestId('audit-action-form-title').props.value).toBe('Replace the pool ladder');
  });

  it('is online only: without a connection Save is off and the form says why', async () => {
    const { app, server } = await openList({ work: { actions: [] } });
    await app.setOnline(false);
    await screen.findByText('No actions yet');
    await fireEvent.press(screen.getByTestId('audit-actions-new'));
    expect(await screen.findByText('Needs a connection. This can only be saved while you are online.')).toBeTruthy();
    expect(screen.getByTestId('audit-action-form-save').props.accessibilityState).toMatchObject({ disabled: true });
    expect(server.requests('POST /audit/write/save_action')).toHaveLength(0);
  });

  it('offers no photo: the portal has no write that ties an action photo to its action, so an upload could be shown by no page', async () => {
    const { server } = await openList({ work: { actions: [] } });
    await screen.findByText('No actions yet');
    await fireEvent.press(screen.getByTestId('audit-actions-new'));
    await screen.findByTestId('audit-action-form-title');
    expect(screen.queryByRole('button', { name: 'Add photo' })).toBeNull();
    expect(screen.queryByTestId('audit-action-form-photos')).toBeNull();
    expect(server.requests('POST /audit/upload')).toHaveLength(0);
  });
});

describe('the detail', () => {
  it('shows the action with who, when, and where it came from: the inspection, the question and its answer', async () => {
    const { app, server } = await openDetail(3, {
      caps: MANAGER_CAPS,
      work: {
        actions: [rawAction(3)],
        actionPhotos: [rawActionPhoto(4, { action_id: 3 })],
        inspections: [rawInspectionDetail(31)],
      },
    });
    const inspection = await screen.findByTestId('audit-action-inspection');
    expect(within(inspection).getByText('Manager on Duty - 21 Nov 2026')).toBeTruthy();
    expect(within(screen.getByTestId('audit-action-inspection')).getByText('Kitchen')).toBeTruthy();
    expect(screen.getByText('Are the fridge temperatures logged?')).toBeTruthy();
    expect(within(screen.getByTestId('audit-action-answer')).getByText('Answered No')).toBeTruthy();
    expect(screen.getByText('Log sheet missing for two days')).toBeTruthy();
    expect(within(screen.getByTestId('audit-action-pills')).getByText('Open')).toBeTruthy();
    expect(screen.getByTestId('audit-action-photos')).toBeTruthy();
    expect(server.requests('GET /audit/read/get_action').map((call) => call.query)).toEqual([{ id: '3' }]);
    expect(server.requests('GET /audit/read/get_inspection').map((call) => call.query)).toEqual([{ id: '31' }]);
    await fireEvent.press(screen.getByTestId('audit-action-inspection'));
    // The inspection is completed: it opens the report.
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/audit/report/31');
  });

  it('loads the photos of the action from the portal with the Authorization header, and a photo on another host with none', async () => {
    const { app } = await openDetail(3, {
      caps: MANAGER_CAPS,
      work: {
        actions: [rawAction(3)],
        actionPhotos: [
          rawActionPhoto(4, { action_id: 3, file_path: 'audit/photos/actions/test-4.jpg' }),
          rawActionPhoto(5, { action_id: 3, file_path: 'https://i.ibb.co/abc123/test-5.jpg' }),
        ],
        inspections: [rawInspectionDetail(31)],
      },
    });
    await waitFor(() => expect(screen.getAllByTestId('audit-action-photos-image', { includeHiddenElements: true }).length).toBeGreaterThanOrEqual(2));
    const images = screen.getAllByTestId('audit-action-photos-image', { includeHiddenElements: true });
    expect(images[0]?.props.source).toEqual({
      uri: `${env.webBase}/audit/photos/actions/test-4.jpg`,
      headers: expect.objectContaining({ Authorization: `Bearer ${app.token}` }),
    });
    expect(images[1]?.props.source).toEqual({ uri: 'https://i.ibb.co/abc123/test-5.jpg' });
  });

  it('opens a photo of the action full screen when it is pressed, and pages to the next one', async () => {
    await openDetail(3, {
      caps: MANAGER_CAPS,
      work: {
        actions: [rawAction(3)],
        actionPhotos: [
          rawActionPhoto(4, { action_id: 3, file_path: 'audit/photos/actions/test-4.jpg' }),
          rawActionPhoto(5, { action_id: 3, file_path: 'https://i.ibb.co/abc123/test-5.jpg' }),
        ],
        inspections: [rawInspectionDetail(31)],
      },
    });
    const tiles = await screen.findAllByTestId('audit-action-photos-open');
    // The two of the action, and the one it inherited from the inspection (which says so).
    expect(tiles).toHaveLength(3);
    expect(tiles[0]?.props.accessibilityRole).toBe('imagebutton');
    expect(tiles[0]?.props.accessibilityLabel).toBe('Photo 1 of 3, opens full screen');
    expect(tiles[2]?.props.accessibilityLabel).toBe('Photo 3 of 3 from the inspection, opens full screen');

    await fireEvent.press(tiles[0]);
    expect(await screen.findByTestId('audit-action-photos-viewer')).toBeTruthy();
    const count = () => screen.getByTestId('audit-action-photos-viewer-count', { includeHiddenElements: true }).props.children;
    expect(count()).toBe('1 of 3');
    await fireEvent(screen.getByTestId('audit-action-photos-viewer-stage'), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(count()).toBe('2 of 3');
  });

  it('reads its history from the activity log for a person who may read the log', async () => {
    const { server } = await openDetail(3, {
      caps: MANAGER_CAPS,
      work: {
        actions: [rawAction(3)],
        activity: [{ id: 12, user_id: 7, user_name: 'Test Person 7', action: 'action_status_changed', resource_type: 'action', resource_id: 3, details_json: '{"status":"in_progress"}', created_at: NOW_TEXT }],
      },
    });
    const history = await screen.findByTestId('audit-action-history');
    expect(within(history).getByText('Status changed to In progress')).toBeTruthy();
    expect(within(history).getByText(/^Test Person 7 · /)).toBeTruthy();
    expect(server.requests('GET /audit/read/get_activity_log').length).toBeGreaterThan(0);
  });

  it('shows no history and asks nothing of the activity log for a person who may not read it', async () => {
    const { server } = await openDetail(3, {
      caps: INSPECTOR_CAPS,
      work: { actions: [rawAction(3)], activity: [{ id: 12, user_id: 7, user_name: 'Test Person 7', action: 'action_saved', resource_type: 'action', resource_id: 3, details_json: null, created_at: NOW_TEXT }] },
    });
    await screen.findByTestId('audit-action-comments');
    await waitFor(() => expect(screen.queryByTestId('audit-action-history')).toBeNull());
    expect(server.requests('GET /audit/read/get_activity_log')).toHaveLength(0);
  });

  it('edits the action without losing its status, its inspection or its question', async () => {
    const { server } = await openDetail(9, { work: { actions: [rawAction(9, { status: 'on_hold' })] } });
    await fireEvent.press(await screen.findByTestId('audit-action-edit'));
    const title = await screen.findByTestId('audit-action-form-title');
    expect(title.props.value).toBe('Test action 9');
    await fireEvent.changeText(title, 'Test action 9, edited');
    await fireEvent.press(screen.getByTestId('audit-action-form-save'));
    await waitFor(() => expect(server.applied('POST /audit/write/save_action')).toHaveLength(1));
    expect(server.requests('POST /audit/write/save_action')[0].body).toMatchObject({ id: 9, title: 'Test action 9, edited', status: 'on_hold', inspection_id: 31, answer_id: 412 });
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Action saved'));
  });

  it('changes the status through an action sheet that offers what the website offers from the present status', async () => {
    const { server } = await openDetail(9, { work: { actions: [rawAction(9, { status: 'in_progress' })] } });
    await fireEvent.press(await screen.findByTestId('audit-action-status'));
    expect(await screen.findByText('Change status')).toBeTruthy();
    // From In progress the website offers Hold and Mark done, and nothing else.
    expect(screen.getByRole('button', { name: 'On hold' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Completed' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open' })).toBeNull();
    // Completed messages the inspector on the server, and the sheet says so first.
    expect(screen.getByText('Move it to one of these. Completed also sends a WhatsApp message to the inspector of the inspection it came from.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Completed' }));
    await waitFor(() => expect(server.applied('POST /audit/write/update_action_status')).toHaveLength(1));
    const [sent] = server.requests('POST /audit/write/update_action_status');
    expect(sent.body).toEqual({ id: 9, status: 'completed' });
    expect(sent.idempotencyKey).toBeTruthy();
    // The page reads the action again and shows the new status.
    await waitFor(() => expect(within(screen.getByTestId('audit-action-pills')).getByText('Completed')).toBeTruthy());
  });

  it('offers Reopen alone once the action is completed, and no Edit', async () => {
    await openDetail(9, { work: { actions: [rawAction(9, { status: 'completed', completed_at: NOW_TEXT })] } });
    await screen.findByTestId('audit-action-pills');
    expect(screen.queryByTestId('audit-action-edit')).toBeNull();
    await fireEvent.press(screen.getByTestId('audit-action-status'));
    expect(await screen.findByRole('button', { name: 'Open' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Completed' })).toBeNull();
  });

  it('adds a comment from the box that is pinned under the page', async () => {
    const { server } = await openDetail(9, { work: { actions: [rawAction(9)], actionComments: [rawActionComment(5, { action_id: 9, comment: 'First note' })] } });
    expect(await screen.findByText('First note')).toBeTruthy();
    const send = screen.getByTestId('audit-action-composer-send');
    // Send is off while the box holds only spaces.
    expect(send.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.changeText(screen.getByTestId('audit-action-composer-input'), 'Ordered the part');
    await fireEvent.press(screen.getByTestId('audit-action-composer-send'));
    await waitFor(() => expect(server.requests('POST /audit/write/add_action_comment')[0]?.body).toEqual({ action_id: 9, comment: 'Ordered the part' }));
    expect(await screen.findByText('Ordered the part')).toBeTruthy();
    expect(screen.getByText('Comments (2)')).toBeTruthy();
  });

  it('adds the same words again as a second comment: a write that succeeded is not sent again under its old key', async () => {
    const { server, work } = await openDetail(9, { work: { actions: [rawAction(9)], actionComments: [] } });
    await screen.findByTestId('audit-action-comments');
    for (let round = 1; round <= 2; round++) {
      await fireEvent.changeText(screen.getByTestId('audit-action-composer-input'), 'Ordered the part');
      await fireEvent.press(screen.getByTestId('audit-action-composer-send'));
      // The page read the action again and shows every comment sent so far.
      await waitFor(() => expect(screen.getAllByText('Ordered the part')).toHaveLength(round));
    }
    const calls = server.applied('POST /audit/write/add_action_comment');
    expect(calls).toHaveLength(2);
    expect(calls[1].idempotencyKey).not.toBe(calls[0].idempotencyKey);
    expect(work.actionComments.filter((comment) => comment.comment === 'Ordered the part')).toHaveLength(2);
  });

  it('says the inspection is gone only when the server answers 404', async () => {
    await openDetail(3, { work: { actions: [rawAction(3)], inspections: [] } });
    expect(await screen.findByTestId('audit-action-inspection-gone')).toBeTruthy();
    expect(screen.queryByTestId('audit-action-inspection-error')).toBeNull();
  });

  it('offers Try again when the inspection could not be read for any other reason', async () => {
    await openDetail(3, {
      work: { actions: [rawAction(3)] },
      customize: (_server, portal) => {
        portal.overrides['read:get_inspection'] = apiError('server_error', 'The inspection could not be read.', 500);
      },
    });
    const state = await screen.findByTestId('audit-action-inspection-error');
    expect(within(state).getByText('Something went wrong on our side. Try again in a moment.')).toBeTruthy();
    expect(within(state).getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByTestId('audit-action-inspection-gone')).toBeNull();
  });
});

describe('delete', () => {
  const adminOpen = (options: OpenWorkOptions = {}) => openDetail(9, { caps: ADMIN_CAPS, work: { actions: [rawAction(9)] }, ...options });

  it('asks first, in a destructive sheet, and sends nothing when the person cancels', async () => {
    const { server } = await adminOpen();
    await fireEvent.press(await screen.findByTestId('audit-action-delete'));
    expect(await screen.findByText('Delete this action?')).toBeTruthy();
    expect(screen.getByText(/cannot be undone/)).toBeTruthy();
    expect((actionStore.get().entry?.actions[0] as { destructive?: boolean })?.destructive).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(server.requests('POST /audit/write/delete_action')).toHaveLength(0);
    expect(screen.getByTestId('audit-action-delete')).toBeTruthy();
  });

  it('deletes the action once it is confirmed, tells the person, and goes back', async () => {
    const { server, work, app } = await adminOpen();
    await fireEvent.press(await screen.findByTestId('audit-action-delete'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(server.applied('POST /audit/write/delete_action')).toHaveLength(1));
    expect(server.requests('POST /audit/write/delete_action')[0].body).toEqual({ id: 9 });
    expect(work.actions).toEqual([]);
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Action deleted'));
    // Back to the list: back when there is a page to go back to, else the list replaces this page.
    await waitFor(() => expect((app.router?.back.mock.calls.length ?? 0) + (app.router?.replace.mock.calls.length ?? 0)).toBeGreaterThan(0));
  });

  it('says the person has no access when the server refuses with 403, and the page stays', async () => {
    await adminOpen({
      customize: (_server, portal) => {
        portal.overrides['write:delete_action'] = forbidden('Permission denied');
      },
    });
    await fireEvent.press(await screen.findByTestId('audit-action-delete'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe("You don't have access to do that."));
    expect(screen.getByTestId('audit-action-delete')).toBeTruthy();
  });

  it('asks nothing offline', async () => {
    const { app, server } = await adminOpen();
    await screen.findByTestId('audit-action-delete');
    await app.setOnline(false);
    await fireEvent.press(screen.getByTestId('audit-action-delete'));
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Needs a connection'));
    expect(screen.queryByText('Delete this action?')).toBeNull();
    expect(server.requests('POST /audit/write/delete_action')).toHaveLength(0);
  });
});

describe('who may write', () => {
  it('a viewer sees the list, with no New button', async () => {
    const { server } = await openList({ caps: VIEWER_CAPS, work: { actions: rows() } });
    await screen.findByTestId('audit-action-1');
    expect(screen.queryByTestId('audit-actions-new')).toBeNull();
    expect(server.requests('POST /audit/write/save_action')).toHaveLength(0);
  });

  it('a viewer sees the page read-only: no Edit, no status button, no comment box, no Delete', async () => {
    await openDetail(1, { caps: VIEWER_CAPS, work: { actions: [rawAction(1)] } });
    await screen.findByTestId('audit-action-comments');
    for (const testID of ['audit-action-edit', 'audit-action-status', 'audit-action-composer', 'audit-action-delete']) expect(screen.queryByTestId(testID)).toBeNull();
    expect(screen.getByText('No comments yet')).toBeTruthy();
  });

  it('an inspector gets the New button', async () => {
    await openList({ caps: INSPECTOR_CAPS, work: { actions: rows() } });
    await screen.findByTestId('audit-action-1');
    expect(screen.getByTestId('audit-actions-new')).toBeTruthy();
  });

  it('an inspector gets Edit, status and comments on the page, and no Delete', async () => {
    await openDetail(1, { caps: INSPECTOR_CAPS, work: { actions: [rawAction(1)] } });
    await screen.findByTestId('audit-action-status');
    expect(screen.getByTestId('audit-action-edit')).toBeTruthy();
    expect(screen.getByTestId('audit-action-composer')).toBeTruthy();
    expect(screen.queryByTestId('audit-action-delete')).toBeNull();
  });

  it('a manager gets the New button too', async () => {
    await openList({ caps: MANAGER_CAPS, work: { actions: rows() } });
    await screen.findByTestId('audit-action-1');
    expect(screen.getByTestId('audit-actions-new')).toBeTruthy();
  });

  it('a manager sees no Delete on the page', async () => {
    await openDetail(1, { caps: MANAGER_CAPS, work: { actions: [rawAction(1)] } });
    await screen.findByTestId('audit-action-status');
    expect(screen.queryByTestId('audit-action-delete')).toBeNull();
  });

  it('an admin sees Delete on the page', async () => {
    await openDetail(1, { caps: ADMIN_CAPS, work: { actions: [rawAction(1)] } });
    expect(await screen.findByTestId('audit-action-delete')).toBeTruthy();
  });

  it('shows the kit\'s no-access state when the person cannot open CoraAudit', async () => {
    await openList({ caps: [], work: { actions: rows() } });
    expect(await screen.findByTestId('audit-actions-forbidden')).toBeTruthy();
    expect(screen.getByText("You don't have access")).toBeTruthy();
  });
});
