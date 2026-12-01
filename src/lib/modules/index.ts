/**
 * The module system (see README.md in this folder). Import from `@/lib/modules`.
 *
 *  - `types`        : the manifest contract (`ModuleManifest`, `InboxCounts`, `ChangeNotice`, ...)
 *  - `defineModule` : how a module writes its manifest in `src/modules/<id>/module.ts`
 *  - `registry`     : `createRegistry(manifests)` and what it answers (launcher, tabs, Inbox sections, web links, ...)
 *  - `caps`         : `createCaps`, `CapsProvider`, `useCan`, `useCaps`
 *  - `search`       : `searchModules` for the launcher search field
 *
 * The list of installed modules (`getInstalledManifests()`) and the shared registry (`getRegistry()`) are in
 * `@/lib/modules/installed`, and the fake manifests for tests in `@/lib/modules/testing`; neither is exported here
 * (see the notes in those files). Call those two functions only inside a function or component, never at import time.
 */
export { CapsContext, CapsProvider, NO_CAPS, createCaps, toCaps, useCan, useCanAny, useCaps } from './caps';
export type { Caps, CapsInput, CapsProviderProps } from './caps';
export { defineModule } from './defineModule';
export { GROUP_ORDER, GROUP_TITLES, ModuleRegistryError, TAB_SLOTS, createRegistry, defaultNoticeKeys } from './registry';
export type {
  CreateRegistryOptions,
  InboxSection,
  ModuleGroupEntry,
  QuickActionEntry,
  Registry,
} from './registry';
export { searchModules } from './search';
export type {
  Capability,
  ChangeNotice,
  IconName,
  InboxCounts,
  InboxRow,
  KnownModuleId,
  ModuleGroup,
  ModuleId,
  ModuleManifest,
  OutboxHandler,
  TabSlot,
} from './types';
