/** fonts.ts: loads the bundled fonts when their files exist and resolves to the system font otherwise. */
import fs from 'fs';
import path from 'path';

import { act, renderHook } from '@testing-library/react-native';
import * as Font from 'expo-font';

import {
  BRAND_FAMILIES,
  FONT_SLOTS,
  USE_BRAND_FONTS,
  createFontLoader,
  getFontFaces,
  loadFonts,
  systemFaces,
  useFontFaces,
  type FontAssets,
} from '../fonts';
import { fontAssets } from '../fontAssets';

jest.mock('expo-font', () => ({ loadAsync: jest.fn(async () => undefined) }));

const assets: FontAssets = { display: 1001, regular: 1002, medium: 1003, semibold: 1004 };
const none: FontAssets = { display: null, regular: null, medium: null, semibold: null };

describe('createFontLoader', () => {
  it('loads Quiche Sans and Roboto Regular, Medium and SemiBold under the file-name families and then serves them', async () => {
    const loadAsync = jest.fn(async () => undefined);
    const loader = createFontLoader({ enabled: true, assets, loadAsync, os: 'ios' });

    expect(loader.faces().display.fontFamily).toBe('System'); // not loaded yet
    expect(loader.faces().regular.fontFamily).toBe('System');
    await expect(loader.load()).resolves.toBe(true);

    expect(loadAsync).toHaveBeenCalledTimes(4);
    expect(loadAsync).toHaveBeenCalledWith({ 'QuicheSans-Medium': 1001 });
    expect(loadAsync).toHaveBeenCalledWith({ 'Roboto-Regular': 1002 });
    expect(loadAsync).toHaveBeenCalledWith({ 'Roboto-Medium': 1003 });
    expect(loadAsync).toHaveBeenCalledWith({ 'Roboto-SemiBold': 1004 });
    expect(loader.faces()).toEqual({
      display: { fontFamily: 'QuicheSans-Medium' },
      regular: { fontFamily: 'Roboto-Regular' },
      medium: { fontFamily: 'Roboto-Medium' },
      semibold: { fontFamily: 'Roboto-SemiBold' },
    });
  });

  it('does nothing and stays on the system font when the switch is off', async () => {
    const loadAsync = jest.fn(async () => undefined);
    const loader = createFontLoader({ enabled: false, assets, loadAsync, os: 'ios' });
    await expect(loader.load()).resolves.toBe(false);
    expect(loadAsync).not.toHaveBeenCalled();
    expect(loader.faces()).toEqual(systemFaces('ios'));
  });

  it('stays on the system font when the font files are not in the build', async () => {
    const loadAsync = jest.fn(async () => undefined);
    const loader = createFontLoader({ enabled: true, assets: none, loadAsync, os: 'android' });
    await expect(loader.load()).resolves.toBe(false);
    expect(loadAsync).not.toHaveBeenCalled();
    expect(loader.faces()).toEqual(systemFaces('android'));
  });

  it('resolves per font: one missing file only affects its own slot', async () => {
    const loadAsync = jest.fn(async () => undefined);
    const loader = createFontLoader({ enabled: true, assets: { ...assets, regular: null }, loadAsync, os: 'ios' });
    await expect(loader.load()).resolves.toBe(false);
    expect(loader.faces().display.fontFamily).toBe('QuicheSans-Medium');
    expect(loader.faces().regular).toEqual(systemFaces('ios').regular);
    expect(loader.faces().medium.fontFamily).toBe('Roboto-Medium');
    expect(loader.faces().semibold.fontFamily).toBe('Roboto-SemiBold');
  });

  it('never rejects: a font that fails to load falls back to the system font', async () => {
    const loadAsync = jest.fn(async (map: Record<string, unknown>) => {
      if ('Roboto-Medium' in map) throw new Error('decode failed');
    });
    const loader = createFontLoader({ enabled: true, assets, loadAsync, os: 'ios' });
    await expect(loader.load()).resolves.toBe(false);
    expect(loader.faces().medium).toEqual(systemFaces('ios').medium);
    expect(loader.faces().display.fontFamily).toBe('QuicheSans-Medium');
    expect(loader.faces().regular.fontFamily).toBe('Roboto-Regular');
  });

  it('loads once: a second call reuses the first result', async () => {
    const loadAsync = jest.fn(async () => undefined);
    const loader = createFontLoader({ enabled: true, assets, loadAsync, os: 'ios' });
    const [a, b] = await Promise.all([loader.load(), loader.load()]);
    await loader.load();
    expect([a, b]).toEqual([true, true]);
    expect(loadAsync).toHaveBeenCalledTimes(4);
  });

  it('tells subscribers when the faces change and counts versions', async () => {
    const loader = createFontLoader({ enabled: true, assets, loadAsync: jest.fn(async () => undefined), os: 'ios' });
    const listener = jest.fn();
    const unsubscribe = loader.subscribe(listener);
    const before = loader.version();
    await loader.load();
    expect(listener).toHaveBeenCalled();
    expect(loader.version()).toBeGreaterThan(before);
    unsubscribe();
    listener.mockClear();
    loader.reset();
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('system fallback faces', () => {
  it('use the platform system family: weight 500 for display, 400, 500 and 600 for the Roboto slots', () => {
    expect(systemFaces('ios')).toEqual({
      display: { fontFamily: 'System', fontWeight: '500' },
      regular: { fontFamily: 'System', fontWeight: '400' },
      medium: { fontFamily: 'System', fontWeight: '500' },
      semibold: { fontFamily: 'System', fontWeight: '600' },
    });
    expect(systemFaces('android').regular.fontFamily).toBe('sans-serif');
  });
});

describe('module defaults', () => {
  it('USE_BRAND_FONTS is the one switch and is on', () => {
    expect(USE_BRAND_FONTS).toBe(true);
    expect(FONT_SLOTS).toEqual(['display', 'regular', 'medium', 'semibold']);
    expect(BRAND_FAMILIES).toEqual({
      display: 'QuicheSans-Medium',
      regular: 'Roboto-Regular',
      medium: 'Roboto-Medium',
      semibold: 'Roboto-SemiBold',
    });
  });

  it('the default loader registers the four files that ship in assets/fonts, and hooks follow it', async () => {
    const loadAsync = Font.loadAsync as jest.Mock;
    expect(getFontFaces().display.fontFamily).toBe('System');
    const { result } = await renderHook(() => useFontFaces());
    expect(result.current.regular.fontFamily).toBe('System');

    await act(async () => {
      await expect(loadFonts()).resolves.toBe(true);
    });
    expect(loadAsync).toHaveBeenCalledTimes(4);
    expect(getFontFaces().display.fontFamily).toBe('QuicheSans-Medium');
    expect(result.current.regular.fontFamily).toBe('Roboto-Regular');
    expect(result.current.medium.fontFamily).toBe('Roboto-Medium');
    expect(result.current.semibold.fontFamily).toBe('Roboto-SemiBold');
  });
});

describe('the font files', () => {
  const folder = path.resolve(__dirname, '../../../../assets/fonts');

  it('are all in the build: every slot has a file', () => {
    for (const slot of FONT_SLOTS) expect([slot, fontAssets[slot] != null]).toEqual([slot, true]);
  });

  it('are named like their families, so the native projects register the same names', () => {
    const files = fs.readdirSync(folder).filter((name) => /\.(ttf|otf)$/i.test(name));
    for (const slot of FONT_SLOTS) {
      expect([slot, files.some((name) => name.replace(/\.(ttf|otf)$/i, '') === BRAND_FAMILIES[slot])]).toEqual([slot, true]);
    }
  });

  it('carry nothing else that the app embeds: Mallory is out of the bundle, Roboto brings its licence', () => {
    const files = fs.readdirSync(folder);
    expect(files.filter((name) => /^Mallory/i.test(name))).toEqual([]);
    expect(files.filter((name) => /\.(ttf|otf)$/i.test(name)).sort()).toEqual([
      'QuicheSans-Medium.otf',
      'Roboto-Medium.ttf',
      'Roboto-Regular.ttf',
      'Roboto-SemiBold.ttf',
    ]);
    expect(files).toContain('Roboto-OFL.txt');
  });
});
