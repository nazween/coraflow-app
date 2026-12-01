import type { QueryKey } from '@tanstack/react-query';
import type { ComponentType } from 'react';

import type { OutboxHandler } from '../outbox/types';

/**
 * The module contract (master plan section 9.3). Every module of the app default-exports one `ModuleManifest`
 * from `src/modules/<id>/module.ts` (write it with `defineModule`), `scripts/gen-modules.mjs` collects them into
 * `src/modules/index.gen.ts`, and `createRegistry` in `registry.ts` turns that list into what the shell reads:
 * the launcher, the tabs, the Inbox sections, the web-link table, the notice-to-query mapping, the outbox handlers
 * and the list of modules that never write to disk.
 *
 * This file is read only for every task except F-APP-15.
 */

/**
 * The ids of master plan section 6. The same string is the capability prefix, the realtime module name, the app
 * module id and the root of every query key of the module.
 */
export type KnownModuleId =
  | 'auth'
  | 'me'
  | 'home'
  | 'feed'
  | 'notification'
  | 'profile'
  | 'wifi'
  | 'freedom_menu'
  | 'exit_pass'
  | 'gate_pass'
  | 'trip'
  | 'event'
  | 'activity'
  | 'task'
  | 'buggy'
  | 'calendar'
  | 'hk'
  | 'audit'
  | 'fsms'
  | 'attendance'
  | 'transport'
  | 'accommodation'
  | 'my_room'
  | 'city_ledger'
  | 'service_charge'
  | 'ta_mentions'
  | 'employee'
  | 'department'
  | 'career'
  | 'survey'
  | 'league'
  | 'feed_settings'
  | 'guest_id'
  | 'settings'
  | 'signin_admin'
  | 'activity_log';

/** A module id: one of the known ids (so an editor can suggest them), or any other lower snake case string. */
export type ModuleId = KnownModuleId | (string & Record<never, never>);

/** A capability key, `<module>.<action>` in lower snake case. `<module>.access` and `<module>.menu` exist for every module. */
export type Capability = `${string}.${string}`;

/**
 * The name of an icon of the design system. The UI task (F-APP-02) narrows this to the names in `src/ui/Icon`; until
 * then any string is accepted, so a manifest written now keeps compiling when that happens.
 */
export type IconName = string;

/**
 * One change notice, as the realtime library delivers it. It is declared here again, with the same shape as
 * `ChangeNotice` in `src/lib/realtime/types.ts`, so that this file imports nothing from the realtime code; a
 * delivered notice is passed on unchanged.
 */
export interface ChangeNotice {
  module: string;
  entity: string;
  id: number | string | null;
  action: string;
  version: number;
}

/**
 * One row of the Inbox counts answer: a thing that waits on the person (also used for Home's "Needs you"). The five
 * named fields are the row of the server's counter contract; `key` and `count` are read when the server sends them.
 */
export interface InboxRow {
  title: string;
  subtitle: string | null;
  icon: IconName;
  module: string;
  /** The app route the row opens. */
  route: string;
  /** `<module>.<name>`, for example `exit_pass.pending`. */
  key?: string;
  count?: number;
}

/**
 * The answer of `GET /inbox/counts`. `counts` maps `<module>.<name>` to a number; an Inbox section reads its own key
 * from it (and shows 0 when the key is missing). `badge` is the number on the Inbox tab and the app icon.
 */
export interface InboxCounts {
  counts: Record<string, number>;
  badge: number;
  rows: InboxRow[];
}

/** The groups of the launcher, in the order the Apps screen shows them. */
export type ModuleGroup = 'everyday' | 'operations' | 'people' | 'admin';

/** The tabs a module may fill. The Apps tab is built by the shell from the launcher entries. */
export type TabSlot = 'home' | 'feed' | 'inbox' | 'me';

export interface ModuleManifest {
  id: ModuleId;
  /** Launcher label. */
  title: string;
  /** From src/ui/Icon. */
  icon: IconName;
  group: ModuleGroup;
  order: number;
  /** Route, for example `/m/exit_pass`. A module with a tab may use that tab's route (`/(tabs)/home`) instead. */
  entry: string;
  /** `<id>.menu`: the launcher shows the module only to a person who holds this key. */
  menuCap: Capability;
  /** Launcher search. */
  keywords?: string[];
  /** Fills one of the four tabs. At most one module per slot. */
  tab?: { slot: TabSlot; component: ComponentType };
  /** A section of the Inbox tab. */
  inbox?: { title: string; cap: Capability; count: (c: InboxCounts) => number; component: ComponentType };
  quickAction?: { key: string; cap: Capability; route: string };
  /** Default true. False means the module's queries are never written to disk (Guest ID, HR data). */
  persist?: boolean;
  /** Which queries a change notice makes stale. Default: `[[id,'list'], [id,'detail',n.id], [id,'counts']]`. */
  onNotice?: (n: ChangeNotice) => QueryKey[];
  /** Web path to app route, so a push or a link that carries a web URL opens the right screen: '/exitpass/:id' to '/m/exit_pass/:id'. */
  links?: { web: string; app: (params: Record<string, string>) => string }[];
  /** Kind of change to handler (master plan section 9.5). */
  outbox?: Record<string, OutboxHandler>;
}

export type { OutboxHandler };
