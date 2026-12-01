import { readEnv } from '@/env';

describe('readEnv', () => {
  const config = {
    expoConfig: {
      version: '3.0.0',
      extra: { apiBase: 'https://portal.example.test/api/v1/', webBase: 'https://portal.example.test' },
      ios: { buildNumber: '212' },
      android: { versionCode: 7 },
    },
  };

  it('reads the typed values on iOS', () => {
    expect(readEnv(config, 'ios')).toEqual({
      apiBase: 'https://portal.example.test/api/v1',
      webBase: 'https://portal.example.test',
      appVersion: '3.0.0',
      buildNumber: '212',
      platform: 'ios',
    });
  });

  it('uses the version code as the build number on Android', () => {
    expect(readEnv(config, 'android')).toMatchObject({ buildNumber: '7', platform: 'android' });
  });

  it('prefers the build number of the installed binary when expo-application knows it', () => {
    expect(readEnv(config, 'ios', { nativeBuildVersion: '215' }).buildNumber).toBe('215');
    expect(readEnv(config, 'android', { nativeBuildVersion: '9' }).buildNumber).toBe('9');
  });

  it('falls back to the config build number when the binary reports none', () => {
    expect(readEnv(config, 'ios', { nativeBuildVersion: null }).buildNumber).toBe('212');
    expect(readEnv(config, 'ios', { nativeBuildVersion: ' ' }).buildNumber).toBe('212');
    expect(readEnv(config, 'android', {}).buildNumber).toBe('7');
  });

  it('falls back to the production portal when the config has no extra', () => {
    expect(readEnv({ expoConfig: null }, 'ios')).toEqual({
      apiBase: 'https://portal.coracoraresorts.com/api/v1',
      webBase: 'https://portal.coracoraresorts.com',
      appVersion: '0.0.0',
      buildNumber: '0',
      platform: 'ios',
    });
  });

  it('exports the values of the real config for this build', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { env } = require('@/env');
    expect(env.apiBase).toMatch(/^https:\/\/.+\/api\/v1$/);
    expect(env.webBase).not.toMatch(/\/$/);
    expect(['ios', 'android']).toContain(env.platform);
  });
});
