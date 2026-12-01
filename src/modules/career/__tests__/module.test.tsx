import fs from 'node:fs';
import path from 'node:path';

import { dehydrate } from '@tanstack/react-query';
import { getRoutes } from 'expo-router/build/getRoutes';
import { getMockContext } from 'expo-router/build/testing-library/mock-config';
import { act, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import { createRegistry } from '@/lib/modules';
import { resetNetMonitor } from '@/lib/net';
import { createPersister } from '@/lib/query';
import { createFakeServer, renderApp, renderWithApp } from '@/testing';

import manifest from '../module';
import { ApplicantsScreen } from '../screens/ApplicantsScreen';
import { JobsScreen } from '../screens/JobsScreen';
import { MANAGE_CAPS, applicant, installCareerRoutes, job } from '../testing/fixtures';

beforeEach(() => {
  resetNetMonitor();
});

describe('the manifest', () => {
  const registry = createRegistry([manifest]);

  it('is valid and says what the plan says', () => {
    expect(registry.issues).toEqual([]);
    expect(manifest).toMatchObject({
      id: 'career',
      title: 'Careers',
      group: 'people',
      entry: '/m/career',
      menuCap: 'career.menu',
    });
    expect(registry.get('career')).toBeDefined();
  });

  it('shows in the launcher only to a person who holds career.menu', () => {
    expect(registry.visibleModules(['career.menu']).map((m) => m.id)).toEqual(['career']);
    expect(registry.visibleModules(['career.access', 'career.manage'])).toEqual([]);
  });

  it("opens the module from the website's careers pages", () => {
    expect(registry.resolveWebUrl('/hr/careers')).toBe('/m/career');
    expect(registry.resolveWebUrl('/hr/careers/12/applicants')).toBe('/m/career/12/applicants');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/hr/careers/12/applicants')).toBe('/m/career/12/applicants');
  });

  it('turns a job id that is not digits into the list, never into a route', () => {
    expect(registry.resolveWebUrl('/hr/careers/abc/applicants')).toBe('/m/career');
    expect(registry.resolveWebUrl('/hr/careers/1%2F..%2Fx/applicants')).toBeNull();
  });

  it('registers the applicant status in the outbox', () => {
    const handler = registry.outboxHandler('career', 'career.applicant_status');
    expect(handler?.onDone).toBeInstanceOf(Function);
    expect(handler?.onRejected).toBeInstanceOf(Function);
    expect(registry.outboxHandler('career', 'other')).toBeUndefined();
  });

  it('makes the list, the job and its applicants stale on a job notice', () => {
    expect(registry.noticeKeys({ module: 'career', entity: 'job', id: 12, action: 'published', version: 7 })).toEqual([
      ['career', 'list'],
      ['career', 'detail', 12],
      ['career', 'applicants', 12],
    ]);
  });

  it("reads an application notice's id as the job's id", () => {
    expect(registry.noticeKeys({ module: 'career', entity: 'application', id: 12, action: 'status_changed', version: 8 })).toEqual([
      ['career', 'list'],
      ['career', 'detail', 12],
      ['career', 'applicants', 12],
    ]);
  });

  it('makes every job stale for a list-wide notice', () => {
    expect(registry.noticeKeys({ module: 'career', entity: 'job', id: null, action: 'deleted', version: 9 })).toEqual([
      ['career', 'list'],
      ['career', 'detail'],
    ]);
    expect(registry.noticeKeys({ module: 'career', entity: 'application', id: null, action: 'created', version: 10 })).toEqual([
      ['career', 'list'],
      ['career', 'detail'],
      ['career', 'applicants'],
    ]);
  });
});

describe('privacy: applicants never reach the disk', () => {
  /** What the app would write to disk for this cache. */
  function persisted(client: Parameters<typeof dehydrate>[0]) {
    const persistence = createPersister({ getUserId: () => 9001, isSharedDevice: () => false, noPersistModules: [], storage: null });
    return dehydrate(client, persistence.dehydrateOptions).queries.map((query) => query.queryKey);
  }

  it('keeps the applicants out of the saved cache while the job list and the job are saved', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101)]);

    const list = await renderWithApp(<JobsScreen />, { session: 'hrHod', caps: MANAGE_CAPS, server, manifests: [manifest] });
    await screen.findByText('Test Job 01');
    await list.unmount();

    const app = await renderWithApp(<ApplicantsScreen jobId="101" />, { session: 'hrHod', caps: MANAGE_CAPS, server, manifests: [manifest] });
    await screen.findByText('Test Applicant 01');
    await waitFor(() => expect(app.client.getQueryCache().find({ queryKey: ['career', 'detail', 101] })?.state.status).toBe('success'));

    const held = app.client.getQueryCache().findAll({ queryKey: ['career'] });
    expect(held.map((query) => query.queryKey[1])).toEqual(expect.arrayContaining(['applicants', 'detail']));

    const saved = persisted(app.client).filter((key) => key[0] === 'career');
    expect(saved.map((key) => key[1])).toContain('detail');
    expect(saved.map((key) => key[1])).not.toContain('applicants');
    expect(JSON.stringify(dehydrate(app.client))).toContain('Test Applicant 01');
  });
});

describe('the route files', () => {
  const routes = path.join(__dirname, '..', '..', '..', 'app', 'm', 'career');

  it('are thin: they only render a screen of the module', () => {
    for (const file of [
      'index.tsx',
      'new.tsx',
      path.join('[id]', 'index.tsx'),
      path.join('[id]', 'edit.tsx'),
      path.join('[id]', 'applicants', 'index.tsx'),
      path.join('[id]', 'applicants', '[applicationId].tsx'),
    ]) {
      const source = fs.readFileSync(path.join(routes, file), 'utf8');
      expect(source.split('\n').length).toBeLessThan(15);
      expect(source).toContain('@/modules/career/screens/');
    }
  });

  interface RouteNode {
    route: string;
    children: RouteNode[];
    type: string;
  }
  function names(node: RouteNode, prefix = ''): string[] {
    const here = node.route === '' ? prefix : prefix === '' ? node.route : `${prefix}/${node.route}`;
    const own = node.type === 'route' || node.type === 'layout' ? [node.type === 'layout' ? `${here}/_layout` : here] : [];
    return [...own, ...node.children.flatMap((child) => names(child, here))];
  }

  it('make the six routes of the plan and the stack layout', () => {
    const root = getRoutes(getMockContext('./src/app'), { ignoreEntryPoints: true, ignoreRequireErrors: false, platform: 'ios' }) as unknown as RouteNode;
    const all = names(root);
    for (const route of [
      'm/career/_layout',
      'm/career/index',
      'm/career/new',
      'm/career/[id]/index',
      'm/career/[id]/edit',
      'm/career/[id]/applicants/index',
      'm/career/[id]/applicants/[applicationId]',
    ]) {
      expect(all).toContain(route);
    }
  });
});

describe('through the real app', () => {
  async function launch(caps: string[]) {
    const server = createFakeServer();
    installCareerRoutes(
      server,
      [job(1, { is_published: true })],
      [applicant(1, 101, { linkedin_url: null })],
    );
    const app = await renderApp({ session: 'hrHod', caps, server, manifests: [manifest] });
    await screen.findByTestId('tabs-layout');
    return { app, server };
  }

  async function visit(route: string, testID: string) {
    await act(async () => {
      router.push(route as never);
    });
    expect(await screen.findByTestId(testID)).toBeTruthy();
  }

  it('opens every screen of the module from its route file', async () => {
    await launch(MANAGE_CAPS);
    await visit('/m/career', 'career-list-screen');
    expect(await screen.findByText('Test Job 01')).toBeTruthy();
    await visit('/m/career/101', 'career-job-screen');
    expect(await screen.findByTestId('career-job-title')).toBeTruthy();
    await visit('/m/career/101/applicants', 'career-applicants-screen');
    expect(await screen.findByText('Test Applicant 01')).toBeTruthy();
    await visit('/m/career/101/applicants/301', 'career-applicant-screen');
    expect(await screen.findByTestId('career-applicant-name')).toBeTruthy();
    await visit('/m/career/101/edit', 'career-form-screen');
    expect(await screen.findByLabelText('Title')).toBeTruthy();
    await visit('/m/career/new', 'career-form-screen');
    expect(await screen.findByRole('button', { name: 'Create job' })).toBeTruthy();
  });

  it('shows a Careers tile in the Apps tab to a person who holds career.menu, and none to one who does not', async () => {
    await launch(MANAGE_CAPS);
    await act(async () => {
      router.navigate('/apps');
    });
    expect(await screen.findByText('Careers')).toBeTruthy();
  });

  it('shows no Careers tile without career.menu', async () => {
    await launch(['career.access', 'career.manage']);
    await act(async () => {
      router.navigate('/apps');
    });
    await screen.findByTestId('apps-screen');
    expect(screen.queryByText('Careers')).toBeNull();
  });
});
