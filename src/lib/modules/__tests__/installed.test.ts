import { modules as generated } from '@/modules/index.gen';

import { getInstalledManifests, getRegistry, resetRegistryForTests } from '../installed';
import type * as Installed from '../installed';
import { fakeManifest } from '../testing';

afterEach(() => {
  resetRegistryForTests();
});

describe('installed manifests', () => {
  it('is the list scripts/gen-modules.mjs wrote, as an array of manifests', () => {
    expect(getInstalledManifests()).toEqual([...generated]);
  });

  it('getRegistry builds the registry from them once and hands out the same one', () => {
    const first = getRegistry();
    expect(getRegistry()).toBe(first);
    expect(first.modules).toHaveLength(getInstalledManifests().length);
  });

  it('resetRegistryForTests makes the next getRegistry build a new one', () => {
    const first = getRegistry();
    resetRegistryForTests();
    expect(getRegistry()).not.toBe(first);
  });
});

describe('import cycle: generated index -> module.ts -> screen -> installed.ts -> generated index', () => {
  afterEach(() => {
    jest.dontMock('@/modules/index.gen');
  });

  it('getRegistry still sees the modules when the generated index is evaluated first', () => {
    const manifest = fakeManifest('cycle_test');

    // A stand-in for one module: its module.ts imports a screen, and the screen imports installed.ts at the top and
    // asks for the registry only inside a function (as a component would, when it renders).
    jest.doMock(
      'fake-cycle-module',
      () => {
        const installed = jest.requireActual<typeof Installed>('@/lib/modules/installed');
        return {
          __esModule: true,
          default: manifest,
          screenTitles: () => installed.getRegistry().modules.map((m) => m.title),
        };
      },
      { virtual: true },
    );

    // A stand-in for the generated index with CommonJS cycle semantics: while it is still being evaluated, a second
    // require of it hands back the same, still empty exports object (what a real cycle does).
    let partial: { modules?: readonly unknown[] } | null = null;
    jest.doMock('@/modules/index.gen', () => {
      if (partial) return partial;
      partial = {};
      const mod = jest.requireMock<{ default: unknown }>('fake-cycle-module');
      partial.modules = [mod.default];
      return partial;
    });

    jest.isolateModules(() => {
      // The shell imports the generated index first (F-APP-18), before anything imports installed.ts.
      const generatedIndex = jest.requireMock<{ modules: readonly unknown[] }>('@/modules/index.gen');
      const screen = jest.requireMock<{ screenTitles: () => string[] }>('fake-cycle-module');
      const installed = jest.requireActual<typeof Installed>('@/lib/modules/installed');

      expect(generatedIndex.modules).toEqual([manifest]);
      expect(installed.getInstalledManifests()).toEqual([manifest]);
      expect(screen.screenTitles()).toEqual([manifest.title]);
      expect(installed.getRegistry().has('cycle_test')).toBe(true);
    });
  });
});
