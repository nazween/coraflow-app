/** The public surface of "@/ui/theme": what other tasks import. */
import * as theme from '@/ui/theme';
import type { ColorToken, Theme, TypeRole } from '@/ui/theme';

describe('@/ui/theme', () => {
  it('exports the provider, the hooks and the helpers other tasks use', () => {
    for (const name of [
      'ThemeProvider',
      'useTheme',
      'useColorSchemeName',
      'buildTheme',
      'lightColors',
      'darkColors',
      'colorsFor',
      'space',
      'radius',
      'shadowsFor',
      'motion',
      'duration',
      'easing',
      'skyFor',
      'skyPalettes',
      'useSkyName',
      'haptic',
      'setHapticsEnabled',
      'isHapticsEnabled',
      'useAppearance',
      'useAppearanceReady',
      'setAppearance',
      'restoreAppearance',
      'resolveScheme',
      'loadFonts',
      'USE_BRAND_FONTS',
      'contrastRatio',
    ] as const) {
      expect([name, typeof (theme as Record<string, unknown>)[name]]).not.toEqual([name, 'undefined']);
    }
  });

  it('exposes the documented types', () => {
    const token: ColorToken = 'coral';
    const role: TypeRole = 'numeralXL';
    const read = (t: Theme) => [t.color[token], t.type[role].fontSize] as const;
    expect(read(theme.buildTheme({ scheme: 'light', faces: theme.systemFaces('ios'), reduceMotion: false, reduceTransparency: false }))).toEqual(['#F3955F', 52]);
  });
});
