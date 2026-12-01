import { modules } from '@/modules/index.gen';

import { createRegistry, type Registry } from './registry';
import type { ModuleManifest } from './types';

/**
 * The modules that are installed in this build: the list `scripts/gen-modules.mjs` wrote from
 * `src/modules/<id>/module.ts`.
 *
 * Import this file where the whole app is put together (the shell) or where a screen needs to know whether another
 * module exists. It is not part of the `@/lib/modules` barrel on purpose: a module's own `module.ts` imports
 * `defineModule` from `@/lib/modules`, and a barrel that reached back into the generated list would make every
 * module import itself.
 *
 * Module code (a screen, a hook, a component) may import this file, but must call `getRegistry()` or
 * `getInstalledManifests()` only inside a function or component, never at import time. A screen that imports this
 * file sits in the import cycle generated index -> module.ts -> screen -> installed.ts -> generated index, and while
 * that cycle is still being loaded the generated list does not exist yet. Both functions therefore read the list
 * when they are called, not when this file is loaded.
 */

/**
 * The installed manifests, read at call time. The generated file types its list as a tuple of exactly the manifests
 * found (an empty tuple with no module on disk); widening it to the contract type lets the rest of the app treat it
 * as an ordinary list.
 */
export function getInstalledManifests(): readonly ModuleManifest[] {
  return modules;
}

let registry: Registry | null = null;

/**
 * The registry of the installed modules, built on first use and then shared. The first call checks every manifest:
 * a faulty one stops the app in development and is skipped in a release build (see `createRegistry`).
 */
export function getRegistry(): Registry {
  registry ??= createRegistry(getInstalledManifests());
  return registry;
}

/** Forgets the shared registry so the next `getRegistry()` builds a new one. For tests. */
export function resetRegistryForTests(): void {
  registry = null;
}
