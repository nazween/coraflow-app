import { HOME_ROUTE, INBOX_ROUTE, RETIRED_MODULES, isRetiredRoute, isRetiredWebPath, resolveLink } from '@/lib/links';
import type { LinkDeps } from '@/lib/links';

/**
 * A link to a module the app no longer has (the Noticeboard, removed on 2026-11-28, X-APP-09) opens Home quietly. The portal is not
 * changed: it still holds the website pages, may still send `notice.access`, and an old notification row or link may still name the
 * module, so none of this may end on a "not found" screen or in the Inbox.
 */

const HOST = 'https://portal.coracoraresorts.com';
const HOME = { route: HOME_ROUTE };

/** A registry that knows nothing of the retired module (its manifest is gone), and a person who holds every capability. */
const deps = (can: (capability: string) => boolean = () => true): LinkDeps => ({ resolveWebUrl: () => null, can });

describe('the retired modules of the link router', () => {
  it('lists the Noticeboard, and only a whole module id counts', () => {
    expect(RETIRED_MODULES).toEqual(['notice']);
    expect(isRetiredRoute('/m/notice')).toBe(true);
    expect(isRetiredRoute('/m/notice/manage')).toBe(true);
    expect(isRetiredRoute('/m/notice/7/edit?x=1')).toBe(true);
    expect(isRetiredRoute('/m/notices')).toBe(false);
    expect(isRetiredRoute('/m/noticeboard')).toBe(false);
    expect(isRetiredRoute('/m/exit_pass')).toBe(false);
    expect(isRetiredRoute('/(tabs)/home')).toBe(false);
  });

  it('knows the website pages of the Noticeboard, with their query and everything below them', () => {
    expect(isRetiredWebPath('/portal/noticeboard')).toBe(true);
    expect(isRetiredWebPath('/portal/noticeboard/')).toBe(true);
    expect(isRetiredWebPath('/portal/noticeboard/manage')).toBe(true);
    expect(isRetiredWebPath('/portal/noticeboard/manage?page=2')).toBe(true);
    expect(isRetiredWebPath('/portal/noticeboards')).toBe(false);
    expect(isRetiredWebPath('/portal/notifications')).toBe(false);
    expect(isRetiredWebPath('/portal')).toBe(false);
  });
});

describe('a link to the removed Noticeboard', () => {
  it.each([
    '/m/notice',
    '/m/notice/manage',
    '/m/notice/new',
    '/m/notice/7/edit',
    '/m/notice?from=push',
    `${HOST}/a/m/notice`,
    `${HOST}/a/m/notice/manage`,
    'coraflow://m/notice',
    'coraflow:///m/notice/new',
  ])('%s opens Home', (link) => {
    expect(resolveLink(link, deps())).toEqual(HOME);
  });

  it.each(['/portal/noticeboard', '/portal/noticeboard/manage', `${HOST}/portal/noticeboard`, `${HOST}/portal/noticeboard/manage?page=2`])(
    'the website page %s opens Home',
    (link) => {
      expect(resolveLink(link, deps())).toEqual(HOME);
    },
  );

  it('opens Home for a person who holds no capability for it too, not the Inbox and not an error', () => {
    expect(resolveLink('/m/notice', deps(() => false))).toEqual(HOME);
    expect(resolveLink('/portal/noticeboard', deps(() => false))).toEqual(HOME);
    expect(resolveLink('/m/notice', { resolveWebUrl: () => null })).toEqual(HOME);
  });

  it('opens Home from an old notification: its route, or its url, or both', () => {
    expect(resolveLink({ route: '/m/notice', notification_id: '12' }, deps())).toEqual(HOME);
    expect(resolveLink({ url: '/portal/noticeboard', notification_id: '12' }, deps())).toEqual(HOME);
    expect(resolveLink({ type: 'notice_posted', route: '/m/notice', url: '/portal/noticeboard', notification_id: '12' }, deps())).toEqual(HOME);
  });

  it('opens Home even when a push names another route first that the person may not open', () => {
    // The route is refused (no capability), then the url is tried and is a retired page.
    const can = (capability: string) => capability !== 'task.access';
    expect(resolveLink({ route: '/m/task/5', url: '/portal/noticeboard' }, deps(can))).toEqual(HOME);
  });

  it('leaves every other link alone', () => {
    expect(resolveLink('/m/exit_pass/5', deps())).toEqual({ route: '/m/exit_pass/5' });
    expect(resolveLink('/m/notices', deps(() => false))).toEqual({ fallback: 'inbox' });
    expect(resolveLink('/portal/noticeboards', deps())).toEqual({ fallback: 'inbox' });
    expect(resolveLink('/nothing-here', deps())).toEqual({ fallback: 'inbox' });
    expect(resolveLink('/(tabs)/inbox', deps())).toEqual({ route: INBOX_ROUTE });
  });

  it('is a tab route, so the shell switches to Home instead of pushing a screen on top', () => {
    expect(HOME_ROUTE).toBe('/(tabs)/home');
  });
});
