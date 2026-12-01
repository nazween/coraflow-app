# src/lib/modules

The module system: the contract every module of the app signs (`ModuleManifest`), the registry that reads the
manifests, and the helpers that answer "may this person do this?". Import from `@/lib/modules`. Everything here is
plain TypeScript (the only React code is `CapsProvider` and the hooks in `caps.tsx`): no network, no disk, no
navigation.

Master plan section 9.3 is the source of the contract. `types.ts` is read only for every task except F-APP-15.

## Files

| File | What it holds |
|---|---|
| `types.ts` | `ModuleId`, `Capability`, `ChangeNotice`, `InboxCounts`, `ModuleManifest`, `OutboxHandler` and the small types around them |
| `defineModule.ts` | `defineModule(manifest)`: returns the manifest unchanged so the compiler checks every field |
| `registry.ts` | `createRegistry(manifests, options?)` and what it answers |
| `caps.tsx` | `createCaps(list)`, `CapsProvider`, `CapsContext`, `useCan(cap)`, `useCanAny(caps)`, `useCaps()` |
| `search.ts` | `searchModules(query, modules)` for the launcher search field |
| `installed.ts` | `getInstalledManifests()` (the list `scripts/gen-modules.mjs` wrote) and the shared registry built from it (`getRegistry()`) |
| `testing/` | `fakeManifest(id, overrides?)` and `fakeComponent(name?)` for tests |

`installed.ts` and `testing/` are not exported by the `@/lib/modules` barrel on purpose. A module's own `module.ts`
imports `defineModule` from the barrel, and a barrel that reached back into the generated list would make every
module import itself. The shell imports `@/lib/modules/installed`; tests import `@/lib/modules/testing`.

## Writing a module's manifest

`src/modules/<id>/module.ts` default-exports one manifest. `scripts/gen-modules.mjs` finds it and lists it in
`src/modules/index.gen.ts`.

```ts
import { defineModule } from '@/lib/modules';

export default defineModule({
  id: 'exit_pass',
  title: 'Exit passes',
  icon: 'door',                          // a name from src/ui/Icon
  group: 'everyday',                     // everyday | operations | people | admin
  order: 20,                             // inside the group, lower first (then title)
  entry: '/m/exit_pass',                 // starts with /m/<id>
  menuCap: 'exit_pass.menu',             // always '<id>.menu'
  keywords: ['leave', 'departure'],      // launcher search
  inbox: {
    title: 'Exit passes',
    cap: 'exit_pass.approve',            // shown to people holding this key
    count: (c) => c.counts['exit_pass.pending'] ?? 0,
    component: ExitPassInboxSection,
  },
  quickAction: { key: 'new_exit_pass', cap: 'exit_pass.create', route: '/m/exit_pass/new' },
  persist: true,                         // false: never written to disk (Guest ID, HR data)
  links: [{ web: '/exitpass/:id', app: (p) => `/m/exit_pass/${p.id}` }],
  outbox: { approve: { onDone, onRejected } },
});
```

A module that fills a tab (`home`, `feed`, `inbox`, `me`) adds `tab: {slot, component}`. Its `entry` may then be the
route of that tab, `/(tabs)/<slot>`, instead of `/m/<id>`, and `menuCap` is still `<id>.menu` (the key can be
granted or withheld like any other; the shell decides whether a tab module also gets a launcher tile). A module that
has no launcher tile of its own still has to pass the checks below.

## createRegistry(manifests, options?)

Checks every manifest once, at startup:

1. `id` is lower snake case (`^[a-z][a-z0-9_]*$`) and unique.
2. `title`, `icon`, `group` (one of the four) and `order` (a finite number) are present.
3. `entry` is `/m/<id>`, `/m/<id>/...`, `/m/<id>?...` or `/m/<id>#...` (never `/m/<id>_other`), or, for a module that
   has that tab, `/(tabs)/<slot>` or `/<slot>`.
4. `menuCap` equals `<id>.menu`.
5. At most one module fills each tab slot.
6. The optional parts (`keywords`, `tab`, `inbox`, `quickAction`, `persist`, `onNotice`, `links`, `outbox`) have the
   shape of `ModuleManifest`; capability keys have the form `<module>.<action>`.

A manifest that breaks a rule makes `createRegistry` throw a `ModuleRegistryError` in development (its `issues`
list every problem of every manifest, so one run shows them all). In a release build the manifest is skipped, a
warning goes to `console.warn`, and the rest of the app opens. Of two manifests that clash (same id, same tab
slot) the first in the list wins. `options.strict` and `options.warn` override the mode and the warning sink; the
default mode follows `__DEV__`.

What the registry answers (every function takes the person's keys as a `Caps`, a `Set`, a plain list, or
`null`/`undefined`, which grants nothing):

| Function | Answer |
|---|---|
| `visibleModules(caps)` | The manifests whose `menuCap` is granted, as one list ordered by group (everyday, operations, people, admin), then `order`, then title (case-insensitive), then id |
| `visibleGroups(caps)` | The same modules split into `{group, title, modules}` for the launcher; empty groups are left out |
| `tabComponent(slot)` | The component of the module that fills the tab, or `undefined` |
| `inboxSections(caps)` | `{module, title, cap, count(counts), component}` for each module whose `inbox.cap` is granted, in registry order. `count` always returns a whole number of at least 0, even when the module's function throws |
| `quickActions(caps)` | `{key, cap, route, module, title, icon}` for each quick action whose `cap` is granted |
| `resolveWebUrl(url)` | The app route for a web path or a full portal URL, or `null` (see below) |
| `noticeKeys(notice)` | The query keys a change notice makes stale (see below) |
| `outboxHandler(module, kind)` | The handler the module declared for that kind, or `undefined` |
| `noPersistModules()` | The ids of the modules with `persist: false`, sorted; the query persister skips their keys |
| `get(id)`, `has(id)`, `modules`, `issues` | Lookups, the accepted manifests in registry order (read only), and the problems found in production mode |

### resolveWebUrl

The `links` of all modules are matched against the path of the URL. A path is cut at `?` and `#`, a trailing slash
and doubled slashes do not matter, letter case does not matter for the fixed parts, and `:name` segments capture a
decoded value. A decoded value that contains `/`, `\`, `?` or `#`, or is `.` or `..`, does not match, so a link
cannot be steered to another route through an escaped path. The link's `app` function receives the captured values
plus the URL's query parameters (a captured path value wins over a query value with the same name; query values are
passed as decoded text and may contain any character, so `app` must encode what it puts into a route). A fixed path (`/exitpass/pending`) wins over a path with
parameters (`/exitpass/:id`) whatever the order. An `app` function that throws or returns something that is not a
route starting with `/` is skipped with a warning. Other schemes, relative text and non-text give `null`.

`@/lib/links` has `fill(pattern, params)` for building the app route, for example
`app: (p) => fill('/m/exit_pass/:id', p)`.

### noticeKeys

The module's `onNotice(notice)`, or by default `[[id, 'list'], [id, 'detail', notice.id], [id, 'counts']]`. A notice
with no id (`id: null`, a change to the whole list) gives `[id, 'detail']` instead, which makes every detail of the
module stale. A module that is not installed gets the default keys too, so a notice for it cannot be lost. An
`onNotice` that throws or returns something other than a list gives the default keys; empty or malformed keys in
its answer are dropped; an empty list is kept (the module wants nothing refetched). The function never throws.

## Capabilities (caps.tsx)

`createCaps(list)` gives `{can(cap), canAny(caps), list}`. `can` is true only for a granted key; a missing, empty or
non-text key is false. The methods are closures, so `const { can } = caps` works. `CapsProvider` takes
`me.capabilities` and provides a `Caps` that stays the same object while the set of keys stays the same, so a new
array with the same keys does not re-render the screens. `null` or `undefined` (not known yet) grants nothing, and
so does a tree with no provider.

The shell mounts the provider once, above the navigator:

```tsx
<CapsProvider capabilities={me?.capabilities}>{children}</CapsProvider>
```

Screens call `useCan('exit_pass.approve')` (or `useCanAny([...])`, `useCaps()`). The server decides; the app only
reads this list, which is why the helpers have no write side.

## searchModules(query, modules)

Case-insensitive match on title and keywords. Order of the result: title starts with the query, a word of the title
starts with it, a keyword starts with it, the query sits inside the title or a keyword, then a query of several
words where each word is found somewhere. Results of the same rank keep the order of the input, so pass the
already sorted `visibleModules(caps)`. An empty query returns every module. The input is not changed.

## installed.ts

`getInstalledManifests()` returns the generated list typed as `readonly ModuleManifest[]` (the generator types it as a
tuple of the exact manifests found, which is an empty tuple when no module exists yet). `getRegistry()` builds the
registry on first use and returns the same one afterwards; `resetRegistryForTests()` forgets it.

Both read the generated list when they are called, not when the file is loaded. A screen that imports
`@/lib/modules/installed` sits in the import cycle generated index -> `module.ts` -> screen -> `installed.ts` ->
generated index, and while that cycle is still loading the list does not exist yet. So module code may import the
file but must call `getRegistry()` or `getInstalledManifests()` only inside a function or component, never at
import time (no `const registry = getRegistry()` at the top of a file).

## Types worth knowing

- `ChangeNotice` is declared again here with the shape of the realtime library's notice, so this folder imports
  nothing from `src/lib/realtime`; a delivered notice is passed on unchanged.
- `OutboxHandler` is the type of `src/lib/outbox/types.ts`, re-exported (type only). `types.ts` is the one file here
  that imports from another library folder.
- `IconName` is `string` until the UI task (F-APP-02) narrows it to the names in `src/ui/Icon`. A manifest written
  now keeps compiling when that happens.
- `ModuleId` accepts any string, and suggests the ids of master plan section 6 in an editor.

## Tests

`__tests__/` covers the validation rules (each one broken on its own, and every problem reported at once), the
development and production modes, ordering, every registry function, the capability helpers and provider, search,
`defineModule` and the installed list. Tests build their manifests with `fakeManifest` from `./testing`.
