import { clearPendingLink, hasPendingLink, takePendingLink } from '@/lib/links';

import { redirectSystemPath } from '../../../app/+native-intent';
import { devGalleryPath, redirectIncomingLink, toUrlPath } from '../nativeIntent';

jest.mock('@/lib/modules/installed', () => ({
  getRegistry: () => jest.requireActual('@/lib/modules').createRegistry([]),
  getInstalledManifests: () => [],
  resetRegistryForTests: () => undefined,
}));

const signedIn = (capabilities: string[] = []) => ({ getState: () => ({ status: 'signedIn', me: { capabilities } }) });
const go = (path: string, deps = signedIn()) => redirectIncomingLink({ path, initial: false }, deps);

beforeEach(() => clearPendingLink());

describe('links handed over by the operating system', () => {
  it('a universal link to a module screen opens that screen for a person who may', () => {
    expect(go('https://portal.coracoraresorts.com/a/m/exit_pass/123', signedIn(['exit_pass.access']))).toBe('/m/exit_pass/123');
  });

  it('a coraflow:// link opens the same way', () => {
    expect(go('coraflow://m/exit_pass/5', signedIn(['exit_pass.access']))).toBe('/m/exit_pass/5');
  });

  it('a link to a tab becomes the tab URL (route groups are not part of a URL)', () => {
    expect(go('https://portal.coracoraresorts.com/a/(tabs)/apps', signedIn())).toBe('/apps');
    expect(toUrlPath('/(tabs)/inbox')).toBe('/inbox');
    expect(toUrlPath('/(tabs)/inbox?x=1')).toBe('/inbox?x=1');
    expect(toUrlPath('/m/exit_pass/1')).toBe('/m/exit_pass/1');
  });

  it('a link the person may not open, and one nobody knows, show the Inbox', () => {
    expect(go('coraflow://m/exit_pass/5', signedIn([]))).toBe('/inbox');
    expect(go('https://portal.coracoraresorts.com/nothing-here', signedIn())).toBe('/inbox');
  });

  it('turns a web path into an app route through the registry', () => {
    expect(go('/exitpass/42', signedIn(['exit_pass.access']))).toBe('/inbox');
    const route = redirectIncomingLink(
      { path: '/exitpass/42', initial: false },
      { ...signedIn(['exit_pass.access']), resolveWebUrl: (url) => (url === '/exitpass/42' ? '/m/exit_pass/42' : null) },
    );
    expect(route).toBe('/m/exit_pass/42');
  });

  it('the Google sign-in callback is not a screen: expo-router stays where it is, and its code is never kept', () => {
    expect(go('coraflow://signin?code=abc123')).toBeNull();
    expect(redirectIncomingLink({ path: 'coraflow://signin?code=abc123', initial: true }, { getState: () => ({ status: 'signedOut', me: null }) })).toBeNull();
    expect(hasPendingLink()).toBe(false);
  });

  it.each([
    ['signedOut', null],
    ['booting', null],
    ['locked', { capabilities: ['exit_pass.access'] }],
    ['forced:new_pin', { capabilities: ['exit_pass.access'] }],
    ['signedIn', null],
  ])('while the session is %s the link waits for sign-in and unlock, and nothing is opened now', (status, me) => {
    expect(redirectIncomingLink({ path: 'coraflow://m/exit_pass/5', initial: true }, { getState: () => ({ status, me }) })).toBeNull();
    expect(hasPendingLink()).toBe(true);
    expect(takePendingLink()).toBe('coraflow://m/exit_pass/5');
  });

  it('never throws: a failure inside means "stay where you are"', () => {
    expect(
      redirectIncomingLink(
        { path: 'coraflow://m/exit_pass/5', initial: false },
        {
          getState: () => {
            throw new Error('boom');
          },
        },
      ),
    ).toBeNull();
  });
});

describe('the developer gallery', () => {
  it('a development build opens a /dev/... link as it is, whatever the session', () => {
    const signedOut = { getState: () => ({ status: 'signedOut', me: null }), isDev: true };
    expect(redirectIncomingLink({ path: 'coraflow://dev/gallery', initial: true }, signedOut)).toBe('/dev/gallery');
    expect(redirectIncomingLink({ path: '/dev/gallery' }, signedOut)).toBe('/dev/gallery');
    expect(redirectIncomingLink({ path: 'exp+coraflow://expo-development-client/--/dev/gallery' }, signedOut)).toBe('/dev/gallery');
    expect(redirectIncomingLink({ path: 'coraflow://dev/gallery', initial: false }, { ...signedIn(), isDev: true })).toBe('/dev/gallery');
    expect(hasPendingLink()).toBe(false);
  });

  it('only /dev itself and paths under it count, and never a web link', () => {
    expect(devGalleryPath('coraflow://dev')).toBe('/dev');
    expect(devGalleryPath('coraflow://devices/1')).toBeNull();
    expect(devGalleryPath('coraflow://m/exit_pass/5')).toBeNull();
    expect(devGalleryPath('https://portal.coracoraresorts.com/dev/gallery')).toBeNull();
  });

  it('a release build treats it like any other link: kept while signed out, the Inbox when signed in', () => {
    expect(redirectIncomingLink({ path: 'coraflow://dev/gallery', initial: true }, { getState: () => ({ status: 'signedOut', me: null }), isDev: false })).toBeNull();
    expect(takePendingLink()).toBe('coraflow://dev/gallery');
    expect(redirectIncomingLink({ path: 'coraflow://dev/gallery' }, { ...signedIn(), isDev: false })).toBe('/inbox');
  });
});

describe('src/app/+native-intent.tsx', () => {
  it('hands every link to the shell', () => {
    // Nobody is signed in in this test: the link waits, and expo-router is told to stay.
    expect(redirectSystemPath({ path: 'coraflow://m/exit_pass/9', initial: true })).toBeNull();
    expect(takePendingLink()).toBe('coraflow://m/exit_pass/9');
  });
});
