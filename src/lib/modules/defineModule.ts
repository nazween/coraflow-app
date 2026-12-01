import type { ModuleManifest } from './types';

/**
 * Writes a module's manifest with every field checked by the compiler and suggested by the editor. It returns the
 * manifest unchanged; the registry does the runtime checks.
 *
 * ```ts
 * // src/modules/exit_pass/module.ts
 * export default defineModule({ id: 'exit_pass', title: 'Exit passes', ... });
 * ```
 */
export function defineModule(manifest: ModuleManifest): ModuleManifest {
  return manifest;
}
