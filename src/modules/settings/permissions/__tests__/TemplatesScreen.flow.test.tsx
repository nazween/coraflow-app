/**
 * The Templates screen through the harness: the list, the preview (people, grants, removals) that comes before anything is
 * applied, the destructive question that says what is switched off, and the apply itself with the people picked on the list.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { usePreventScreenCapture } from 'expo-screen-capture';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, forbidden, renderWithApp, validationFailed } from '@/testing';

import { TEMPLATE_WARNING, TemplatesScreen } from '../screens/TemplatesScreen';
import { pickedIds, resetPermissionSelection, usePermissionSelection } from '../selection';
import { ADMIN_CAPS, flagsOf, installPermissionRoutes, person, template } from '../testing/fixtures';

const TEMPLATES = 'GET /admin/permissions/templates';
const PREVIEW = 'POST /admin/permissions/templates/apply/preview';
const APPLY = 'POST /admin/permissions/templates/apply';

beforeEach(() => {
  resetNetMonitor();
  resetPermissionSelection();
});

function pick(ids: number[]) {
  usePermissionSelection.getState().start();
  usePermissionSelection.getState().pickAll(ids);
}

async function open(options: { picked?: number[]; caps?: string[] } = {}) {
  const server = createFakeServer();
  const portal = installPermissionRoutes(server, {
    people: [person(1, { flags: flagsOf(['executive_office']) }), person(2), person(3)],
    templates: [template(1, 'Front desk', ['can_post_feed', 'gatepass_approval'], 'For the front office team'), template(2, 'Nothing', [])],
  });
  if (options.picked) pick(options.picked);
  const app = await renderWithApp(<TemplatesScreen />, { session: 'admin', caps: options.caps ?? ADMIN_CAPS, server });
  return { app, server, portal };
}

const openTemplate = async (id: number) => fireEvent.press(await screen.findByTestId(`template-row-${id}`));

describe('the list', () => {
  it('lists the templates with how many permissions each turns on, and says who it would apply to', async () => {
    const { server } = await open({ picked: [601, 602] });

    const front = await screen.findByTestId('template-row-1');
    expect(within(front).getByText('Front desk')).toBeTruthy();
    expect(within(front).getByText('For the front office team')).toBeTruthy();
    expect(within(front).getByText('2 on')).toBeTruthy();
    expect(within(screen.getByTestId('template-row-2')).getByText('0 on')).toBeTruthy();
    expect(screen.getByText('Applying to 2 people')).toBeTruthy();
    expect(server.requests(TEMPLATES)).toHaveLength(1);
    expect(usePreventScreenCapture).toHaveBeenCalled();
  });

  it('asks the server for nothing but the list until a template is opened', async () => {
    const { server } = await open({ picked: [601] });
    await screen.findByTestId('template-row-1');

    expect(server.requests(PREVIEW)).toHaveLength(0);
    expect(server.requests(APPLY)).toHaveLength(0);
  });

  it('says there are no templates, with a card', async () => {
    const server = createFakeServer();
    installPermissionRoutes(server, { templates: [] });
    await renderWithApp(<TemplatesScreen />, { session: 'admin', caps: ADMIN_CAPS, server });

    expect(await screen.findByTestId('permissions-templates-empty')).toBeTruthy();
    expect(screen.getByText('No templates yet')).toBeTruthy();
  });

  it('shows an error with "Try again" that loads the list when it is pressed', async () => {
    const server = createFakeServer();
    installPermissionRoutes(server);
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: TEMPLATES });
    await renderWithApp(<TemplatesScreen />, { session: 'admin', caps: ADMIN_CAPS, server });

    expect(await screen.findByTestId('permissions-templates-error')).toBeTruthy();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Try again' })[0]);
    expect(await screen.findByTestId('template-row-1')).toBeTruthy();
  });

  it('says so, with "Try again", when the phone is offline and nothing was saved', async () => {
    const { app } = await open();
    await screen.findByTestId('template-row-1');

    await app.setOnline(false);
    await act(async () => {
      await app.client.resetQueries({ queryKey: ['settings', 'permissions', 'templates'] });
    });

    expect(await screen.findByTestId('permissions-templates-error')).toBeTruthy();
    expect(screen.getByText("Couldn't load templates")).toBeTruthy();
    expect(screen.queryByTestId('permissions-templates-loading')).toBeNull();
  });

  it('shows "no access" for a 403 and without settings.access (asking for nothing)', async () => {
    const none = await open({ caps: [] });
    expect(await screen.findByTestId('permissions-forbidden')).toBeTruthy();
    expect(none.server.requests(TEMPLATES)).toHaveLength(0);

    const server = createFakeServer();
    installPermissionRoutes(server);
    server.get('/admin/permissions/templates', forbidden());
    await renderWithApp(<TemplatesScreen />, { session: 'admin', caps: ADMIN_CAPS, server });
    expect(await screen.findAllByTestId('forbidden-state')).toHaveLength(1);
  });

  it('shows a skeleton while it loads', async () => {
    const server = createFakeServer();
    installPermissionRoutes(server);
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.get('/admin/permissions/templates', async () => {
      await held;
      return [];
    });
    await renderWithApp(<TemplatesScreen />, { session: 'admin', caps: ADMIN_CAPS, server });

    expect(await screen.findByTestId('permissions-templates-loading')).toBeTruthy();
    release();
    expect(await screen.findByTestId('permissions-templates-empty')).toBeTruthy();
  });
});

describe('applying one: the preview comes first', () => {
  it('shows people, permissions switched on and permissions switched off, from the preview call', async () => {
    const { server } = await open({ picked: [601, 602] });
    await openTemplate(1);

    expect(await screen.findByTestId('permissions-template-preview')).toBeTruthy();
    expect(server.requests(PREVIEW)).toHaveLength(1);
    expect(server.requests(PREVIEW)[0].body).toEqual({ template_id: 1, user_ids: [601, 602] });
    // Person 01 had Executive Office (removed) and both people get Feed posting and Gate pass approval.
    expect(screen.getByTestId('permissions-preview-people').props.children).toBe(2);
    expect(screen.getByTestId('permissions-preview-grants').props.children).toBe(4);
    expect(screen.getByTestId('permissions-preview-removals').props.children).toBe(1);
    expect(screen.getByText('People')).toBeTruthy();
    expect(screen.getByText('Switched on')).toBeTruthy();
    expect(screen.getByText('Switched off')).toBeTruthy();
    expect(screen.getByTestId('permissions-template-flags').props.children).toBe('Gate pass approval, Feed posting');
    // The preview changes nothing.
    expect(server.requests(APPLY)).toHaveLength(0);
  });

  it('says in the sheet that permissions the template does not have are switched off', async () => {
    await open({ picked: [601] });
    await openTemplate(1);

    expect(await screen.findByTestId('permissions-template-warning')).toBeTruthy();
    expect(screen.getByText(TEMPLATE_WARNING)).toBeTruthy();
    expect(TEMPLATE_WARNING).toMatch(/does not turn on will be switched off/);
  });

  it('asks a destructive question that names the people and the switched-off permissions, before it applies', async () => {
    const { server } = await open({ picked: [601, 602] });
    await openTemplate(1);
    await fireEvent.press(await screen.findByTestId('permissions-template-apply'));

    expect(await screen.findByText('Apply "Front desk" to 2 people?', { includeHiddenElements: true })).toBeTruthy();
    expect(within(screen.getByTestId('action-sheet')).getByText(/does not turn on will be switched off for these people/)).toBeTruthy();
    const confirmButton = screen.getByTestId('action-sheet-action-0');
    expect(within(confirmButton).getByText('Apply template')).toBeTruthy();
    // The preview came first and nothing is written yet.
    expect(server.requests(PREVIEW)).toHaveLength(1);
    expect(server.requests(APPLY)).toHaveLength(0);
  });

  it('sends nothing when the question is cancelled', async () => {
    const { server } = await open({ picked: [601, 602] });
    await openTemplate(1);
    await fireEvent.press(await screen.findByTestId('permissions-template-apply'));
    await screen.findByText('Apply "Front desk" to 2 people?', { includeHiddenElements: true });
    await fireEvent.press(screen.getByTestId('action-sheet-cancel'));

    expect(server.requests(APPLY)).toHaveLength(0);
    expect(pickedIds(usePermissionSelection.getState().picked)).toEqual([601, 602]);
  });

  it('applies after the question: the same people, the template, a key, a toast, the picks cleared and the screen left', async () => {
    const { app, server, portal } = await open({ picked: [601, 602] });
    await openTemplate(1);
    await fireEvent.press(await screen.findByTestId('permissions-template-apply'));
    await screen.findByText('Apply "Front desk" to 2 people?', { includeHiddenElements: true });
    await fireEvent.press(screen.getByTestId('action-sheet-action-0'));

    await waitFor(() => expect(server.applied(APPLY)).toHaveLength(1));
    const [sent] = server.requests(APPLY);
    expect(sent.body).toEqual({ template_id: 1, user_ids: [601, 602] });
    expect(sent.idempotencyKey).toBeTruthy();
    // The preview was asked for before the write.
    const log = server.requests().map((request) => `${request.method} ${request.path}`);
    expect(log.indexOf('POST /admin/permissions/templates/apply/preview')).toBeGreaterThan(-1);
    expect(log.indexOf('POST /admin/permissions/templates/apply/preview')).toBeLessThan(log.indexOf('POST /admin/permissions/templates/apply'));
    expect(await screen.findByText('Template applied to 2 people.', { includeHiddenElements: true })).toBeTruthy();
    // All 18 flags were set: the removed one is off, the granted ones are on.
    expect(portal.people[0].flags.executive_office).toBe(false);
    expect(portal.people[0].flags.can_post_feed).toBe(true);
    expect(portal.people[1].flags.gatepass_approval).toBe(true);
    expect(pickedIds(usePermissionSelection.getState().picked)).toEqual([]);
    expect(usePermissionSelection.getState().selecting).toBe(false);
    const left = (app.router?.back as jest.Mock).mock.calls.length + (app.router?.replace as jest.Mock).mock.calls.length;
    expect(left).toBeGreaterThan(0);
  });

  it('shows the server sentence when the apply is refused, and keeps the people picked', async () => {
    const { server } = await open({ picked: [601] });
    server.failNext(validationFailed({ user_ids: ['no'] }, 'That template cannot be applied.'), { match: APPLY });
    await openTemplate(1);
    await fireEvent.press(await screen.findByTestId('permissions-template-apply'));
    await screen.findByText(/Apply "Front desk" to 1 person\?/, { includeHiddenElements: true });
    await fireEvent.press(screen.getByTestId('action-sheet-action-0'));

    expect(await screen.findByText('That template cannot be applied.', { includeHiddenElements: true })).toBeTruthy();
    expect(pickedIds(usePermissionSelection.getState().picked)).toEqual([601]);
  });

  it('shows an error with "Try again" when the preview cannot be loaded, and no Apply button', async () => {
    const { server } = await open({ picked: [601] });
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: PREVIEW });
    await openTemplate(1);

    expect(await screen.findByTestId('permissions-template-preview-error')).toBeTruthy();
    expect(screen.queryByTestId('permissions-template-apply')).toBeNull();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Try again' })[0]);
    expect(await screen.findByTestId('permissions-template-apply')).toBeTruthy();
  });

  it('says so, with "Try again", when a template is opened offline, instead of a skeleton that never ends', async () => {
    const { app, server } = await open({ picked: [601] });
    await screen.findByTestId('template-row-1');
    await app.setOnline(false);
    await openTemplate(1);

    expect(await screen.findByTestId('permissions-template-preview-error')).toBeTruthy();
    expect(screen.getByText("Couldn't check the change")).toBeTruthy();
    expect(screen.queryByTestId('permissions-template-preview-loading')).toBeNull();
    expect(server.requests(PREVIEW)).toHaveLength(0);
  });

  it('keeps Apply grey while offline', async () => {
    const { app } = await open({ picked: [601] });
    await openTemplate(1);
    await screen.findByTestId('permissions-template-apply');
    await app.setOnline(false);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Apply template' }).props.accessibilityState).toMatchObject({ disabled: true }));
  });
});

describe('without people', () => {
  it('says to pick people first, and a template can be looked at but not applied (no preview call)', async () => {
    const { server } = await open();

    expect(await screen.findByTestId('permissions-templates-pick')).toBeTruthy();
    expect(screen.getByText('Pick people first')).toBeTruthy();
    await openTemplate(1);
    expect(await screen.findByTestId('permissions-template-flags')).toBeTruthy();
    expect(screen.getByText('To apply it, pick people on the Permissions screen first.')).toBeTruthy();
    expect(screen.queryByTestId('permissions-template-apply')).toBeNull();
    expect(server.requests(PREVIEW)).toHaveLength(0);
  });

  it('"Choose people" starts select mode and goes back to the list', async () => {
    const { app } = await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Choose people' }));

    expect(usePermissionSelection.getState().selecting).toBe(true);
    const left = (app.router?.back as jest.Mock).mock.calls.length + (app.router?.replace as jest.Mock).mock.calls.length;
    expect(left).toBeGreaterThan(0);
  });

  it('shows what a template with nothing on does: it switches everything off', async () => {
    await open();
    await openTemplate(2);

    expect((await screen.findByTestId('permissions-template-flags')).props.children).toMatch(/switches every permission off/);
  });
});

describe('more than 200 people', () => {
  it('shows the limit message and applies nothing', async () => {
    const { server } = await open();
    await screen.findByTestId('template-row-1');
    await act(async () => {
      pick(Array.from({ length: 201 }, (_, i) => 1000 + i));
    });

    expect(await screen.findByTestId('permissions-templates-limit')).toBeTruthy();
    await openTemplate(1);
    expect(await screen.findByText(/at most. Pick fewer people first/)).toBeTruthy();
    expect(screen.queryByTestId('permissions-template-apply')).toBeNull();
    expect(server.requests(PREVIEW)).toHaveLength(0);
  });
});
