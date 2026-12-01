import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import appConfig from '../../../app.config';

type Plugin = string | [string, Record<string, unknown>];

const ENV_KEYS = ['GOOGLE_SERVICES_PLIST', 'GOOGLE_SERVICES_JSON', 'IOS_BUILD_NUMBER', 'ANDROID_VERSION_CODE'] as const;
const WARNING_FLAGS = ['no-firebase', 'ios-firebase', 'android-firebase'].map((key) => `__coraflowWarned_${key}`);

function evaluate() {
  return appConfig({ config: { name: 'placeholder', slug: 'placeholder' }, projectRoot: process.cwd() } as never);
}

function pluginNames(plugins: Plugin[] | undefined): string[] {
  return (plugins ?? []).map((plugin) => (Array.isArray(plugin) ? plugin[0] : plugin));
}

function pluginOptions(plugins: Plugin[] | undefined, name: string): Record<string, unknown> | undefined {
  const entry = (plugins ?? []).find((plugin) => (Array.isArray(plugin) ? plugin[0] : plugin) === name);
  return Array.isArray(entry) ? entry[1] : undefined;
}

describe('app.config.ts', () => {
  const saved: Record<string, string | undefined> = {};
  let tmp: string;
  let warn: jest.SpyInstance;

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
    for (const flag of WARNING_FLAGS) delete (globalThis as Record<string, unknown>)[flag];
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'coraflow-config-'));
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    warn.mockRestore();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  function writeFirebaseFiles() {
    const plist = path.join(tmp, 'GoogleService-Info.plist');
    const json = path.join(tmp, 'google-services.json');
    fs.writeFileSync(plist, '<plist/>');
    fs.writeFileSync(json, '{}');
    return { plist, json };
  }

  it('has the CoraFlow identity', () => {
    const config = evaluate();
    expect(config.name).toBe('CoraFlow');
    expect(config.slug).toBe('coraflow');
    expect(config.version).toBe('3.0.0');
    expect(config.scheme).toBe('coraflow');
    expect(config.userInterfaceStyle).toBe('automatic');
    expect(config.newArchEnabled).toBe(true);
    expect(config.ios?.bundleIdentifier).toBe('com.coracoraportal.staff');
    expect(config.android?.package).toBe('com.coracoramaldives.coraflow');
    expect(config.extra).toMatchObject({
      apiBase: 'https://portal.coracoraresorts.com/api/v1',
      webBase: 'https://portal.coracoraresorts.com',
    });
    expect(config.experiments?.typedRoutes).toBe(true);
  });

  it('declares the iOS capabilities the portal and push need', () => {
    const { ios } = evaluate();
    expect(ios?.associatedDomains).toEqual([
      'webcredentials:portal.coracoraresorts.com',
      'applinks:portal.coracoraresorts.com',
    ]);
    expect(ios?.usesAppleSignIn).toBe(true);
    expect(ios?.entitlements).toEqual({ 'aps-environment': 'production' });
    expect(ios?.infoPlist?.ITSAppUsesNonExemptEncryption).toBe(false);
  });

  it('explains camera, photo library and Face ID use in plain sentences', () => {
    const infoPlist = evaluate().ios?.infoPlist as Record<string, string>;
    for (const key of ['NSCameraUsageDescription', 'NSPhotoLibraryUsageDescription', 'NSFaceIDUsageDescription']) {
      expect(infoPlist[key]).toMatch(/^CoraFlow .+\.$/);
    }
  });

  it('declares the required-reason APIs in the privacy manifest and no tracking', () => {
    const manifest = evaluate().ios?.privacyManifests;
    expect(manifest?.NSPrivacyTracking).toBe(false);
    expect(manifest?.NSPrivacyTrackingDomains).toEqual([]);
    const reasons = Object.fromEntries(
      (manifest?.NSPrivacyAccessedAPITypes ?? []).map((entry) => [
        entry.NSPrivacyAccessedAPIType,
        entry.NSPrivacyAccessedAPITypeReasons,
      ]),
    );
    expect(reasons).toEqual({
      NSPrivacyAccessedAPICategoryUserDefaults: ['CA92.1'],
      NSPrivacyAccessedAPICategoryFileTimestamp: ['C617.1'],
      NSPrivacyAccessedAPICategorySystemBootTime: ['35F9.1'],
      NSPrivacyAccessedAPICategoryDiskSpace: ['E174.1'],
    });
  });

  it('uses build number 200 and version code 4 by default, and reads overrides from the environment', () => {
    let config = evaluate();
    expect(config.ios?.buildNumber).toBe('200');
    expect(config.android?.versionCode).toBe(4);

    process.env.IOS_BUILD_NUMBER = '217';
    process.env.ANDROID_VERSION_CODE = '9';
    config = evaluate();
    expect(config.ios?.buildNumber).toBe('217');
    expect(config.android?.versionCode).toBe(9);

    process.env.ANDROID_VERSION_CODE = 'not-a-number';
    expect(evaluate().android?.versionCode).toBe(4);
  });

  it('lists the required plugins and no expo-updates', () => {
    const names = pluginNames(evaluate().plugins as Plugin[]);
    for (const required of [
      'expo-router',
      'expo-secure-store',
      'expo-local-authentication',
      'expo-sqlite',
      'expo-font',
      'expo-camera',
      'expo-image-picker',
      'expo-notifications',
      'expo-apple-authentication',
      'expo-web-browser',
      'expo-build-properties',
      './plugins/with-android-notification-sound',
      './plugins/with-android-push-owner',
    ]) {
      expect(names).toContain(required);
    }
    expect(names).not.toContain('expo-updates');
  });

  it('applies the push-owner plugin whether or not a Firebase file exists, and every listed local plugin resolves to a file', () => {
    // The plugin only removes an entry from the merged manifest; it needs no Firebase file to do that.
    const without = pluginNames(evaluate().plugins as Plugin[]);
    expect(without).toContain('./plugins/with-android-push-owner');

    const { plist, json } = writeFirebaseFiles();
    process.env.GOOGLE_SERVICES_PLIST = plist;
    process.env.GOOGLE_SERVICES_JSON = json;
    const withFiles = pluginNames(evaluate().plugins as Plugin[]);
    expect(withFiles).toContain('./plugins/with-android-push-owner');
    // Expo loads a local plugin by its path: a typo here would fail the prebuild, not this test, so resolve each one.
    for (const name of withFiles.filter((entry) => entry.startsWith('./plugins/'))) {
      expect(fs.existsSync(path.resolve(__dirname, '../../..', `${name}.js`))).toBe(true);
    }
  });

  it('keeps the push-owner plugin after the Firebase plugins and gives it no options', () => {
    const { plist, json } = writeFirebaseFiles();
    process.env.GOOGLE_SERVICES_PLIST = plist;
    process.env.GOOGLE_SERVICES_JSON = json;
    const plugins = evaluate().plugins as Plugin[];
    const names = pluginNames(plugins);
    expect(names.indexOf('./plugins/with-android-push-owner')).toBeGreaterThan(names.indexOf('@react-native-firebase/messaging'));
    expect(pluginOptions(plugins, './plugins/with-android-push-owner')).toBeUndefined();
  });

  it('asks for the notification permission that Android 13 and later need, and does not block it', () => {
    const { android } = evaluate();
    expect(android?.permissions).toContain('android.permission.POST_NOTIFICATIONS');
    expect(android?.blockedPermissions ?? []).not.toContain('android.permission.POST_NOTIFICATIONS');
  });

  it('keeps the Android package and takes the version code from ANDROID_VERSION_CODE, with 4 above the store app\'s last (3)', () => {
    expect(evaluate().android?.package).toBe('com.coracoramaldives.coraflow');
    expect(evaluate().android?.versionCode).toBe(4);
    process.env.ANDROID_VERSION_CODE = '12';
    expect(evaluate().android?.versionCode).toBe(12);
  });

  it('uses dynamic frameworks, which React Native Firebase with Swift Package Manager requires', () => {
    const options = pluginOptions(evaluate().plugins as Plugin[], 'expo-build-properties') as {
      ios: { useFrameworks: string };
    };
    expect(options.ios.useFrameworks).toBe('dynamic');
  });

  it('gives presenting and tap handling to expo-notifications, in production mode, with the server sound', () => {
    const options = pluginOptions(evaluate().plugins as Plugin[], 'expo-notifications');
    expect(options).toMatchObject({ mode: 'production', sounds: ['./assets/sounds/notification_sound.wav'] });
    expect(options).not.toHaveProperty('defaultChannel');
  });

  it('keeps the push sound the only entry of the notification sounds: the app-open chime is a bundled asset played by expo-audio', () => {
    const options = pluginOptions(evaluate().plugins as Plugin[], 'expo-notifications') as { sounds: string[] };
    expect(options.sounds).toEqual(['./assets/sounds/notification_sound.wav']);
    expect(options.sounds.some((file) => file.includes('app_open'))).toBe(false);
    // Both files exist: the push sound the server names, and the chime that scripts/make-sounds.mjs writes.
    for (const file of ['assets/sounds/notification_sound.wav', 'assets/sounds/app_open.wav']) {
      expect(fs.existsSync(path.resolve(__dirname, '../../..', file))).toBe(true);
    }
  });

  it('embeds the fonts that are present in assets/fonts: Roboto in three weights and Quiche Sans for the large title', () => {
    const fonts = (pluginOptions(evaluate().plugins as Plugin[], 'expo-font') as { fonts: string[] }).fonts;
    expect(fonts).toEqual(
      expect.arrayContaining([
        './assets/fonts/QuicheSans-Medium.otf',
        './assets/fonts/Roboto-Medium.ttf',
        './assets/fonts/Roboto-Regular.ttf',
        './assets/fonts/Roboto-SemiBold.ttf',
      ]),
    );
    // Mallory is retired: its files live in assets/fonts/retired and are not embedded.
    expect(fonts.filter((file) => /Mallory/i.test(file))).toEqual([]);
  });

  describe('Firebase files', () => {
    it('leaves the Firebase plugins out and warns once when no file exists', () => {
      process.env.GOOGLE_SERVICES_PLIST = path.join(tmp, 'missing.plist');
      process.env.GOOGLE_SERVICES_JSON = path.join(tmp, 'missing.json');
      const config = evaluate();
      evaluate();
      const names = pluginNames(config.plugins as Plugin[]);
      expect(names).not.toContain('@react-native-firebase/app');
      expect(names).not.toContain('@react-native-firebase/messaging');
      expect(config.ios).not.toHaveProperty('googleServicesFile');
      expect(config.android).not.toHaveProperty('googleServicesFile');
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toContain('GOOGLE_SERVICES_PLIST');
    });

    it('adds both Firebase plugins and the file paths when the files exist', () => {
      const { plist, json } = writeFirebaseFiles();
      process.env.GOOGLE_SERVICES_PLIST = plist;
      process.env.GOOGLE_SERVICES_JSON = json;
      const config = evaluate();
      const names = pluginNames(config.plugins as Plugin[]);
      expect(names).toEqual(expect.arrayContaining(['@react-native-firebase/app', '@react-native-firebase/messaging']));
      expect(config.ios?.googleServicesFile).toBe(plist);
      expect(config.android?.googleServicesFile).toBe(json);
      expect(warn).not.toHaveBeenCalled();
    });

    it('adds no Firebase option that would make Firebase present or handle notifications', () => {
      const { plist, json } = writeFirebaseFiles();
      process.env.GOOGLE_SERVICES_PLIST = plist;
      process.env.GOOGLE_SERVICES_JSON = json;
      const plugins = evaluate().plugins as Plugin[];
      for (const name of ['@react-native-firebase/app', '@react-native-firebase/messaging']) {
        expect(pluginOptions(plugins, name)).toBeUndefined();
      }
    });

    it('warns about the platform whose file is missing when only one file exists', () => {
      const { plist } = writeFirebaseFiles();
      process.env.GOOGLE_SERVICES_PLIST = plist;
      process.env.GOOGLE_SERVICES_JSON = path.join(tmp, 'missing.json');
      const config = evaluate();
      expect(pluginNames(config.plugins as Plugin[])).toContain('@react-native-firebase/app');
      expect(config.ios?.googleServicesFile).toBe(plist);
      expect(config.android).not.toHaveProperty('googleServicesFile');
      expect(String(warn.mock.calls[0][0])).toContain('GOOGLE_SERVICES_JSON');
    });
  });

  it('has no app.json next to it (app.config.ts is the single source)', () => {
    expect(fs.existsSync(path.resolve(__dirname, '../../../app.json'))).toBe(false);
  });
});
