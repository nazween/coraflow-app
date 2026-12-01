/**
 * The audit search through the harness (acceptance 8): the search waits 300 ms after the person stops typing, starts from two letters, groups the
 * hits by kind, and every hit opens the right screen.
 */
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, forbidden } from '@/testing';

import { AuditSearchScreen, SEARCH_DEBOUNCE_MS, groupResults } from '../core/SearchScreen';
import { openScreen, type OpenOptions } from '../core/testing/open';
import { rawInspection } from '../core/testing/portal';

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

const portal = (): OpenOptions['portal'] => ({
  inspections: [
    rawInspection(1, { template_name: 'Snagging', title: 'Snagging - 22 Nov 2026', status: 'in_progress' }),
    rawInspection(2, { template_name: 'Snagging', title: 'Snagging - 20 Nov 2026', status: 'completed' }),
    rawInspection(3, { template_name: 'Manager on Duty', title: 'Manager on Duty - 22 Nov 2026' }),
  ],
  actions: [
    { id: 7, title: 'Snag list for villa 101', status: 'open' },
    { id: 8, title: 'Paint the rail', status: 'open' },
    { id: 9, title: 'Snag follow-up', status: 'in_progress' },
  ],
});

const open = (options: OpenOptions = {}) => openScreen(<AuditSearchScreen />, { portal: portal(), ...options });
const type = (text: string) => fireEvent.changeText(screen.getByTestId('audit-search-field'), text);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('typing', () => {
  it('names its scope in the title, which stays while the person types and the placeholder is gone', async () => {
    await open();
    expect(await screen.findByRole('header', { name: 'Search CoraAudit' })).toBeTruthy();
    await type('snag');
    expect(screen.getByRole('header', { name: 'Search CoraAudit' })).toBeTruthy();
  });

  it('shows a hint, and asks the server nothing, before two letters are typed', async () => {
    const { server } = await open();
    expect(await screen.findByTestId('audit-search-hint')).toBeTruthy();
    await type('s');
    await sleep(SEARCH_DEBOUNCE_MS + 150);
    expect(server.requests('GET /audit/read/search')).toHaveLength(0);
    expect(screen.getByTestId('audit-search-hint')).toBeTruthy();
  });

  it('waits 300 ms after the last key, and sends one search with what was typed by then', async () => {
    const { server } = await open();
    await screen.findByTestId('audit-search-field');
    await type('sn');
    await sleep(100);
    await type('sna');
    await sleep(100);
    await type('snag');
    // Less than 300 ms since the last key: nothing has been sent yet.
    expect(server.requests('GET /audit/read/search')).toHaveLength(0);
    await waitFor(() => expect(server.requests('GET /audit/read/search')).toHaveLength(1));
    expect(server.requests('GET /audit/read/search')[0].query).toEqual({ query: 'snag' });
    await sleep(SEARCH_DEBOUNCE_MS + 100);
    expect(server.requests('GET /audit/read/search')).toHaveLength(1);
  });

  it('trims what was typed, and the debounce is 300 ms', async () => {
    expect(SEARCH_DEBOUNCE_MS).toBe(300);
    const { server } = await open();
    await screen.findByTestId('audit-search-field');
    await type('  snag  ');
    await waitFor(() => expect(server.requests('GET /audit/read/search')).toHaveLength(1));
    expect(server.requests('GET /audit/read/search')[0].query.query).toBe('snag');
  });

  it('goes back to the hint when the text is cleared', async () => {
    await open();
    await screen.findByTestId('audit-search-field');
    await type('snag');
    expect(await screen.findByTestId('audit-search-results')).toBeTruthy();
    await type('');
    expect(await screen.findByTestId('audit-search-hint')).toBeTruthy();
  });
});

describe('the results', () => {
  it('are grouped by kind: inspections, actions, then templates, each with its hits', async () => {
    await open();
    await screen.findByTestId('audit-search-field');
    await type('snag');
    expect(await screen.findByTestId('audit-search-group-inspection')).toBeTruthy();
    expect(screen.getByTestId('audit-search-group-action')).toBeTruthy();
    expect(screen.getByTestId('audit-search-group-template')).toBeTruthy();
    expect(screen.getByText('Inspections')).toBeTruthy();
    expect(screen.getByText('Actions')).toBeTruthy();
    expect(screen.getByText('Templates')).toBeTruthy();
    expect(within(screen.getByTestId('audit-search-hit-inspection-0')).getByText('Snagging - 22 Nov 2026')).toBeTruthy();
    expect(screen.getByTestId('audit-search-hit-inspection-1')).toBeTruthy();
    expect(within(screen.getByTestId('audit-search-hit-action-0')).getByText('Snag list for villa 101')).toBeTruthy();
    expect(within(screen.getByTestId('audit-search-hit-template-0')).getByText('Snagging')).toBeTruthy();
    expect(screen.queryByText('Paint the rail')).toBeNull();
  });

  it('leaves out the group of a kind with no hit', async () => {
    await open();
    await screen.findByTestId('audit-search-field');
    await type('paint');
    expect(await screen.findByTestId('audit-search-group-action')).toBeTruthy();
    expect(screen.queryByTestId('audit-search-group-inspection')).toBeNull();
    expect(screen.queryByTestId('audit-search-group-template')).toBeNull();
  });

  it('shows an inspection\'s status as a pill with a word, never as the website\'s "In_progress"', async () => {
    await open();
    await screen.findByTestId('audit-search-field');
    await type('snag');
    expect(await screen.findByTestId('audit-search-hit-inspection-0')).toBeTruthy();
    expect(within(screen.getByTestId('audit-search-status-inspection-0')).getByText('In progress')).toBeTruthy();
    expect(within(screen.getByTestId('audit-search-status-inspection-1')).getByText('Completed')).toBeTruthy();
    expect(screen.queryByText('In_progress')).toBeNull();
  });

  it('does not repeat "Template" under a template hit, and writes an action\'s status in words', async () => {
    await open();
    await screen.findByTestId('audit-search-field');
    await type('snag');
    expect(await screen.findByTestId('audit-search-hit-template-0')).toBeTruthy();
    expect(within(screen.getByTestId('audit-search-hit-template-0')).queryByText('Template')).toBeNull();
    expect(screen.getByRole('header', { name: 'Templates' })).toBeTruthy();
    const followUp = screen.getByTestId('audit-search-hit-action-1');
    expect(within(followUp).getByText('Snag follow-up')).toBeTruthy();
    expect(within(followUp).getByText('In progress')).toBeTruthy();
  });

  it('opens an inspection in progress in the runner, and a completed one in the report', async () => {
    const { app } = await open();
    await screen.findByTestId('audit-search-field');
    await type('snagging');
    await fireEvent.press(await screen.findByTestId('audit-search-hit-inspection-0'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/audit/run/1');
    await fireEvent.press(screen.getByTestId('audit-search-hit-inspection-1'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/audit/report/2');
  });

  it('opens an action and a template on their own screens', async () => {
    const { app } = await open();
    await screen.findByTestId('audit-search-field');
    await type('snag');
    await fireEvent.press(await screen.findByTestId('audit-search-hit-action-0'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/audit/actions/7');
    await fireEvent.press(screen.getByTestId('audit-search-hit-template-0'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/audit/templates/2');
  });

  it('says there are no results for what was asked', async () => {
    await open();
    await screen.findByTestId('audit-search-field');
    await type('zzzz');
    const empty = await screen.findByTestId('audit-search-empty');
    expect(within(empty).getByText('No results')).toBeTruthy();
    expect(within(empty).getByText('Nothing in CoraAudit matches "zzzz".')).toBeTruthy();
  });
});

describe('the states', () => {
  it('offers Try again when the search fails, and recovers', async () => {
    const { server } = await open({
      customize: (s) => {
        s.failNext(apiError('server_error', 'Something went wrong.', 500), { match: 'GET /audit/read/search', times: 6 });
      },
    });
    await screen.findByTestId('audit-search-field');
    await type('snag');
    const error = await screen.findByTestId('audit-search-error', undefined, { timeout: 20000 });
    server.clearFailures();
    await fireEvent.press(within(error).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('audit-search-results')).toBeTruthy();
  });

  it('says it cannot search when the phone is offline and nothing is saved', async () => {
    const { app } = await open();
    await screen.findByTestId('audit-search-field');
    await app.setOnline(false);
    await type('snag');
    expect(await screen.findByTestId('audit-search-offline')).toBeTruthy();
  });

  it('says "You don\'t have access" when the server says 403', async () => {
    await open({
      customize: (_server, p) => {
        p.overrides['read:search'] = forbidden();
      },
    });
    await screen.findByTestId('audit-search-field');
    await type('snag');
    expect(await screen.findByTestId('audit-search-forbidden')).toBeTruthy();
  });

  it('shows the same without audit.access, and asks the server nothing', async () => {
    const { server } = await open({ caps: ['audit.menu'] });
    expect(await screen.findByTestId('audit-search-forbidden')).toBeTruthy();
    expect(server.requests('GET /audit/read/search')).toHaveLength(0);
  });
});

describe('groupResults', () => {
  it('orders the groups and keeps each group\'s hits in the server\'s order', () => {
    const groups = groupResults([
      { type: 'template', title: 'T', subtitle: '', url: 'u' },
      { type: 'action', title: 'A1', subtitle: '', url: 'u' },
      { type: 'inspection', title: 'I1', subtitle: '', url: 'u' },
      { type: 'action', title: 'A2', subtitle: '', url: 'u' },
    ]);
    expect(groups.map((group) => group.kind)).toEqual(['inspection', 'action', 'template']);
    expect(groups[1].hits.map((hit) => hit.title)).toEqual(['A1', 'A2']);
    expect(groupResults([])).toEqual([]);
  });
});
