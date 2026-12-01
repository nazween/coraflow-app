import { ANDROID_STORE_URL, IOS_STORE_URL, compareVersions, isBelowMinimum, minimumFor, storeUrl } from '../versions';

describe('compareVersions', () => {
  it('compares part by part, as numbers', () => {
    expect(compareVersions('3.0.0', '3.0.0')).toBe(0);
    expect(compareVersions('3.0.1', '3.0.0')).toBeGreaterThan(0);
    expect(compareVersions('3.0.0', '3.1.0')).toBeLessThan(0);
    expect(compareVersions('3.10.0', '3.9.0')).toBeGreaterThan(0);
    expect(compareVersions('10.0.0', '9.9.9')).toBeGreaterThan(0);
  });

  it('counts a missing part as 0', () => {
    expect(compareVersions('3.0', '3.0.0')).toBe(0);
    expect(compareVersions('3', '3.0.1')).toBeLessThan(0);
  });

  it('reads the leading numbers of a version with a suffix or a v', () => {
    expect(compareVersions('3.0.0-beta.2', '3.0.0')).toBe(0);
    expect(compareVersions('v3.1.0', '3.0.9')).toBeGreaterThan(0);
  });

  it('counts text that is not a version as 0', () => {
    expect(compareVersions('abc', '0.0.0')).toBe(0);
    expect(compareVersions('abc', '1.0.0')).toBeLessThan(0);
  });
});

describe('isBelowMinimum', () => {
  it('is true only when the installed version is lower', () => {
    expect(isBelowMinimum('3.0.0', '3.0.1')).toBe(true);
    expect(isBelowMinimum('3.0.0', '3.0.0')).toBe(false);
    expect(isBelowMinimum('3.1.0', '3.0.0')).toBe(false);
  });

  it('never blocks when there is no usable minimum', () => {
    expect(isBelowMinimum('3.0.0', null)).toBe(false);
    expect(isBelowMinimum('3.0.0', undefined)).toBe(false);
    expect(isBelowMinimum('3.0.0', '')).toBe(false);
    expect(isBelowMinimum('3.0.0', 'soon')).toBe(false);
  });
});

describe('minimumFor and storeUrl', () => {
  it('picks the platform from the settings', () => {
    const settings = { min_supported: { ios: '3.0.1', android: '3.0.2' } };
    expect(minimumFor(settings, 'ios')).toBe('3.0.1');
    expect(minimumFor(settings, 'android')).toBe('3.0.2');
    expect(minimumFor(null, 'ios')).toBeNull();
  });

  it('links the App Store app id and the Play package', () => {
    expect(storeUrl('ios')).toBe(IOS_STORE_URL);
    expect(IOS_STORE_URL).toContain('id6761416127');
    expect(storeUrl('android')).toBe(ANDROID_STORE_URL);
    expect(ANDROID_STORE_URL).toContain('com.coracoramaldives.coraflow');
  });
});
