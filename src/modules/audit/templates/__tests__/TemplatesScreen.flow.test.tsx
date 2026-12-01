/**
 * The templates list through the harness (acceptance 1 and 7): what a row shows, the search and the status filter, who may publish and
 * delete, and what the screen does while it loads, when it fails, when there is nothing and when the phone is offline.
 */
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { apiError, forbidden, ok } from '@/testing';
import { resetNetMonitor } from '@/lib/net';
import { actionStore } from '@/ui/overlays/overlayStore';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { rawTemplate } from '../../core/testing/fixtures';
import { MANAGER_CAPS, VIEWER_CAPS, openScreen, type OpenOptions } from '../../core/testing/open';
import { TemplateBuilderScreen } from '../screens/TemplateBuilderScreen';
import {
  DELETE_FAILED_MESSAGE,
  DELETED_MESSAGE,
  PUBLISHED_MESSAGE,
  PUBLISH_FAILED_MESSAGE,
  UNPUBLISHED_MESSAGE,
  TemplatesScreen,
  templatesSummary,
  type TemplatesScreenProps,
} from '../screens/TemplatesScreen';
import { TEST_META, installTemplates, poolTemplate } from '../testing/portal';

configure({ asyncUtilTimeout: 15000 });

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

const rows = () => [
  poolTemplate(7),
  rawTemplate(4, { name: 'Draft checklist', description: 'Night walk of the jetty.', category: 'Security', is_published: 0, section_count: 1, question_count: 3, updated_at: '2026-11-10 08:00:00' }),
  rawTemplate(2, { name: 'Snagging', is_published: 1, section_count: 3, question_count: 18, updated_at: '2026-11-12 07:15:00' }),
];

const open = (props: TemplatesScreenProps = {}, options: OpenOptions = {}) =>
  openScreen(<TemplatesScreen {...props} />, {
    caps: MANAGER_CAPS,
    customize: (_server, portal) => {
      installTemplates(portal, rows());
    },
    ...options,
  });

const publishedOf = (id: number) => within(screen.getByTestId(`audit-template-status-${id}`)).getByText(/^(Published|Draft)$/).props.children;

const listIs = async (...ids: number[]) => {
  await waitFor(() => expect(screen.getAllByTestId(/^audit-template-\d+$/).map((row) => row.props.testID)).toEqual(ids.map((id) => `audit-template-${String(id)}`)));
};

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('the list', () => {
  it('shows every template the server sends, in its order, with the status as a pill, the counts and the last change', async () => {
    const { server } = await open();
    await listIs(7, 4, 2);
    expect(server.requests('GET /audit/read/get_templates')[0]?.query).not.toHaveProperty('published_only');
    const first = screen.getByTestId('audit-template-7');
    expect(within(first).getByText('Pool safety check')).toBeTruthy();
    expect(within(first).getByText('Operations · 3 sections · 4 questions\nChanged Tue 10 Nov, 08:00')).toBeTruthy();
    expect(publishedOf(7)).toBe('Published');
    expect(publishedOf(4)).toBe('Draft');
    expect(screen.getByTestId('audit-template-4').props.accessibilityLabel).toBe('Draft checklist, Draft, Security · 1 section · 3 questions, Changed Tue 10 Nov, 08:00');
    expect(screen.getByTestId('audit-template-2').props.accessibilityHint).toBe('Opens the template builder');
  });

  it('keeps More actions outside the row button, so a screen reader can open the menu on its own', async () => {
    await open();
    const row = await screen.findByTestId('audit-template-4');
    const more = screen.getByTestId('audit-template-more-4');
    expect(within(row).queryByTestId('audit-template-more-4')).toBeNull();
    await fireEvent.press(more);
    expect(await screen.findByRole('button', { name: 'Publish' })).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Delete' })).toBeTruthy();
  });

  it('asks for the list again after a new template is saved, so the new row is there without a pull to refresh', async () => {
    const { server } = await openScreen(
      <>
        <TemplatesScreen />
        <TemplateBuilderScreen />
      </>,
      {
        caps: MANAGER_CAPS,
        customize: (_server, portal) => {
          installTemplates(portal, rows());
        },
      },
    );
    await listIs(7, 4, 2);
    const before = server.requests('GET /audit/read/get_templates').length;
    await fireEvent.changeText(screen.getByTestId('audit-builder-name'), 'Jetty walk');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(server.requests('GET /audit/read/get_templates').length).toBeGreaterThan(before));
    // The new read is counted when it is sent. The row is painted when the answer arrives.
    expect(await screen.findByText('Jetty walk')).toBeTruthy();
  });

  it('counts the templates under the title', () => {
    expect(templatesSummary([{ is_published: true }, { is_published: false }, { is_published: true }])).toBe('3 templates · 2 published');
    expect(templatesSummary([{ is_published: false }])).toBe('1 template, none published');
    expect(templatesSummary([])).toBe('');
  });

  it('opens the builder for a template, and New template opens an empty one', async () => {
    const { app } = await open();
    await fireEvent.press(await screen.findByTestId('audit-template-7'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/audit/templates/7');
    await fireEvent.press(screen.getByTestId('audit-templates-new'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/audit/templates/new');
  });

  it('opens on the drafts when the route says so', async () => {
    await open({ filter: 'draft' });
    await listIs(4);
  });
});

describe('the search and the status', () => {
  it('keeps the templates whose name, description or category has the word', async () => {
    await open();
    await listIs(7, 4, 2);
    await fireEvent.changeText(screen.getByTestId('audit-templates-search'), 'JETTY');
    await listIs(4);
    await fireEvent.changeText(screen.getByTestId('audit-templates-search'), 'snag');
    await listIs(2);
  });

  it('shows the drafts only, or the published ones only', async () => {
    await open();
    await listIs(7, 4, 2);
    await fireEvent.press(screen.getByRole('radio', { name: /^Drafts/ }));
    await listIs(4);
    await fireEvent.press(screen.getByRole('radio', { name: /^Published/ }));
    await listIs(7, 2);
  });

  it('says when nothing matches, and clears the search and the status on request', async () => {
    await open({ filter: 'draft' });
    await listIs(4);
    await fireEvent.changeText(screen.getByTestId('audit-templates-search'), 'nothing like this');
    expect(await screen.findByText('No templates match')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Clear the search and the status' }));
    await listIs(7, 4, 2);
  });
});

describe('who may change a template', () => {
  it('gives a person without audit.templates a read-only list: no New template, no More actions, and a row still opens the template', async () => {
    const { app } = await open({}, { caps: VIEWER_CAPS });
    const row = await screen.findByTestId('audit-template-7');
    expect(screen.queryByTestId('audit-templates-new')).toBeNull();
    expect(screen.queryByTestId('audit-template-more-7')).toBeNull();
    expect(screen.queryByTestId('audit-template-more-4')).toBeNull();
    expect(row.props.accessibilityHint).toBe('Opens the template');
    await fireEvent.press(row);
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/audit/templates/7');
  });

  it('refuses the whole page to somebody who cannot open CoraAudit', async () => {
    await open({}, { caps: [] });
    expect(await screen.findByTestId('audit-templates-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('audit-templates-search')).toBeNull();
  });

  it('shows the forbidden state, with no way to retry, when the server answers 403', async () => {
    await open({}, {
      customize: (_server, portal) => {
        installTemplates(portal, rows());
        portal.overrides['read:get_templates'] = forbidden("You don't have access to this.");
      },
    });
    expect(await screen.findByTestId('audit-templates-forbidden')).toBeTruthy();
    expect(screen.queryByText('Try again')).toBeNull();
  });
});

describe('publish', () => {
  it('publishes a draft from its More actions: one request with the id, a new pill and a message', async () => {
    const { server, portal } = await open();
    await listIs(7, 4, 2);
    await fireEvent.press(screen.getByTestId('audit-template-more-4'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(server.applied('POST /audit/write/publish_template')).toHaveLength(1));
    const [sent] = server.requests('POST /audit/write/publish_template');
    expect(sent.body).toEqual({ id: 4, publish: 1 });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(portal.templates.find((row) => row.id === 4)?.is_published).toBe(1);
    await waitFor(() => expect(publishedOf(4)).toBe('Published'));
    await waitFor(() => expect(toastStore.get().current?.message).toBe(PUBLISHED_MESSAGE));
  });

  it('offers Unpublish for a published template and takes the pill back to Draft', async () => {
    const { server } = await open();
    await listIs(7, 4, 2);
    await fireEvent.press(screen.getByTestId('audit-template-more-2'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Unpublish' }));
    await waitFor(() => expect(server.applied('POST /audit/write/publish_template')).toHaveLength(1));
    expect(server.requests('POST /audit/write/publish_template')[0]?.body).toEqual({ id: 2, publish: 0 });
    await waitFor(() => expect(publishedOf(2)).toBe('Draft'));
    await waitFor(() => expect(toastStore.get().current?.message).toBe(UNPUBLISHED_MESSAGE));
  });

  it('puts the pill back and says so when the server refuses', async () => {
    await open({}, {
      customize: (_server, portal) => {
        installTemplates(portal, rows());
        portal.overrides['write:publish_template'] = apiError('conflict', 'Busy.', 409, { reason: 'x' });
      },
    });
    await listIs(7, 4, 2);
    await fireEvent.press(screen.getByTestId('audit-template-more-4'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe(PUBLISH_FAILED_MESSAGE));
    expect(publishedOf(4)).toBe('Draft');
  });
});

describe('delete', () => {
  const askDelete = async () => {
    await fireEvent.press(await screen.findByTestId('audit-template-more-4'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Delete this template?')).toBeTruthy();
  };

  it('asks first, in a destructive sheet, and sends nothing when the person cancels', async () => {
    const { server } = await open();
    await askDelete();
    expect(screen.getByText(/cannot be undone/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(server.requests('POST /audit/write/delete_template')).toHaveLength(0);
    expect(screen.getByTestId('audit-template-4')).toBeTruthy();
  });

  it('deletes the template once it is confirmed, tells the person, and the row leaves the list', async () => {
    const { server, portal } = await open();
    await listIs(7, 4, 2);
    await askDelete();
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(server.applied('POST /audit/write/delete_template')).toHaveLength(1));
    const [sent] = server.requests('POST /audit/write/delete_template');
    expect(sent.body).toEqual({ id: 4 });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(portal.templates.find((row) => row.id === 4)?.is_archived).toBe(1);
    await waitFor(() => expect(toastStore.get().current?.message).toBe(DELETED_MESSAGE));
    await listIs(7, 2);
  });

  it('is online only: offline it says "Needs a connection", shows no question and sends nothing', async () => {
    const { app, server } = await open();
    await listIs(7, 4, 2);
    await app.setOnline(false);
    await fireEvent.press(screen.getByTestId('audit-template-more-4'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Needs a connection'));
    expect(screen.queryByText('Delete this template?')).toBeNull();
    expect(server.requests('POST /audit/write/delete_template')).toHaveLength(0);
    await app.setOnline(true);
    await listIs(7, 4, 2);
  });

  it('keeps the row and says so when the server fails', async () => {
    await open({}, {
      customize: (_server, portal) => {
        installTemplates(portal, rows());
        portal.overrides['write:delete_template'] = apiError('conflict', 'Busy.', 409, { reason: 'x' });
      },
    });
    await askDelete();
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe(DELETE_FAILED_MESSAGE));
    expect(screen.getByTestId('audit-template-4')).toBeTruthy();
  });

  it('tells the question which More button asked, so a screen reader returns to it when the sheet closes', async () => {
    await open();
    await fireEvent.press(await screen.findByTestId('audit-template-more-4'));
    expect(await screen.findByText('Draft checklist')).toBeTruthy();
    const opener = actionStore.get().entry?.opener as { current?: { props?: { testID?: string } } | null } | undefined;
    expect(opener?.current?.props?.testID).toBe('audit-template-more-4');
  });
});

describe('the states', () => {
  it('shows skeleton rows, and no template, while the list is on its way', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await open({}, {
      customize: (_server, portal) => {
        installTemplates(portal, rows());
        portal.overrides['read:get_templates'] = async () => {
          await gate;
          return ok({ templates: portal.templates }, TEST_META);
        };
      },
    });
    await waitFor(() => expect(screen.getAllByTestId('skeleton', { includeHiddenElements: true }).length).toBeGreaterThan(0));
    expect(screen.queryByTestId('audit-template-7')).toBeNull();
    expect(screen.queryByTestId('audit-templates-search')).toBeNull();
    release();
    await listIs(7, 4, 2);
  });

  it("shows \"Couldn't load the templates\" with Try again, and the list after a retry that works", async () => {
    let fail = true;
    const { server } = await open({}, {
      customize: (_server, portal) => {
        installTemplates(portal, rows());
        portal.overrides['read:get_templates'] = () => (fail ? apiError('server_error', 'Something went wrong on the server.', 500) : ok({ templates: portal.templates }, TEST_META));
      },
    });
    expect(await screen.findByText("Couldn't load the templates")).toBeTruthy();
    fail = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await listIs(7, 4, 2);
    expect(server.requests('GET /audit/read/get_templates')).toHaveLength(2);
  });

  it('says there are no templates yet, with the way to create the first one for a person who may', async () => {
    await open({}, { customize: (_server, portal) => installTemplates(portal, []) });
    expect(await screen.findByText('No templates yet')).toBeTruthy();
    expect(screen.getByTestId('audit-templates-new')).toBeTruthy();
  });

  it('keeps the rows and shows the offline banner when the phone goes offline', async () => {
    const { app } = await open();
    await listIs(7, 4, 2);
    await app.setOnline(false);
    expect(await screen.findByTestId('audit-offline')).toBeTruthy();
    expect(screen.getByTestId('audit-template-7')).toBeTruthy();
  });
});
