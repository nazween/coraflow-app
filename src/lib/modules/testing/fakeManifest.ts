import type { ComponentType } from 'react';

import type { ModuleManifest } from '../types';

/**
 * Helpers for tests that need module manifests. Tests in other folders import them from
 * `@/lib/modules/testing`; the app itself never does.
 */

/** A component that renders nothing and has a name, so two of them can be told apart in an assertion. */
export function fakeComponent(name = 'FakeComponent'): ComponentType {
  const component = () => null;
  component.displayName = name;
  return component;
}

/**
 * A valid manifest for module `id`: launcher group `everyday`, order 10, entry `/m/<id>`, menu key `<id>.menu`.
 * `overrides` replaces any field, so a test can break exactly one rule.
 */
export function fakeManifest(id: string, overrides: Partial<ModuleManifest> = {}): ModuleManifest {
  const title = id
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
  return {
    id,
    title,
    icon: 'circle',
    group: 'everyday',
    order: 10,
    entry: `/m/${id}`,
    menuCap: `${id}.menu`,
    ...overrides,
  };
}
