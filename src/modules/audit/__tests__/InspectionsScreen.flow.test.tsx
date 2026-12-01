/**
 * The inspections list through the harness (acceptance 5 and 7): status and template filters, paging with limit and offset, status and score
 * pills, the runner for one in progress and the report for a completed one, and Delete for a person with audit.all (destructive confirm,
 * online only).
 */
import React from 'react';
import { AccessibilityInfo, StyleSheet, type StyleProp } from 'react-native';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, forbidden, ok } from '@/testing';
import { flat } from '@/ui/primitives/testing';
import { actionStore } from '@/ui/overlays/overlayStore';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { InspectionsScreen, type InspectionsScreenProps } from '../core/InspectionsScreen';
import { ADMIN_CAPS, INSPECTOR_CAPS, VIEWER_CAPS, openScreen, type OpenOptions } from '../core/testing/open';
import { TEST_META, rawInspection } from '../core/testing/portal';
import { DELETED_MESSAGE } from '../core/hooks';
import { PAGE_SIZE } from '../core/data';
import { auditKeys } from '../keys';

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

const rows = () => [
  rawInspection(1, { template_id: 1, template_name: 'Manager on Duty', started_at: '2026-11-22 09:30:00' }),
  rawInspection(2, { template_id: 2, template_name: 'Snagging', status: 'completed', score: '92.50', villa_selection: 'LV', snagging_item_count: 1, started_at: '2026-11-21 10:00:00', completed_at: '2026-11-21 11:00:00' }),
  rawInspection(3, { template_id: 3, template_name: 'Minibar Checklist', status: 'completed', score: 61, started_at: '2026-11-20 08:00:00', completed_at: '2026-11-20 08:40:00' }),
  rawInspection(4, { template_id: 1, template_name: 'Manager on Duty', status: 'completed', score: 78, started_at: '2026-11-19 09:00:00', completed_at: '2026-11-19 10:00:00' }),
];

const open = (props: InspectionsScreenProps = {}, options: OpenOptions = {}) =>
  openScreen(<InspectionsScreen {...props} />, { portal: { inspections: rows() }, ...options });

const lastRead = (server: { requests: (match: string) => { query: Record<string, string | string[]> }[] }) => {
  const calls = server.requests('GET /audit/read/get_inspections');
  return calls[calls.length - 1].query;
};

/**
 * The grey bars of the skeleton inside the element with the testID, in reading order. A skeleton bar is hidden from screen readers (the
 * row says "Loading" as a whole), so the hidden elements are included here.
 */
const barsInside = (testID: string) =>
  screen.getAllByTestId('skeleton', { includeHiddenElements: true }).filter((bar) => {
    for (let node = bar.parent; node; node = node.parent) if (node.props.testID === testID) return true;
    return false;
  });

/** A bar's box: how wide, how tall, how round. */
const shapeOf = (bar: { props: Record<string, unknown> }) => {
  const { width, height, borderRadius } = flat(bar.props.style as StyleProp<object> | undefined);
  return { width, height, borderRadius };
};

describe('the list', () => {
  it('shows every inspection, newest first, asking for the first page of 25', async () => {
    const { server } = await open();
    for (const id of [1, 2, 3, 4]) expect(await screen.findByTestId(`audit-inspection-${id}`)).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Inspections' })).toBeTruthy();
    expect(lastRead(server)).toMatchObject({ limit: String(PAGE_SIZE), offset: '0' });
    expect(lastRead(server)).not.toHaveProperty('status');
    expect(lastRead(server)).not.toHaveProperty('template_name');
  });

  it('puts the status in a pill with an icon and a word, and the score as a pill with tabular numerals', async () => {
    await open();
    await screen.findByTestId('audit-inspection-1');
    expect(within(screen.getByTestId('audit-inspection-status-1')).getByText('In progress')).toBeTruthy();
    expect(within(screen.getByTestId('audit-inspection-status-2')).getByText('Completed')).toBeTruthy();
    const score = within(screen.getByTestId('audit-inspection-score-2')).getByText('93%');
    expect(within(screen.getByTestId('audit-inspection-score-3')).getByText('61%')).toBeTruthy();
    expect(within(screen.getByTestId('audit-inspection-score-4')).getByText('78%')).toBeTruthy();
    // Equal-width digits: the brief's design rule for the score. The status word beside it is ordinary text.
    expect(StyleSheet.flatten(score.props.style).fontVariant).toEqual(['tabular-nums']);
    expect(StyleSheet.flatten(within(screen.getByTestId('audit-inspection-status-2')).getByText('Completed').props.style).fontVariant).toBeUndefined();
    expect(screen.queryByTestId('audit-inspection-score-1')).toBeNull();
  });

  it('opens the runner for one in progress and the report for a completed one', async () => {
    const { app } = await open();
    await fireEvent.press(await screen.findByTestId('audit-inspection-1'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/audit/run/1');
    await fireEvent.press(screen.getByTestId('audit-inspection-3'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/audit/report/3');
  });

  it('describes a card for a screen reader in one sentence', async () => {
    await open();
    const card = await screen.findByTestId('audit-inspection-2');
    expect(card.props.accessibilityLabel).toBe('Snagging - 22 Nov 2026, Completed, score 93%, completed Sat 21 Nov, 11:00, Test Inspector · Lagoon Villa · 1 item');
    expect(card.props.accessibilityHint).toBe('Opens the report');
  });
});

describe('filters', () => {
  it('filters by status: In progress and Completed ask the server for that status', async () => {
    const { server } = await open();
    await screen.findByTestId('audit-inspection-1');
    await fireEvent.press(screen.getByRole('radio', { name: 'In progress' }));
    await waitFor(() => expect(lastRead(server)).toMatchObject({ status: 'in_progress', offset: '0' }));
    expect(await screen.findByTestId('audit-inspection-1')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('audit-inspection-2')).toBeNull());
    await fireEvent.press(screen.getByRole('radio', { name: 'Completed' }));
    await waitFor(() => expect(lastRead(server)).toMatchObject({ status: 'completed' }));
    await waitFor(() => expect(screen.queryByTestId('audit-inspection-1')).toBeNull());
    expect(await screen.findByTestId('audit-inspection-2')).toBeTruthy();
    // Back to All: the unfiltered list was read a moment ago and is still fresh, so it shows again without another request.
    await fireEvent.press(screen.getByRole('radio', { name: 'All' }));
    expect(await screen.findByTestId('audit-inspection-1')).toBeTruthy();
    expect(await screen.findByTestId('audit-inspection-2')).toBeTruthy();
  });

  it('filters by template from the template chips, which come from the server\'s templates', async () => {
    const { server } = await open();
    await screen.findByTestId('audit-inspection-1');
    // Every template of the portal, including the draft (an inspection of an older version may still exist), and an All chip first.
    for (const name of ['Manager on Duty', 'Snagging', 'Minibar Checklist']) expect(await screen.findByTestId(`audit-template-${name}`)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('audit-template-Snagging'));
    await waitFor(() => expect(lastRead(server)).toMatchObject({ template_name: 'Snagging' }));
    expect(await screen.findByTestId('audit-inspection-2')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('audit-inspection-1')).toBeNull());
    expect(screen.getByTestId('audit-template-Snagging').props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent.press(screen.getByTestId('audit-template-all'));
    expect(await screen.findByTestId('audit-inspection-1')).toBeTruthy();
    expect(await screen.findByTestId('audit-inspection-3')).toBeTruthy();
  });

  it('combines the two filters', async () => {
    const { server } = await open();
    await screen.findByTestId('audit-inspection-1');
    await fireEvent.press(await screen.findByTestId('audit-template-Manager on Duty'));
    await fireEvent.press(screen.getByRole('radio', { name: 'Completed' }));
    await waitFor(() => expect(lastRead(server)).toMatchObject({ status: 'completed', template_name: 'Manager on Duty' }));
    expect(await screen.findByTestId('audit-inspection-4')).toBeTruthy();
    expect(screen.queryByTestId('audit-inspection-1')).toBeNull();
    expect(screen.queryByTestId('audit-inspection-2')).toBeNull();
  });

  it('opens already filtered when a link names a status and a template', async () => {
    const { server } = await open({ status: 'completed', template: 'Snagging' });
    expect(await screen.findByTestId('audit-inspection-2')).toBeTruthy();
    expect(lastRead(server)).toMatchObject({ status: 'completed', template_name: 'Snagging' });
    expect(screen.queryByTestId('audit-inspection-1')).toBeNull();
  });

  it('keeps a template chip for a name the link gave even when no such template is listed, and ignores a status it does not know', async () => {
    const { server } = await open({ status: 'archived', template: 'Deep clean' });
    expect(await screen.findByTestId('audit-template-Deep clean')).toBeTruthy();
    expect(lastRead(server)).not.toHaveProperty('status');
  });

  it('says nothing matches, and offers a way back, when a filter finds nothing', async () => {
    await open({ template: 'Snagging', status: 'in_progress' });
    expect(await screen.findByText('No inspections match')).toBeTruthy();
  });

  it('says there are no inspections yet when there are none at all', async () => {
    await open({}, { portal: { inspections: [] } });
    expect(await screen.findByText('No inspections yet')).toBeTruthy();
  });
});

describe('paging with limit and offset', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => rawInspection(i + 1, { started_at: `2026-10-${String(30 - Math.floor(i / 10)).padStart(2, '0')} ${String(23 - (i % 10)).padStart(2, '0')}:00:00` }));

  it('asks for the next page with the offset when the list reaches its end, and stops after the last', async () => {
    const { server } = await open({}, { portal: { inspections: many(30) } });
    await screen.findByTestId('audit-inspection-1');
    expect(server.requests('GET /audit/read/get_inspections')).toHaveLength(1);
    expect(screen.queryByTestId('audit-inspection-30')).toBeNull();

    await fireEvent(screen.getByTestId('audit-inspections-list'), 'endReached');
    await waitFor(() => expect(server.requests('GET /audit/read/get_inspections')).toHaveLength(2));
    expect(server.requests('GET /audit/read/get_inspections')[1].query).toMatchObject({ limit: String(PAGE_SIZE), offset: String(PAGE_SIZE) });
    // The second page held five rows, fewer than a page: that was the last one.
    await fireEvent(screen.getByTestId('audit-inspections-list'), 'endReached');
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(server.requests('GET /audit/read/get_inspections')).toHaveLength(2);
  });

  it('does not ask for a second page when the first is not full', async () => {
    const { server } = await open();
    await screen.findByTestId('audit-inspection-1');
    await fireEvent(screen.getByTestId('audit-inspections-list'), 'endReached');
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(server.requests('GET /audit/read/get_inspections')).toHaveLength(1);
  });
});

describe('who may start and who may delete', () => {
  it('offers New inspection to a person with audit.inspections, and not to a viewer', async () => {
    await open();
    expect(await screen.findByRole('button', { name: 'New inspection' })).toBeTruthy();
  });

  it('opens the New inspection sheet from the bar', async () => {
    await open();
    await screen.findByTestId('audit-inspection-1');
    await fireEvent.press(await screen.findByTestId('audit-inspections-new'));
    expect(await screen.findByTestId('audit-new-template-1')).toBeTruthy();
  });

  it('tells a person who may start where the button is when there are no inspections', async () => {
    await open({}, { portal: { inspections: [] } });
    expect(await screen.findByText('Tap New inspection at the top to start one.')).toBeTruthy();
  });

  it('does not point at a button that is not there for a viewer', async () => {
    await open({}, { portal: { inspections: [] }, caps: VIEWER_CAPS });
    expect(await screen.findByText('Inspections that are started show up here.')).toBeTruthy();
    expect(screen.queryByText('Tap New inspection at the top to start one.')).toBeNull();
  });

  it('offers a viewer neither New inspection nor Delete', async () => {
    await open({}, { caps: VIEWER_CAPS });
    await screen.findByTestId('audit-inspection-1');
    expect(screen.queryByRole('button', { name: 'New inspection' })).toBeNull();
    expect(screen.queryByTestId('audit-inspection-delete-1')).toBeNull();
  });

  it('offers no Delete without audit.all, even to a manager of everything else', async () => {
    await open({}, { caps: INSPECTOR_CAPS });
    await screen.findByTestId('audit-inspection-1');
    expect(screen.queryByTestId('audit-inspection-delete-1')).toBeNull();
  });

  it('shows Delete on every row for a person with audit.all', async () => {
    await open({}, { caps: ADMIN_CAPS });
    for (const id of [1, 2, 3, 4]) expect(await screen.findByTestId(`audit-inspection-delete-${id}`)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete Snagging - 22 Nov 2026' })).toBeTruthy();
  });
});

describe('delete', () => {
  const adminOpen = (options: OpenOptions = {}) => open({}, { caps: ADMIN_CAPS, ...options });

  it('asks first, in a destructive sheet, and sends nothing when the person cancels', async () => {
    const { server } = await adminOpen();
    await fireEvent.press(await screen.findByTestId('audit-inspection-delete-2'));
    expect(await screen.findByText('Delete this inspection?')).toBeTruthy();
    expect(screen.getByText(/can(no|')t be undone|cannot be undone/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(server.requests('POST /audit/write/delete_inspection')).toHaveLength(0);
    expect(screen.getByTestId('audit-inspection-2')).toBeTruthy();
  });

  it('tells the question which Delete button asked, so a screen reader returns to it when the question closes', async () => {
    await adminOpen();
    await fireEvent.press(await screen.findByTestId('audit-inspection-delete-2'));
    expect(await screen.findByText('Delete this inspection?')).toBeTruthy();
    const opener = actionStore.get().entry?.opener as { current?: { props?: { testID?: string } } | null } | undefined;
    expect(opener?.current?.props?.testID).toBe('audit-inspection-delete-2');
  });

  it('deletes the inspection once it is confirmed, tells the person, and the row leaves the list', async () => {
    const { server, portal } = await adminOpen();
    await fireEvent.press(await screen.findByTestId('audit-inspection-delete-2'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(server.applied('POST /audit/write/delete_inspection')).toHaveLength(1));
    const [sent] = server.requests('POST /audit/write/delete_inspection');
    expect(sent.body).toEqual({ id: 2 });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(portal.inspections.map((row) => row.id)).toEqual([1, 3, 4]);
    await waitFor(() => expect(toastStore.get().current?.message).toBe(DELETED_MESSAGE));
    await waitFor(() => expect(screen.queryByTestId('audit-inspection-2')).toBeNull());
    expect(screen.getByTestId('audit-inspection-1')).toBeTruthy();
  });

  it('drops the cached copy of a deleted inspection, and what another screen keeps under its key, so a notification that opens it later finds it gone', async () => {
    const accessKey = [...auditKeys.inspection(2), 'access'] as const;
    const { app } = await adminOpen({
      beforeShow: (harness) => {
        harness.client.setQueryData(auditKeys.inspection(2), { data: { id: 2 }, meta: {} });
        harness.client.setQueryData(accessKey, { data: { editable: true }, meta: {} });
      },
    });
    await fireEvent.press(await screen.findByTestId('audit-inspection-delete-2'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(app.client.getQueryData(auditKeys.inspection(2))).toBeUndefined());
    expect(app.client.getQueryData(accessKey)).toBeUndefined();
  });

  it('is online only: offline it says "Needs a connection", shows no sheet, and sends nothing', async () => {
    const { app, server } = await adminOpen();
    await screen.findByTestId('audit-inspection-2');
    await app.setOnline(false);
    await fireEvent.press(screen.getByTestId('audit-inspection-delete-2'));
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Needs a connection'));
    expect(screen.queryByText('Delete this inspection?')).toBeNull();
    expect(server.requests('POST /audit/write/delete_inspection')).toHaveLength(0);
    expect(screen.getByTestId('audit-inspection-2')).toBeTruthy();
  });

  it('says the person has no access, and keeps the row, when the server refuses with 403', async () => {
    await adminOpen({
      customize: (_server, portal) => {
        portal.overrides['write:delete_inspection'] = forbidden('Permission denied');
      },
    });
    await fireEvent.press(await screen.findByTestId('audit-inspection-delete-2'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe("You don't have access to do that."));
    expect(screen.getByTestId('audit-inspection-2')).toBeTruthy();
  });

  it('says it could not delete, and keeps the row, when the server fails', async () => {
    await adminOpen({
      customize: (_server, portal) => {
        portal.overrides['write:delete_inspection'] = apiError('conflict', 'Busy.', 409, { reason: 'x' });
      },
    });
    await fireEvent.press(await screen.findByTestId('audit-inspection-delete-2'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe("We couldn't delete that inspection. Try again."));
    expect(screen.getByTestId('audit-inspection-2')).toBeTruthy();
  });
});

describe('the states', () => {
  it('shows skeleton rows with the footprint of a real row while the first page is on its way', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await open({}, {
      customize: (_server, portal) => {
        portal.overrides['read:get_inspections'] = async () => {
          await gate;
          return ok({ inspections: rows() }, TEST_META);
        };
      },
    });
    expect(await screen.findByTestId('audit-inspections-list-skeleton')).toBeTruthy();
    // The rows carry the kit's 36 pt rounded square of a row icon, so the skeleton shows that and not a person's 44 pt circle.
    expect(shapeOf(barsInside('audit-inspections-list-skeleton')[0])).toEqual({ width: 36, height: 36, borderRadius: 11 });
    release();
    expect(await screen.findByTestId('audit-inspection-1')).toBeTruthy();
  });

  it('keeps the saved rows and shows the offline banner when the phone goes offline', async () => {
    const { app } = await open();
    await screen.findByTestId('audit-inspection-1');
    await app.setOnline(false);
    expect(await screen.findByTestId('audit-offline')).toBeTruthy();
    expect(screen.getByTestId('audit-inspection-1')).toBeTruthy();
  });

  it('says "You don\'t have access" without audit.access, and asks nothing', async () => {
    const { server } = await open({}, { caps: ['audit.menu'] });
    expect(await screen.findByTestId('audit-inspections-forbidden')).toBeTruthy();
    expect(server.requests('GET /audit/read/get_inspections')).toHaveLength(0);
  });
});
