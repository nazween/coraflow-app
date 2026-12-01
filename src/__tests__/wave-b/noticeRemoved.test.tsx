/**
 * X-APP-09: the Noticeboard was removed from the app (owner decision, 2026-11-28: "not used by anyone, a very old one").
 *
 * The portal is not changed. It still has the website's noticeboard and the v1 notice endpoints, still tells the app
 * `notice.access`, `notice.menu` and `notice.manage`, and may still send a realtime notice for the module. So this file proves, with
 * those capabilities held, that the app has no trace left for the person:
 *
 *  - no module, no route folder, no entry in the generated list;
 *  - no Apps tile, no Recent entry, no search result;
 *  - an old link or notification for /m/notice opens Home, with no "not found" screen.
 *
 * The realtime side (a notice for the module is ignored without error) is in `realtime.test.tsx`; the link rules are in
 * `src/lib/links/__tests__/retired.test.ts`.
 */
import fs from 'node:fs';
import path from 'node:path';

import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import { AppsScreen } from '@/features/shell/AppsScreen';
import { RECENT_APPS_KEY } from '@/features/shell/recentApps';
import { redirectIncomingLink } from '@/features/shell/nativeIntent';
import { openLinkInput } from '@/features/shell/wiring';
import { createRegistry, type ModuleManifest } from '@/lib/modules';
import { kv } from '@/lib/storage';
import activity from '@/modules/activity/module';
import buggy from '@/modules/buggy/module';
import calendar from '@/modules/calendar/module';
import event from '@/modules/event/module';
import exitPass from '@/modules/exit_pass/module';
import gatePass from '@/modules/gate_pass/module';
import { modules as generated } from '@/modules/index.gen';
import task from '@/modules/task/module';
import trip from '@/modules/trip/module';
import { renderApp, renderWithApp } from '@/testing';

import { createWaveBServer, personaMe, waveBCaps } from './fakeWaveB';
import { APP_DIR, ROOT, routeFileExists } from './kit';

configure({ asyncUtilTimeout: 8000 });

const MANIFESTS: ModuleManifest[] = [exitPass, gatePass, trip, event, activity, task, buggy, calendar];
const registry = createRegistry(MANIFESTS, { strict: true });

/** What the portal still sends for the module it still has. */
const NOTICE_CAPS = ['notice.access', 'notice.menu', 'notice.manage'];

/** An Admin who holds every key of the plan and the three of the Noticeboard. */
const adminWithNoticeKeys = () => ({ ...personaMe('admin'), capabilities: [...waveBCaps('admin'), ...NOTICE_CAPS] });

describe('the module is gone', () => {
  it('has no module folder, no route folder and no route file, and no entry in the generated list', () => {
    expect(fs.existsSync(path.join(ROOT, 'src', 'modules', 'notice'))).toBe(false);
    expect(fs.existsSync(path.join(APP_DIR, 'm', 'notice'))).toBe(false);
    for (const route of ['/m/notice', '/m/notice/manage', '/m/notice/new', '/m/notice/7/edit']) expect(routeFileExists(route)).toBe(false);

    expect((generated as readonly ModuleManifest[]).map((manifest) => manifest.id)).not.toContain('notice');
    const index = fs.readFileSync(path.join(ROOT, 'src', 'modules', 'index.gen.ts'), 'utf8');
    expect(index).not.toMatch(/notice/i);
  });

  it('is not in the registry, whoever asks and whatever keys they hold', () => {
    expect(registry.get('notice')).toBeUndefined();
    expect(registry.visibleModules(adminWithNoticeKeys().capabilities).map((manifest) => manifest.id)).not.toContain('notice');
    // No web page of the website maps to an app screen any more.
    expect(registry.resolveWebUrl('/portal/noticeboard')).toBeNull();
    expect(registry.resolveWebUrl('/portal/noticeboard/manage')).toBeNull();
    expect(registry.outboxHandler('notice', 'create')).toBeUndefined();
  });
});

describe('the Apps tab', () => {
  async function openApps() {
    const { server } = createWaveBServer();
    return renderWithApp(<AppsScreen registry={registry} />, { server, session: adminWithNoticeKeys(), manifests: MANIFESTS });
  }

  it('draws no Noticeboard tile for an Admin who holds all three keys, and no Recent entry from an older version of the app', async () => {
    // An older build had recorded the Noticeboard among the last four apps opened.
    await kv.set(RECENT_APPS_KEY, ['notice', 'trip']);
    await openApps();

    expect(await screen.findByTestId('app-trip')).toBeTruthy();
    expect(screen.queryByTestId('app-notice')).toBeNull();
    const recent = within(await screen.findByTestId('apps-recent'));
    expect(recent.getAllByTestId(/^recent-[a-z_]+$/).map((node) => node.props.testID)).toEqual(['recent-trip']);
    expect(screen.queryByTestId('recent-notice')).toBeNull();
  });

  it.each(['notice', 'noticeboard', 'news', 'announcement'])('has no search result for "%s"', async (word) => {
    await openApps();
    await fireEvent.changeText(await screen.findByTestId('apps-search'), word);
    expect(screen.queryByTestId('app-notice')).toBeNull();
    expect(screen.getByTestId('apps-empty')).toBeTruthy();
  });
});

describe('an old link, notification or Recent entry', () => {
  const OLD = ['/m/notice', '/m/notice/manage', '/m/notice/new', '/m/notice/7/edit', 'coraflow://m/notice', 'https://portal.coracoraresorts.com/a/m/notice'];

  it.each(OLD)('%s opens Home, with no "not found" screen, from another tab', async (link) => {
    const { server } = createWaveBServer();
    const app = await renderApp({ server, session: adminWithNoticeKeys(), manifests: MANIFESTS });
    expect(await screen.findByTestId('tabs-layout')).toBeTruthy();
    router.navigate('/(tabs)/apps' as never);
    await waitFor(() => expect(app.pathname()).toBe('/apps'));

    expect(openLinkInput(link, { router })).toBe('opened');

    await waitFor(() => expect(app.pathname()).toBe('/home'));
    expect(screen.queryByTestId('not-found-screen')).toBeNull();
    expect(server.errors).toEqual([]);
  });

  it('opens Home from the tap on an old notification that names the module (route and url)', async () => {
    const { server } = createWaveBServer();
    const app = await renderApp({ server, session: adminWithNoticeKeys(), manifests: MANIFESTS });
    expect(await screen.findByTestId('tabs-layout')).toBeTruthy();
    router.navigate('/(tabs)/me' as never);
    await waitFor(() => expect(app.pathname()).toBe('/me'));

    const outcome = openLinkInput({ type: 'notice_posted', route: '/m/notice', url: '/portal/noticeboard', notification_id: '31' }, { router });
    expect(outcome).toBe('opened');
    await waitFor(() => expect(app.pathname()).toBe('/home'));
    expect(screen.queryByTestId('not-found-screen')).toBeNull();
  });

  it('is handed to the router as the Home URL when the operating system opens it (a cold start from an old link)', () => {
    const state = { getState: () => ({ status: 'signedIn', me: { capabilities: NOTICE_CAPS } }), canOpen: () => true, isDev: false, resolveWebUrl: registry.resolveWebUrl };
    for (const link of OLD) expect(redirectIncomingLink({ path: link, initial: true }, state)).toBe('/home');
  });
});
