/**
 * Review finding: a push tap or an incoming link must not open a native screen while the app belongs on the website
 * (web mode) or on the update screen. The gate would bounce it back, and in web mode the bounce makes a new web view,
 * which signs the person out of the website on every notification tap.
 */
import { env } from '@/env';
import { parseAppSettings, type AppSettings } from '@/lib/auth';
import { clearPendingLink, hasPendingLink } from '@/lib/links';

import { canOpenAppScreens } from '../linkGate';
import { redirectIncomingLink } from '../nativeIntent';
import { flagUpgradeRequired, resetUpgradeForTests } from '../upgrade';
import { refreshSettings, resetSettingsForTests } from '../useSettings';
import { openLinkInput } from '../wiring';

jest.mock('@/lib/modules/installed', () => ({
  getRegistry: () => jest.requireActual('@/lib/modules').createRegistry([]),
  getInstalledManifests: () => [],
  resetRegistryForTests: () => undefined,
}));

const settings = (over: Record<string, unknown> = {}): AppSettings =>
  parseAppSettings({ min_supported: { ios: env.appVersion, android: env.appVersion }, mode: 'native', ...over }) as AppSettings;

const applySettings = (over: Record<string, unknown> = {}) => refreshSettings({ force: true, fetcher: async () => settings(over) });

const signedIn = () => ({ status: 'signedIn', me: { capabilities: ['exit_pass.access'] } });
const router = () => ({ push: jest.fn(), navigate: jest.fn() });

beforeEach(() => {
  resetSettingsForTests();
  resetUpgradeForTests();
  clearPendingLink();
});

describe('canOpenAppScreens', () => {
  it('is true while the settings are not known yet, and in native mode', async () => {
    expect(canOpenAppScreens()).toBe(true);
    await applySettings();
    expect(canOpenAppScreens()).toBe(true);
  });

  it('is false in web mode', async () => {
    await applySettings({ mode: 'web' });
    expect(canOpenAppScreens()).toBe(false);
  });

  it('is false when the installed version is below the minimum, and after a 426', async () => {
    await applySettings({ min_supported: { ios: '99.0.0', android: '99.0.0' } });
    expect(canOpenAppScreens()).toBe(false);

    await applySettings();
    expect(canOpenAppScreens()).toBe(true);
    flagUpgradeRequired();
    expect(canOpenAppScreens()).toBe(false);
  });
});

describe('a push tap (openLinkInput)', () => {
  it('in web mode: opens nothing and keeps nothing, so the web view and its session stay', async () => {
    await applySettings({ mode: 'web' });
    const r = router();
    expect(openLinkInput({ route: '/m/exit_pass/12' }, { router: r, getState: signedIn })).toBe('ignored');
    expect(openLinkInput({ route: '/m/exit_pass/12' }, { router: r, getState: () => ({ status: 'signedOut', me: null }) })).toBe('ignored');
    expect(r.push).not.toHaveBeenCalled();
    expect(r.navigate).not.toHaveBeenCalled();
    expect(hasPendingLink()).toBe(false);
  });

  it('on the update screen: opens nothing and keeps nothing', async () => {
    await applySettings();
    flagUpgradeRequired();
    const r = router();
    expect(openLinkInput({ route: '/m/exit_pass/12' }, { router: r, getState: signedIn })).toBe('ignored');
    expect(openLinkInput({ route: '/(tabs)/inbox' }, { router: r, getState: signedIn })).toBe('ignored');
    expect(r.push).not.toHaveBeenCalled();
    expect(r.navigate).not.toHaveBeenCalled();
    expect(hasPendingLink()).toBe(false);
  });

  it('in native mode it still opens the screen', async () => {
    await applySettings();
    const r = router();
    expect(openLinkInput({ route: '/m/exit_pass/12' }, { router: r, getState: signedIn })).toBe('opened');
    expect(r.push).toHaveBeenCalledWith('/m/exit_pass/12');
  });
});

describe('a link from the operating system (redirectIncomingLink)', () => {
  it('in web mode: expo-router stays on the web screen and nothing is kept', async () => {
    await applySettings({ mode: 'web' });
    expect(redirectIncomingLink({ path: 'coraflow://m/exit_pass/5' }, { getState: signedIn })).toBeNull();
    expect(redirectIncomingLink({ path: 'coraflow://m/exit_pass/5' }, { getState: () => ({ status: 'signedOut', me: null }) })).toBeNull();
    expect(hasPendingLink()).toBe(false);
  });

  it('below the minimum version: expo-router stays on the update screen and nothing is kept', async () => {
    await applySettings({ min_supported: { ios: '99.0.0', android: '99.0.0' } });
    expect(redirectIncomingLink({ path: 'https://portal.coracoraresorts.com/a/m/exit_pass/5' }, { getState: signedIn })).toBeNull();
    expect(hasPendingLink()).toBe(false);
  });

  it('in native mode it still opens the screen', async () => {
    await applySettings();
    expect(redirectIncomingLink({ path: 'coraflow://m/exit_pass/5' }, { getState: signedIn })).toBe('/m/exit_pass/5');
  });
});
