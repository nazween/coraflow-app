/**
 * Issues through the harness (task C-APP-AUD-03, acceptance 4, 6 and 7): the list with its status and category filters, reporting an
 * issue with a category, a priority, a place, an assignee and a photo, resolving it with a note, Start progress, Reopen, a comment, and
 * deleting behind a destructive confirm. Who may write decides what each page offers.
 */
import React, { useState, type ReactElement } from 'react';
import { AccessibilityInfo, Pressable } from 'react-native';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { env } from '@/env';
import { discardPicked, pickImage, type PickedImage } from '@/lib/files';
import { resetNetMonitor } from '@/lib/net';
import { forbidden, validationFailed } from '@/testing';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { defaultLocations } from '../../core/testing/fixtures';
import { ADMIN_CAPS, INSPECTOR_CAPS, MANAGER_CAPS, VIEWER_CAPS } from '../../core/testing/open';
import { workKeys } from '../keys';
import { InvestigationsScreen } from '../screens/InvestigationsScreen';
import { IssueDetailScreen } from '../screens/IssueDetailScreen';
import { IssuesScreen } from '../screens/IssuesScreen';
import { FILE, rawInvestigation, rawIssue, rawIssueComment, rawIssuePhoto } from '../testing/fixtures';
import { NOW_TEXT, openWork, type OpenWorkOptions } from '../testing/portal';

jest.mock('@/lib/files', () => {
  const actual = jest.requireActual('@/lib/files');
  // discardPicked keeps doing its work; the tests only decide what the picker returns.
  return { ...actual, pickImage: jest.fn(), discardPicked: jest.fn((...args: unknown[]) => actual.discardPicked(...args)) };
});
const pick = pickImage as jest.MockedFunction<typeof pickImage>;
const discard = discardPicked as jest.MockedFunction<typeof discardPicked>;

configure({ asyncUtilTimeout: 15000 });

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  pick.mockReset();
  discard.mockClear();
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

const PICKED: PickedImage = { uri: 'file:///cache/ImagePicker/issue.jpg', name: 'issue.jpg', type: 'image/jpeg', size: 240_000, width: 1200, height: 900 };

const rows = () => [
  rawIssue(1, { title: 'Cold aisle door left open', category: 'maintenance', priority: 'high', status: 'open', created_at: '2026-11-21 10:00:00' }),
  rawIssue(2, { title: 'Wet floor by the pool', category: 'safety', priority: 'critical', status: 'in_progress', location_id: 2, location_name: 'Beach Villa 101', reported_by: 8, reporter_name: 'Test Person 8', created_at: '2026-11-20 10:00:00' }),
  rawIssue(3, { title: 'Lamp flickers in the lobby', category: 'other', priority: 'low', status: 'resolved', resolved_at: '2026-11-22 10:00:00', created_at: '2026-11-22 10:00:00' }),
];

const EMPLOYEES = [{ id: 7, name: 'Test Person 7', department: 'Quality' }];

const base = (options: OpenWorkOptions): OpenWorkOptions => ({ portal: { locations: defaultLocations(), employees: EMPLOYEES }, ...options });
const openList = (options: OpenWorkOptions = {}) => openWork(<IssuesScreen />, base(options));
const openDetail = (id: number, options: OpenWorkOptions = {}) => openWork(<IssueDetailScreen id={id} />, base(options));

const lastQuery = (server: { requests: (match: string) => { query: Record<string, string | string[]> }[] }) => {
  const calls = server.requests('GET /audit/read/get_issues');
  return calls[calls.length - 1].query;
};

const rowIds = () => screen.getAllByTestId(/^audit-issue-\d+$/).map((node) => node.props.testID);

describe('the list', () => {
  it('lists the issues critical first and then newest, each with where, who reported it and its status', async () => {
    await openList({ work: { issues: rows() } });
    expect(await screen.findByTestId('audit-issue-2')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Issues' })).toBeTruthy();
    expect(rowIds()).toEqual(['audit-issue-2', 'audit-issue-1', 'audit-issue-3']);
    const first = screen.getByTestId('audit-issue-2');
    expect(within(first).getByText('Wet floor by the pool')).toBeTruthy();
    expect(within(first).getByText('Beach Villa 101 · Reported by Test Person 8')).toBeTruthy();
    expect(within(screen.getByTestId('audit-issue-2-status')).getByText('In progress')).toBeTruthy();
    expect(within(screen.getByTestId('audit-issue-3-status')).getByText('Resolved')).toBeTruthy();
    expect(within(first).getByText('Safety')).toBeTruthy();
    expect(within(first).getByText('Critical')).toBeTruthy();
    expect(first.props.accessibilityLabel).toBe('Wet floor by the pool, In progress, Beach Villa 101 · Reported by Test Person 8, Safety, Critical');
  });

  it('sends the status and the category to the server', async () => {
    const { server } = await openList({ work: { issues: rows() } });
    await screen.findByTestId('audit-issue-2');
    expect(lastQuery(server)).toEqual({});
    await fireEvent.press(screen.getByRole('radio', { name: 'Resolved' }));
    await waitFor(() => expect(lastQuery(server)).toEqual({ status: 'resolved' }));
    await waitFor(() => expect(rowIds()).toEqual(['audit-issue-3']));
    await fireEvent.press(screen.getByTestId('audit-issues-category-safety'));
    await waitFor(() => expect(lastQuery(server)).toEqual({ status: 'resolved', category: 'safety' }));
    expect(await screen.findByText('No issues match')).toBeTruthy();
  });

  it('opens an issue when its row is pressed', async () => {
    const { app } = await openList({ work: { issues: rows() } });
    await fireEvent.press(await screen.findByTestId('audit-issue-1'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/audit/issues/1');
  });
});

describe('report an issue', () => {
  it('sends the photo first as an issue photo, then the issue with its fields and the photo\'s id', async () => {
    pick.mockResolvedValue(PICKED);
    const { server, work } = await openList({ work: { issues: [] } });
    await screen.findByText('No issues yet');
    await fireEvent.press(screen.getByTestId('audit-issues-new'));
    await fireEvent.changeText(await screen.findByTestId('audit-issue-form-title'), 'Cold aisle door left open');
    await fireEvent.press(screen.getByTestId('audit-issue-form-category-safety'));
    await fireEvent.press(screen.getByTestId('audit-issue-form-priority-critical'));
    await fireEvent.press(screen.getByTestId('audit-issue-form-location'));
    await fireEvent.press(await screen.findByTestId('audit-issue-form-locations-option-2'));
    await waitFor(() => expect(within(screen.getByTestId('audit-issue-form-location')).getByText('Beach Villa 101')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('audit-issue-form-assignee-row'));
    await fireEvent.press(await screen.findByTestId('audit-issue-form-picker-row-7'));
    await waitFor(() => expect(within(screen.getByTestId('audit-issue-form-assignee-row')).getByText('Test Person 7')).toBeTruthy());
    expect(screen.getByTestId('audit-issue-form-title').props.value).toBe('Cold aisle door left open');

    // The photo: uploaded at once, with nothing that ties it to an issue that does not exist yet.
    await fireEvent.press(await screen.findByRole('button', { name: 'Add photo' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Choose from library' }));
    await waitFor(() => expect(work.uploads.map((upload) => upload.type)).toEqual(['issue_photo']));
    expect(work.uploads[0].fields).not.toHaveProperty('issue_id');
    expect(work.issuePhotos.map((photo) => photo.issue_id)).toEqual([null]);
    expect(await screen.findByLabelText('New photo 1, opens full screen')).toBeTruthy();
    expect(discard).toHaveBeenCalledWith(PICKED.uri);

    await fireEvent.press(screen.getByTestId('audit-issue-form-save'));
    await waitFor(() => expect(server.applied('POST /audit/write/save_issue')).toHaveLength(1));
    const [sent] = server.requests('POST /audit/write/save_issue');
    expect(sent.body).toEqual({
      title: 'Cold aisle door left open',
      description: '',
      category: 'safety',
      priority: 'critical',
      location_id: 2,
      assigned_to: 7,
      due_date: '',
      photo_ids: [500],
    });
    expect(server.requests('POST /audit/upload')[0].idempotencyKey).toBeTruthy();
    expect(sent.idempotencyKey).toBeTruthy();
    // The server linked the photo to the new issue.
    expect(work.issuePhotos.map((photo) => photo.issue_id)).toEqual([1000]);
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Issue reported'));
    expect(await screen.findByTestId('audit-issue-1000')).toBeTruthy();
  });

  it('keeps Save off while a photo is on its way, so the issue is saved with the photo', async () => {
    pick.mockResolvedValue(PICKED);
    // The server holds the upload until the test lets it go.
    let letGo: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      letGo = resolve;
    });
    const { server, work } = await openList({ work: { issues: [], uploadGate: gate } });
    await screen.findByText('No issues yet');
    await fireEvent.press(screen.getByTestId('audit-issues-new'));
    await fireEvent.changeText(await screen.findByTestId('audit-issue-form-title'), 'Cold aisle door left open');
    await fireEvent.press(await screen.findByRole('button', { name: 'Add photo' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Choose from library' }));
    // The photo is on its way: the tile says so, the form says why Save waits, and Save sends nothing.
    expect(await screen.findByLabelText('New photo 1, uploading, opens full screen')).toBeTruthy();
    expect(screen.getByText('Sending a photo...')).toBeTruthy();
    expect(screen.getByTestId('audit-issue-form-save').props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByTestId('audit-issue-form-save'));
    expect(server.requests('POST /audit/write/save_issue')).toHaveLength(0);
    // The server answers: the photo is stored and Save can go.
    letGo();
    expect(await screen.findByLabelText('New photo 1, opens full screen')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('audit-issue-form-save').props.accessibilityState).not.toMatchObject({ disabled: true }));
    expect(work.uploads).toHaveLength(1);
  });

  it('says what the server said about a refused photo, and keeps the photo with a Retry', async () => {
    pick.mockResolvedValue(PICKED);
    await openList({ work: { issues: [], refuseUpload: validationFailed({ file: ['File too large. Maximum 10MB'] }) } });
    await screen.findByText('No issues yet');
    await fireEvent.press(screen.getByTestId('audit-issues-new'));
    await fireEvent.changeText(await screen.findByTestId('audit-issue-form-title'), 'Cold aisle door left open');
    await fireEvent.press(await screen.findByRole('button', { name: 'Add photo' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Choose from library' }));
    expect(await screen.findByLabelText('New photo 1, upload failed, opens full screen')).toBeTruthy();
    await waitFor(() => expect(toastStore.get().current?.message).toBe('File too large. Maximum 10MB'));
    expect(screen.getByRole('button', { name: 'Retry sending new photo 1' })).toBeTruthy();
  });

  it('keeps Save off while a photo failed, until it is sent again: the issue is never saved without it', async () => {
    pick.mockResolvedValue(PICKED);
    const { server, work } = await openList({ work: { issues: [], refuseUpload: validationFailed({ file: ['File too large. Maximum 10MB'] }) } });
    await screen.findByText('No issues yet');
    await fireEvent.press(screen.getByTestId('audit-issues-new'));
    await fireEvent.changeText(await screen.findByTestId('audit-issue-form-title'), 'Cold aisle door left open');
    await fireEvent.press(await screen.findByRole('button', { name: 'Add photo' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Choose from library' }));
    expect(await screen.findByLabelText('New photo 1, upload failed, opens full screen')).toBeTruthy();
    // The form says why Save is off, and Save sends nothing.
    expect(screen.getByText('A photo could not be sent. Retry it or remove it.')).toBeTruthy();
    expect(screen.getByTestId('audit-issue-form-save').props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByTestId('audit-issue-form-save'));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(server.requests('POST /audit/write/save_issue')).toHaveLength(0);
    // The server takes it on the second try: the line goes, Save sends the issue with the photo.
    work.refuseUpload = null;
    await fireEvent.press(screen.getByRole('button', { name: 'Retry sending new photo 1' }));
    expect(await screen.findByLabelText('New photo 1, opens full screen')).toBeTruthy();
    expect(screen.queryByText('A photo could not be sent. Retry it or remove it.')).toBeNull();
    await waitFor(() => expect(screen.getByTestId('audit-issue-form-save').props.accessibilityState).not.toMatchObject({ disabled: true }));
    await fireEvent.press(screen.getByTestId('audit-issue-form-save'));
    await waitFor(() => expect(server.applied('POST /audit/write/save_issue')).toHaveLength(1));
    expect((server.requests('POST /audit/write/save_issue')[0].body as Record<string, unknown>).photo_ids).toHaveLength(1);
  });

  it('lets the issue be saved once the failed photo is removed', async () => {
    pick.mockResolvedValue(PICKED);
    const { server } = await openList({ work: { issues: [], refuseUpload: validationFailed({ file: ['File too large. Maximum 10MB'] }) } });
    await screen.findByText('No issues yet');
    await fireEvent.press(screen.getByTestId('audit-issues-new'));
    await fireEvent.changeText(await screen.findByTestId('audit-issue-form-title'), 'Cold aisle door left open');
    await fireEvent.press(await screen.findByRole('button', { name: 'Add photo' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Choose from library' }));
    expect(await screen.findByLabelText('New photo 1, upload failed, opens full screen')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Remove new photo 1' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(screen.queryByLabelText('New photo 1, upload failed, opens full screen')).toBeNull());
    await waitFor(() => expect(screen.getByTestId('audit-issue-form-save').props.accessibilityState).not.toMatchObject({ disabled: true }));
    await fireEvent.press(screen.getByTestId('audit-issue-form-save'));
    await waitFor(() => expect(server.applied('POST /audit/write/save_issue')).toHaveLength(1));
    expect(server.requests('POST /audit/write/save_issue')[0].body).not.toHaveProperty('photo_ids');
  });

  it('names each chip group with a visible caption', async () => {
    await openList({ work: { issues: [] } });
    await screen.findByText('No issues yet');
    await fireEvent.press(screen.getByTestId('audit-issues-new'));
    const body = await screen.findByTestId('audit-issue-form-body');
    expect(within(body).getByText('Category')).toBeTruthy();
    expect(within(body).getByText('Priority')).toBeTruthy();
  });

  it('puts the server\'s field message under the input it is about, and keeps what was typed', async () => {
    await openList({
      work: { issues: [] },
      customize: (_server, portal) => {
        portal.overrides['write:save_issue'] = validationFailed({ title: ['Say where it is in the title.'] });
      },
    });
    await screen.findByText('No issues yet');
    await fireEvent.press(screen.getByTestId('audit-issues-new'));
    await fireEvent.changeText(await screen.findByTestId('audit-issue-form-title'), 'Cold aisle door left open');
    await fireEvent.press(screen.getByTestId('audit-issue-form-save'));
    expect(await screen.findByText('Say where it is in the title.')).toBeTruthy();
    expect(screen.getByTestId('audit-issue-form-title').props.value).toBe('Cold aisle door left open');
  });
});

describe('the detail', () => {
  it('shows the issue with who reported it, where it is, its photos and its comments', async () => {
    const { server } = await openDetail(2, {
      work: {
        issues: [rawIssue(2)],
        issuePhotos: [rawIssuePhoto(3, { issue_id: 2, file_path: `${FILE}photos/issues/test-3.jpg` })],
        issueComments: [rawIssueComment(9, { issue_id: 2, comment: 'Mop sent.' })],
      },
    });
    // The detail answer names no location: the place is looked up by its id in the website's places.
    expect(await screen.findByLabelText('Location: Main kitchen')).toBeTruthy();
    expect(screen.getByLabelText('Reported by: Test Person 7')).toBeTruthy();
    expect(screen.getByText('Mop sent.')).toBeTruthy();
    expect(screen.getByTestId('audit-issue-photos')).toBeTruthy();
    expect(within(screen.getByTestId('audit-issue-pills')).getByText('Open')).toBeTruthy();
    expect(within(screen.getByTestId('audit-issue-pills')).getByText('Maintenance')).toBeTruthy();
    expect(server.requests('GET /audit/read/get_issue').map((call) => call.query)).toEqual([{ id: '2' }]);
  });

  it('loads the photos of the issue from the portal with the Authorization header', async () => {
    const { app } = await openDetail(2, {
      work: {
        issues: [rawIssue(2)],
        issuePhotos: [rawIssuePhoto(3, { issue_id: 2, file_path: '/audit/photos/issues/test-3.jpg' })],
      },
    });
    const image = await screen.findByTestId('audit-issue-photos-image', { includeHiddenElements: true });
    expect(image.props.source).toEqual({
      uri: `${env.webBase}/audit/photos/issues/test-3.jpg`,
      headers: expect.objectContaining({ Authorization: `Bearer ${app.token}` }),
    });
  });

  it('opens the photo of the issue full screen when it is pressed, and closes it again', async () => {
    await openDetail(2, {
      work: {
        issues: [rawIssue(2)],
        issuePhotos: [rawIssuePhoto(3, { issue_id: 2, file_path: '/audit/photos/issues/test-3.jpg' })],
      },
    });
    const tile = await screen.findByTestId('audit-issue-photos-open');
    expect(tile.props.accessibilityRole).toBe('imagebutton');
    expect(tile.props.accessibilityLabel).toMatch(/^Photo.*, opens full screen$/);

    await fireEvent.press(tile);
    expect(await screen.findByTestId('audit-issue-photos-viewer')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Close photo' }));
    await waitFor(() => expect(screen.queryByTestId('audit-issue-photos-viewer')).toBeNull(), { timeout: 3000 });
  });

  it('resolves the issue with a note: the note goes on as a comment first, then the issue is resolved', async () => {
    const { server, work } = await openDetail(2, { work: { issues: [rawIssue(2, { status: 'in_progress' })] } });
    // From In progress there is one way forward, and the button names it.
    const statusButton = await screen.findByTestId('audit-issue-status');
    expect(within(statusButton).getByText('Resolve')).toBeTruthy();
    await fireEvent.press(statusButton);
    // With Resolve as the only way forward the button asks for the note at once.
    await fireEvent.changeText(await screen.findByTestId('audit-resolve-note'), 'The drain was unblocked.');
    await fireEvent.press(screen.getByTestId('audit-resolve-confirm'));
    await waitFor(() => expect(server.applied('POST /audit/write/add_issue_comment')).toHaveLength(1));
    await waitFor(() => expect(server.applied('POST /audit/write/resolve_issue')).toHaveLength(1));
    // The note is on the issue before the issue is closed.
    const order = server.requests('POST /audit/write/:action').map((call) => call.path);
    expect(order.indexOf('/audit/write/add_issue_comment')).toBeLessThan(order.indexOf('/audit/write/resolve_issue'));
    expect(server.requests('POST /audit/write/add_issue_comment')[0].body).toEqual({ issue_id: 2, comment: 'The drain was unblocked.' });
    expect(server.requests('POST /audit/write/resolve_issue')[0].body).toEqual({ id: 2 });
    expect(work.issues[0]).toMatchObject({ status: 'resolved', resolved_at: NOW_TEXT });
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Issue resolved'));
    await waitFor(() => expect(within(screen.getByTestId('audit-issue-pills')).getByText('Resolved')).toBeTruthy());
    expect(await screen.findByText('The drain was unblocked.')).toBeTruthy();
  });

  it('resolves without a note with one write', async () => {
    const { server } = await openDetail(2, { work: { issues: [rawIssue(2, { status: 'in_progress' })] } });
    await fireEvent.press(await screen.findByTestId('audit-issue-status'));
    await fireEvent.press(await screen.findByTestId('audit-resolve-confirm'));
    await waitFor(() => expect(server.applied('POST /audit/write/resolve_issue')).toHaveLength(1));
    expect(server.requests('POST /audit/write/add_issue_comment')).toHaveLength(0);
  });

  it('leaves the issue open, with the note kept as its comment, when the resolve itself is refused', async () => {
    const { server } = await openDetail(2, {
      work: { issues: [rawIssue(2, { status: 'in_progress' })] },
      customize: (_server, portal) => {
        portal.overrides['write:resolve_issue'] = forbidden('Permission denied');
      },
    });
    await fireEvent.press(await screen.findByTestId('audit-issue-status'));
    await fireEvent.changeText(await screen.findByTestId('audit-resolve-note'), 'The drain was unblocked.');
    await fireEvent.press(screen.getByTestId('audit-resolve-confirm'));
    await waitFor(() => expect(toastStore.get().current?.message).toBe("You don't have access to this."));
    // The note is on the issue (the comment write was accepted), the resolve itself was refused with 403, and the sheet stays open.
    expect(server.requests('POST /audit/write/add_issue_comment')[0]?.status).toBe(200);
    expect(server.requests('POST /audit/write/resolve_issue')[0]?.status).toBe(403);
    expect(screen.getByTestId('audit-resolve-note')).toBeTruthy();
  });

  it('starts progress from Open with save_issue, and sends the place, the assignee and the due day with the status: the server empties them when a body leaves them out', async () => {
    const { server, work } = await openDetail(1, {
      work: { issues: [rawIssue(1, { status: 'open', location_id: 2, assigned_to: 8, assigned_name: 'Test Person 8', due_date: '2026-12-01' })] },
    });
    await fireEvent.press(await screen.findByTestId('audit-issue-status'));
    expect(await screen.findByText('Change status')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'In progress' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Resolved' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'In progress' }));
    // The three fields as the server last told them, and no other: a form field would write the phone's copy over a newer edit.
    await waitFor(() =>
      expect(server.requests('POST /audit/write/save_issue')[0]?.body).toEqual({
        id: 1,
        status: 'in_progress',
        location_id: 2,
        assigned_to: 8,
        due_date: '2026-12-01',
      }),
    );
    // The place, the assignee and the due day are still on the issue afterwards. (The website's own button sends only the id and the
    // status, which empties them on the server.)
    expect(work.issues[0]).toMatchObject({ status: 'in_progress', title: 'Test issue 1', location_id: 2, assigned_to: 8, due_date: '2026-12-01', reported_by: 7 });
    await waitFor(() => expect(within(screen.getByTestId('audit-issue-pills')).getByText('In progress')).toBeTruthy());
  });

  it('sends the fields with a null one left out: no assignee and no due day are not sent', async () => {
    const { server, work } = await openDetail(1, { work: { issues: [rawIssue(1, { status: 'open' })] } });
    await fireEvent.press(await screen.findByTestId('audit-issue-status'));
    await fireEvent.press(await screen.findByRole('button', { name: 'In progress' }));
    await waitFor(() =>
      expect(server.requests('POST /audit/write/save_issue')[0]?.body).toEqual({
        id: 1,
        status: 'in_progress',
        location_id: 1,
      }),
    );
    expect(work.issues[0]).toMatchObject({ status: 'in_progress', location_id: 1, title: 'Test issue 1' });
  });

  it('offers Reopen once the issue is resolved, and no Edit', async () => {
    const { server } = await openDetail(3, { work: { issues: [rawIssue(3, { status: 'resolved', resolved_at: NOW_TEXT })] } });
    await screen.findByTestId('audit-issue-pills');
    expect(screen.queryByTestId('audit-issue-edit')).toBeNull();
    const statusButton = screen.getByTestId('audit-issue-status');
    expect(within(statusButton).getByText('Reopen')).toBeTruthy();
    // The button names the one step there is, and does it: no sheet with a single row to press.
    await fireEvent.press(statusButton);
    await waitFor(() =>
      expect(server.requests('POST /audit/write/save_issue')[0]?.body).toEqual({
        id: 3,
        status: 'open',
        location_id: 1,
      }),
    );
  });

  it('adds a comment', async () => {
    const { server } = await openDetail(1, { work: { issues: [rawIssue(1)] } });
    await screen.findByTestId('audit-issue-comments');
    await fireEvent.changeText(screen.getByTestId('audit-issue-composer-input'), 'Waiting for the supplier.');
    await fireEvent.press(screen.getByTestId('audit-issue-composer-send'));
    await waitFor(() => expect(server.requests('POST /audit/write/add_issue_comment')[0]?.body).toEqual({ issue_id: 1, comment: 'Waiting for the supplier.' }));
    expect(await screen.findByText('Waiting for the supplier.')).toBeTruthy();
  });

  it('sends a refused comment again as a new request, so the stored refusal is not replayed', async () => {
    const { server, work, portal } = await openDetail(1, { work: { issues: [rawIssue(1)] } });
    // The stand-in's own handler sits in the same table: keep it, to put it back.
    const handler = portal.overrides['write:add_issue_comment'];
    portal.overrides['write:add_issue_comment'] = forbidden('Permission denied');
    await screen.findByTestId('audit-issue-comments');
    await fireEvent.changeText(screen.getByTestId('audit-issue-composer-input'), 'Waiting for the supplier.');
    await fireEvent.press(screen.getByTestId('audit-issue-composer-send'));
    await waitFor(() => expect(server.requests('POST /audit/write/add_issue_comment')[0]?.status).toBe(403));
    // The permission is given on the website; the same words sent again are written, not answered with the stored 403.
    portal.overrides['write:add_issue_comment'] = handler;
    await fireEvent.changeText(screen.getByTestId('audit-issue-composer-input'), 'Waiting for the supplier.');
    await fireEvent.press(screen.getByTestId('audit-issue-composer-send'));
    await waitFor(() => expect(server.applied('POST /audit/write/add_issue_comment')).toHaveLength(2));
    const [first, second] = server.requests('POST /audit/write/add_issue_comment');
    expect(second.idempotencyKey).not.toBe(first.idempotencyKey);
    expect(second.status).toBe(200);
    expect(work.issueComments).toHaveLength(1);
  });

  it('adds the same words again as a second comment: a write that succeeded is not sent again under its old key', async () => {
    const { server, work } = await openDetail(1, { work: { issues: [rawIssue(1)] } });
    await screen.findByTestId('audit-issue-comments');
    for (let round = 1; round <= 2; round++) {
      await fireEvent.changeText(screen.getByTestId('audit-issue-composer-input'), 'Still waiting.');
      await fireEvent.press(screen.getByTestId('audit-issue-composer-send'));
      // The page read the issue again and shows every comment sent so far.
      await waitFor(() => expect(screen.getAllByText('Still waiting.')).toHaveLength(round));
    }
    const calls = server.applied('POST /audit/write/add_issue_comment');
    expect(calls).toHaveLength(2);
    expect(calls[1].idempotencyKey).not.toBe(calls[0].idempotencyKey);
    expect(work.issueComments.filter((comment) => comment.comment === 'Still waiting.')).toHaveLength(2);
  });

  it('posts the resolution note once, although the resolve\'s answer was lost and the person tries again', async () => {
    const { server, work } = await openDetail(2, { work: { issues: [rawIssue(2, { status: 'in_progress' })] } });
    await fireEvent.press(await screen.findByTestId('audit-issue-status'));
    await fireEvent.changeText(await screen.findByTestId('audit-resolve-note'), 'The drain was unblocked.');
    // The server resolves the issue, but its answer never reaches the phone.
    server.dropResponse({ match: 'POST /audit/write/resolve_issue' });
    await fireEvent.press(screen.getByTestId('audit-resolve-confirm'));
    await waitFor(() => expect(server.requests('POST /audit/write/resolve_issue')).toHaveLength(1));
    expect(server.requests('POST /audit/write/resolve_issue')[0].dropped).toBe(true);
    // The sheet stays open with the note, and the person tries again.
    expect(screen.getByTestId('audit-resolve-note').props.value).toBe('The drain was unblocked.');
    await waitFor(() => expect(screen.getByTestId('audit-resolve-confirm').props.accessibilityState).not.toMatchObject({ disabled: true }));
    await fireEvent.press(screen.getByTestId('audit-resolve-confirm'));
    await waitFor(() => expect(screen.queryByTestId('audit-resolve-note')).toBeNull());
    // The note went out twice but was added once: the second time it went out under the key of the first, and the server replayed.
    const comments = server.requests('POST /audit/write/add_issue_comment');
    expect(comments).toHaveLength(2);
    expect(comments.map((call) => call.replayed)).toEqual([false, true]);
    expect(server.applied('POST /audit/write/add_issue_comment')).toHaveLength(1);
    expect(work.issueComments.filter((comment) => comment.comment === 'The drain was unblocked.')).toHaveLength(1);
    await waitFor(() => expect(within(screen.getByTestId('audit-issue-pills')).getByText('Resolved')).toBeTruthy());
  });

  it('edits the issue without touching its status', async () => {
    const { server } = await openDetail(1, { work: { issues: [rawIssue(1, { status: 'in_progress' })] } });
    await fireEvent.press(await screen.findByTestId('audit-issue-edit'));
    const title = await screen.findByTestId('audit-issue-form-title');
    expect(title.props.value).toBe('Test issue 1');
    await fireEvent.changeText(title, 'Test issue 1, edited');
    await fireEvent.press(screen.getByTestId('audit-issue-form-save'));
    await waitFor(() => expect(server.applied('POST /audit/write/save_issue')).toHaveLength(1));
    const body = server.requests('POST /audit/write/save_issue')[0].body as Record<string, unknown>;
    expect(body).toMatchObject({ id: 1, title: 'Test issue 1, edited', category: 'maintenance', priority: 'high', location_id: 1 });
    expect(body).not.toHaveProperty('status');
  });
});

describe('delete', () => {
  const adminOpen = (options: OpenWorkOptions = {}) => openDetail(1, { caps: ADMIN_CAPS, work: { issues: [rawIssue(1)] }, ...options });

  it('asks first, in a destructive sheet, and sends nothing when the person cancels', async () => {
    const { server } = await adminOpen();
    await fireEvent.press(await screen.findByTestId('audit-issue-delete'));
    expect(await screen.findByText('Delete this issue?')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(server.requests('POST /audit/write/delete_issue')).toHaveLength(0);
  });

  it('deletes the issue once it is confirmed, tells the person, and goes back', async () => {
    const { server, work, app } = await adminOpen();
    await fireEvent.press(await screen.findByTestId('audit-issue-delete'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(server.applied('POST /audit/write/delete_issue')).toHaveLength(1));
    expect(server.requests('POST /audit/write/delete_issue')[0].body).toEqual({ id: 1 });
    expect(work.issues).toEqual([]);
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Issue deleted'));
    await waitFor(() => expect((app.router?.back.mock.calls.length ?? 0) + (app.router?.replace.mock.calls.length ?? 0)).toBeGreaterThan(0));
  });

  it('says the person has no access when the server refuses with 403', async () => {
    await adminOpen({
      customize: (_server, portal) => {
        portal.overrides['write:delete_issue'] = forbidden('Permission denied');
      },
    });
    await fireEvent.press(await screen.findByTestId('audit-issue-delete'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe("You don't have access to do that."));
    expect(screen.getByTestId('audit-issue-delete')).toBeTruthy();
  });
});

describe('who may write', () => {
  it('a viewer sees the list, with no Report button', async () => {
    await openList({ caps: VIEWER_CAPS, work: { issues: rows() } });
    await screen.findByTestId('audit-issue-1');
    expect(screen.queryByTestId('audit-issues-new')).toBeNull();
  });

  it('a viewer sees the page read-only: no Edit, no status button, no comment box, no Delete', async () => {
    await openDetail(1, { caps: VIEWER_CAPS, work: { issues: [rawIssue(1)] } });
    await screen.findByTestId('audit-issue-comments');
    for (const testID of ['audit-issue-edit', 'audit-issue-status', 'audit-issue-composer', 'audit-issue-delete']) expect(screen.queryByTestId(testID)).toBeNull();
  });

  it('an inspector gets the Report button, and no Delete on the page', async () => {
    await openList({ caps: INSPECTOR_CAPS, work: { issues: rows() } });
    await screen.findByTestId('audit-issue-1');
    expect(screen.getByTestId('audit-issues-new')).toBeTruthy();
  });

  it('an inspector gets Edit, status and comments on the page, and no Delete', async () => {
    await openDetail(1, { caps: INSPECTOR_CAPS, work: { issues: [rawIssue(1)] } });
    await screen.findByTestId('audit-issue-status');
    expect(screen.getByTestId('audit-issue-edit')).toBeTruthy();
    expect(screen.getByTestId('audit-issue-composer')).toBeTruthy();
    expect(screen.queryByTestId('audit-issue-delete')).toBeNull();
  });

  it('a manager has the write permission of issues but no Delete', async () => {
    await openList({ caps: MANAGER_CAPS, work: { issues: rows() } });
    await screen.findByTestId('audit-issue-1');
    expect(screen.getByTestId('audit-issues-new')).toBeTruthy();
  });

  it('a manager sees no Delete on the page', async () => {
    await openDetail(1, { caps: MANAGER_CAPS, work: { issues: [rawIssue(1)] } });
    await screen.findByTestId('audit-issue-status');
    expect(screen.queryByTestId('audit-issue-delete')).toBeNull();
  });

  it('an admin sees Delete on the page', async () => {
    await openDetail(1, { caps: ADMIN_CAPS, work: { issues: [rawIssue(1)] } });
    expect(await screen.findByTestId('audit-issue-delete')).toBeTruthy();
  });
});

/** Two pages shown one after the other on one cache, as a person moves from one page of the app to the next. */
function Then({ first, second, testID }: { first: ReactElement; second: ReactElement; testID: string }) {
  const [moved, setMoved] = useState(false);
  return moved ? (
    second
  ) : (
    <>
      {first}
      <Pressable testID={testID} onPress={() => setMoved(true)} />
    </>
  );
}

describe('the issues list and the investigation form, which both read the issues', () => {
  it('keep their answers apart: the list is whole after the investigations page was opened on the same cache', async () => {
    const { server } = await openWork(<Then first={<InvestigationsScreen />} second={<IssuesScreen />} testID="go-to-issues" />, {
      caps: MANAGER_CAPS,
      work: { issues: rows(), investigations: [rawInvestigation(1)] },
    });
    // The investigation form reads every issue for its Linked issue step once it is opened (and not before).
    await screen.findByTestId('audit-investigation-1');
    expect(server.requests('GET /audit/read/get_issues')).toHaveLength(0);
    await fireEvent.press(screen.getByTestId('audit-investigations-new'));
    await waitFor(() => expect(server.requests('GET /audit/read/get_issues').length).toBeGreaterThan(0));
    // The open sheet hides the page from a screen reader; the test's own switch sits under it.
    await fireEvent.press(screen.getByTestId('go-to-issues', { includeHiddenElements: true }));
    expect(await screen.findByTestId('audit-issue-2')).toBeTruthy();
    expect(rowIds()).toEqual(['audit-issue-2', 'audit-issue-1', 'audit-issue-3']);
  });

  it('the other way round: the form\'s linked-issue list shows the issues after the issues list was opened', async () => {
    await openWork(<Then first={<IssuesScreen />} second={<InvestigationsScreen />} testID="go-to-investigations" />, {
      caps: MANAGER_CAPS,
      work: { issues: rows(), investigations: [rawInvestigation(1)] },
    });
    expect(await screen.findByTestId('audit-issue-2')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('go-to-investigations'));
    await fireEvent.press(await screen.findByTestId('audit-investigations-new'));
    await fireEvent.press(await screen.findByTestId('audit-investigation-form-issue'));
    expect(await screen.findByTestId('audit-investigation-form-issues-option-2')).toBeTruthy();
    expect(screen.queryByTestId('audit-investigation-form-issues-loading')).toBeNull();
  });

  it('the list\'s key always carries its filters, and is never the bare family another reader could use', () => {
    expect(workKeys.issueList({ status: 'all', category: 'all' })).toEqual(['audit', 'issues', { status: 'all', category: 'all' }]);
    expect(workKeys.issueList({ status: 'open', category: 'safety' })).toEqual(['audit', 'issues', { status: 'open', category: 'safety' }]);
    expect(workKeys.issueChoices()).toEqual(['audit', 'issues', 'choices']);
  });
});
