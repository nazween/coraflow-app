/** ThemeProvider and its hooks: system colour scheme, accessibility flags, font switch. */
import React from 'react';
import { AccessibilityInfo, Platform, Text, useColorScheme } from 'react-native';
import { act, render, renderHook, screen } from '@testing-library/react-native';
import * as Font from 'expo-font';
import { useReducedMotion } from 'react-native-reanimated';

import { ThemeProvider, useColorSchemeName, useTheme, type ColorToken, type Theme, type TypeRole } from '..';
import { darkColors, lightColors } from '../color';
import { loadFonts } from '../fonts';

jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({ __esModule: true, default: jest.fn(() => 'light') }));
jest.mock('react-native-reanimated', () => ({
  ...jest.requireActual('react-native-reanimated'),
  __esModule: true,
  useReducedMotion: jest.fn(() => false),
}));
jest.mock('expo-font', () => ({ loadAsync: jest.fn(async () => undefined) }));

const systemScheme = useColorScheme as unknown as jest.Mock;
const reanimatedReduced = useReducedMotion as unknown as jest.Mock;
const a11y = AccessibilityInfo as unknown as Record<string, jest.Mock>;

type Handler = (value: boolean) => void;
let handlers: Record<string, Handler>;
let removers: jest.Mock[];
let platform: { restore: () => void } | undefined;

beforeEach(() => {
  handlers = {};
  removers = [];
  systemScheme.mockReturnValue('light');
  reanimatedReduced.mockReturnValue(false);
  a11y.isReduceMotionEnabled.mockImplementation(() => Promise.resolve(false));
  a11y.isReduceTransparencyEnabled.mockImplementation(() => Promise.resolve(false));
  a11y.addEventListener.mockImplementation((event: string, handler: Handler) => {
    handlers[event] = handler;
    const remove = jest.fn();
    removers.push(remove);
    return { remove };
  });
});

afterEach(() => {
  platform?.restore();
  platform = undefined;
  a11y.addEventListener.mockImplementation(() => ({ remove: jest.fn() }));
});

function wrapper(props: Partial<React.ComponentProps<typeof ThemeProvider>> = {}) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return <ThemeProvider {...props}>{children}</ThemeProvider>;
  };
}

async function themeIn(props: Partial<React.ComponentProps<typeof ThemeProvider>> = {}) {
  const hook = await renderHook(() => useTheme(), { wrapper: wrapper(props) });
  await act(async () => {});
  return hook;
}

describe('without a provider', () => {
  it('useTheme and useColorSchemeName fall back to the light theme', async () => {
    const { result } = await renderHook(() => ({ theme: useTheme(), name: useColorSchemeName() }));
    expect(result.current.name).toBe('light');
    expect(result.current.theme.scheme).toBe('light');
    expect(result.current.theme.color).toEqual(lightColors);
    expect(result.current.theme.reduceMotion).toBe(false);
    expect(result.current.theme.reduceTransparency).toBe(false);
  });
});

describe('colour scheme', () => {
  it('follows the system setting: light', async () => {
    const { result } = await themeIn();
    expect(result.current.scheme).toBe('light');
    expect(result.current.isDark).toBe(false);
    expect(result.current.color).toEqual(lightColors);
    expect(result.current.solidInk).toBe('#FFFFFF');
    expect(result.current.sky.midday.signIn.colors[3]).toBe(lightColors.card);
  });

  it('follows the system setting: dark', async () => {
    systemScheme.mockReturnValue('dark');
    const { result } = await themeIn();
    expect(result.current.scheme).toBe('dark');
    expect(result.current.isDark).toBe(true);
    expect(result.current.color).toEqual(darkColors);
    expect(result.current.color.bg).toBe('#0B1418');
    // Everything scheme-dependent follows: the sea band fades into the dark background, shadows turn black.
    expect(result.current.sky.midday.sea.colors[2]).toBe('#0B1418');
    expect(result.current.sky.midday.signIn.colors[3]).toBe(darkColors.card);
    expect(result.current.solidInk).toBe('#0B1418');
    expect(result.current.shadow.glassBar.shadowColor).toBe('#000000');
  });

  it('treats an unknown system scheme as light', async () => {
    systemScheme.mockReturnValue(null);
    const { result } = await themeIn();
    expect(result.current.scheme).toBe('light');
  });

  it('switches when the system setting changes while the app is open', async () => {
    const { result, rerender } = await themeIn();
    expect(result.current.scheme).toBe('light');
    systemScheme.mockReturnValue('dark');
    await rerender({});
    expect(result.current.scheme).toBe('dark');
  });

  it('useColorSchemeName reads the provider', async () => {
    systemScheme.mockReturnValue('dark');
    const { result } = await renderHook(() => useColorSchemeName(), { wrapper: wrapper() });
    expect(result.current).toBe('dark');
  });

  it('a scheme prop overrides the system (previews and tests only; the app itself follows the Appearance choice)', async () => {
    systemScheme.mockReturnValue('light');
    const { result } = await themeIn({ scheme: 'dark' });
    expect(result.current.scheme).toBe('dark');
  });

  it('exposes every token for both schemes through useTheme', async () => {
    const light = (await themeIn()).result.current;
    const tokens = Object.keys(light.color) as ColorToken[];
    expect(tokens).toHaveLength(39);
    const roles = Object.keys(light.type) as TypeRole[];
    expect(roles).toHaveLength(10);
    const sample: Theme = light;
    expect(sample.space.gutter).toBe(16);
    expect(sample.radius.card).toBe(18);
    expect(sample.motion.duration.press).toBe(140);
    expect(Object.keys(sample.sky)).toEqual(['morning', 'midday', 'evening']);
  });
});

describe('theme identity', () => {
  it('is the same object across re-renders that change nothing', async () => {
    const { result, rerender } = await themeIn();
    const first = result.current;
    await rerender({});
    await rerender({});
    expect(result.current).toBe(first);
  });

  it('renders children and offers the theme to them', async () => {
    function Probe() {
      const theme = useTheme();
      return <Text testID="probe">{theme.color.coral}</Text>;
    }
    await render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('probe').props.children).toBe('#F3955F');
  });
});

describe('Reduce Motion', () => {
  it('is off by default', async () => {
    const { result } = await themeIn();
    expect(result.current.reduceMotion).toBe(false);
  });

  it('reads the system setting at start', async () => {
    a11y.isReduceMotionEnabled.mockImplementation(() => Promise.resolve(true));
    const { result } = await themeIn();
    expect(result.current.reduceMotion).toBe(true);
  });

  it('follows the setting while the app is open', async () => {
    const { result } = await themeIn();
    await act(async () => {
      handlers.reduceMotionChanged(true);
    });
    expect(result.current.reduceMotion).toBe(true);
    await act(async () => {
      handlers.reduceMotionChanged(false);
    });
    expect(result.current.reduceMotion).toBe(false);
  });

  it('is also on when Reanimated reports it', async () => {
    reanimatedReduced.mockReturnValue(true);
    const { result } = await themeIn();
    expect(result.current.reduceMotion).toBe(true);
  });

  it('a prop overrides both', async () => {
    reanimatedReduced.mockReturnValue(true);
    const { result } = await themeIn({ reduceMotion: false });
    expect(result.current.reduceMotion).toBe(false);
  });

  it('stops listening on unmount', async () => {
    const { unmount } = await themeIn();
    expect(removers.length).toBeGreaterThan(0);
    await unmount();
    for (const remove of removers) expect(remove).toHaveBeenCalled();
  });

  it('survives a failing accessibility query', async () => {
    a11y.isReduceMotionEnabled.mockImplementation(() => Promise.reject(new Error('no bridge')));
    const { result } = await themeIn();
    expect(result.current.reduceMotion).toBe(false);
  });
});

describe('Reduce Transparency', () => {
  it('reads the iOS setting at start and while the app is open', async () => {
    platform = jest.replaceProperty(Platform, 'OS', 'ios');
    a11y.isReduceTransparencyEnabled.mockImplementation(() => Promise.resolve(true));
    const { result } = await themeIn();
    expect(result.current.reduceTransparency).toBe(true);
    await act(async () => {
      handlers.reduceTransparencyChanged(false);
    });
    expect(result.current.reduceTransparency).toBe(false);
  });

  it('is always off on Android, which has no such setting (glass is opaque there anyway)', async () => {
    platform = jest.replaceProperty(Platform, 'OS', 'android');
    a11y.isReduceTransparencyEnabled.mockImplementation(() => Promise.resolve(true));
    const { result } = await themeIn();
    expect(result.current.reduceTransparency).toBe(false);
    expect(a11y.isReduceTransparencyEnabled).not.toHaveBeenCalled();
  });

  it('a prop overrides the system', async () => {
    const { result } = await themeIn({ reduceTransparency: true });
    expect(result.current.reduceTransparency).toBe(true);
  });
});

describe('fonts', () => {
  it('start on the system font and switch to the bundled fonts once they are loaded', async () => {
    const { result } = await themeIn();
    expect(result.current.type.body.fontFamily).toBe('System');
    expect(result.current.type.body.fontWeight).toBe('400');
    expect(result.current.type.title.fontWeight).toBe('600');

    await act(async () => {
      await expect(loadFonts()).resolves.toBe(true);
    });
    expect(Font.loadAsync).toHaveBeenCalledTimes(4);
    expect(result.current.type.body.fontFamily).toBe('Roboto-Regular');
    expect(result.current.type.caption.fontFamily).toBe('Roboto-Medium');
    expect(result.current.type.title.fontFamily).toBe('Roboto-SemiBold');
    expect(result.current.type.numeralL.fontFamily).toBe('Roboto-SemiBold');
    expect(result.current.type.largeTitle.fontFamily).toBe('QuicheSans-Medium');
    expect(result.current.type.body.fontWeight).toBeUndefined();
    expect(result.current.fonts.semibold.fontFamily).toBe('Roboto-SemiBold');
  });
});
