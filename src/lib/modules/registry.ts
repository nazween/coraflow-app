import type { QueryKey } from '@tanstack/react-query';
import type { ComponentType } from 'react';

import { toCaps, type CapsInput } from './caps';
import type {
  Capability,
  ChangeNotice,
  IconName,
  InboxCounts,
  ModuleGroup,
  ModuleId,
  ModuleManifest,
  OutboxHandler,
  TabSlot,
} from './types';

/**
 * The module registry (master plan section 9.3). `createRegistry(manifests)` checks the manifests once at startup
 * and returns an object whose functions answer every question the shell asks about the installed modules. It holds
 * no state besides the list it was built from, never reads the network, the disk or React, and never mutates a
 * manifest.
 *
 * The shell builds one registry from `@/modules/index.gen` (see `installed.ts`). Tests build their own from fake
 * manifests (see `testing/`).
 */

/** The groups of the launcher, in the order the Apps screen shows them. */
export const GROUP_ORDER: readonly ModuleGroup[] = ['everyday', 'operations', 'people', 'admin'];

/** The heading of each launcher group. */
export const GROUP_TITLES: Readonly<Record<ModuleGroup, string>> = {
  everyday: 'Everyday',
  operations: 'Operations',
  people: 'People',
  admin: 'Admin',
};

/** The four tabs a module may fill. */
export const TAB_SLOTS: readonly TabSlot[] = ['home', 'feed', 'inbox', 'me'];

/** One section of the Inbox tab, ready for the host to draw. */
export interface InboxSection {
  module: ModuleId;
  title: string;
  cap: Capability;
  /** How many things wait in this section. Always a whole number of at least 0, even if the module's function fails. */
  count(counts: InboxCounts): number;
  component: ComponentType;
}

/** A quick action a module offers, with the module's title and icon so a tile can be drawn from it. */
export interface QuickActionEntry {
  key: string;
  cap: Capability;
  route: string;
  module: ModuleId;
  title: string;
  icon: IconName;
}

/** The visible modules of one launcher group. */
export interface ModuleGroupEntry {
  group: ModuleGroup;
  title: string;
  modules: ModuleManifest[];
}

export interface CreateRegistryOptions {
  /**
   * True: a bad manifest throws `ModuleRegistryError` (every problem of every manifest in one error).
   * False: a bad manifest is skipped and a warning is written for it. Default: true in development
   * (`__DEV__`), false in a release build.
   */
  strict?: boolean;
  /** Where warnings go. Default: `console.warn`. */
  warn?: (message: string) => void;
}

export interface Registry {
  /** The accepted manifests in registry order: launcher group, then `order`, then title. Read only. */
  readonly modules: readonly ModuleManifest[];
  /** One line per problem found at startup. Empty in strict mode (which throws instead). */
  readonly issues: readonly string[];
  get(id: string): ModuleManifest | undefined;
  has(id: string): boolean;
  /**
   * The modules whose `<id>.menu` key is granted, in launcher order (group everyday, operations, people, admin;
   * then `order`; then title).
   */
  visibleModules(caps: CapsInput): ModuleManifest[];
  /** The same modules split by group, in group order; a group without a visible module is left out. */
  visibleGroups(caps: CapsInput): ModuleGroupEntry[];
  /** The component of the module that fills the tab, or undefined when no module does. */
  tabComponent(slot: TabSlot): ComponentType | undefined;
  /** The Inbox sections whose capability is granted, in registry order. */
  inboxSections(caps: CapsInput): InboxSection[];
  /** The quick actions whose capability is granted, in registry order. */
  quickActions(caps: CapsInput): QuickActionEntry[];
  /**
   * Maps a web URL (a path such as `/exitpass/42`, or a full portal URL) to an app route through the modules'
   * `links`, or null when no link matches. A fixed path wins over a path with `:params`.
   */
  resolveWebUrl(url: string): string | null;
  /** The query keys a change notice makes stale: the module's `onNotice`, or the default keys. Never throws. */
  noticeKeys(notice: ChangeNotice): QueryKey[];
  /** The outbox handler a module declared for a kind of change, or undefined. */
  outboxHandler(module: string, kind: string): OutboxHandler | undefined;
  /** The ids of the modules with `persist: false`: their queries are never written to disk. */
  noPersistModules(): string[];
}

/** Thrown by `createRegistry` in strict mode. `issues` has one line per problem. */
export class ModuleRegistryError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(`Invalid module manifests:\n${issues.map((issue) => `- ${issue}`).join('\n')}`);
    // Keeps `instanceof` working when classes are compiled down.
    Object.setPrototypeOf(this, ModuleRegistryError.prototype);
    this.name = 'ModuleRegistryError';
    this.issues = issues;
  }
}

/**
 * What a change notice makes stale when the module has no `onNotice`: its lists, the detail of the entity, and its
 * counts. A list-wide notice (`id` null) has no single detail to name, so every detail of the module goes stale.
 */
export function defaultNoticeKeys(notice: ChangeNotice): QueryKey[] {
  const id = notice.module;
  const detail: QueryKey = notice.id === null || notice.id === undefined ? [id, 'detail'] : [id, 'detail', notice.id];
  return [[id, 'list'], detail, [id, 'counts']];
}

// ---------------------------------------------------------------------------------------------------------------
// Validation

const ID_PATTERN = /^[a-z][a-z0-9_]*$/;
/** `<module>.<action>`: a dot with something on both sides and no spaces. */
const CAP_PATTERN = /^[^\s.]+\.\S+$/;

const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';
const isComponent = (value: unknown): boolean =>
  typeof value === 'function' || (typeof value === 'object' && value !== null);
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

function entryIssue(m: Record<string, unknown>, idOk: boolean): string | null {
  const entry = m.entry;
  if (!isText(entry)) return 'entry must be a route such as "/m/<id>"';
  if (!idOk) return null;
  const base = `/m/${String(m.id)}`;
  if (entry === base) return null;
  if (entry.startsWith(base) && '/?#'.includes(entry.charAt(base.length))) return null;
  const tab = isRecord(m.tab) ? m.tab : null;
  if (tab && typeof tab.slot === 'string' && TAB_SLOTS.includes(tab.slot as TabSlot)) {
    if (entry === `/(tabs)/${tab.slot}` || entry === `/${tab.slot}`) return null;
    return `entry "${entry}" must start with "${base}" or be the route of its tab ("/(tabs)/${tab.slot}")`;
  }
  return `entry "${entry}" must start with "${base}"`;
}

/** The problems of one manifest, given the ids and tab slots that earlier manifests already took. */
function manifestIssues(
  value: unknown,
  taken: { ids: Set<string>; slots: Map<string, string> },
): { label: string | null; issues: string[] } {
  if (!isRecord(value)) return { label: null, issues: ['a manifest must be an object'] };
  const m = value;
  const issues: string[] = [];
  const idOk = typeof m.id === 'string' && ID_PATTERN.test(m.id);
  const label = idOk ? `module "${String(m.id)}"` : null;

  if (!idOk) issues.push('id must be lower case letters, digits and underscores, starting with a letter');
  else if (taken.ids.has(String(m.id))) issues.push(`id "${String(m.id)}" is already used by another module`);

  if (!isText(m.title)) issues.push('title must be a non-empty text');
  if (!isText(m.icon)) issues.push('icon must be the name of an icon');
  if (!GROUP_ORDER.includes(m.group as ModuleGroup)) {
    issues.push(`group must be one of ${GROUP_ORDER.join(', ')}`);
  }
  if (typeof m.order !== 'number' || !Number.isFinite(m.order)) issues.push('order must be a finite number');

  const entry = entryIssue(m, idOk);
  if (entry) issues.push(entry);

  if (idOk && m.menuCap !== `${String(m.id)}.menu`) {
    issues.push(`menuCap must be "${String(m.id)}.menu"`);
  } else if (!idOk && !isText(m.menuCap)) {
    issues.push('menuCap must be "<id>.menu"');
  }

  if (m.keywords !== undefined && !(Array.isArray(m.keywords) && m.keywords.every((k) => typeof k === 'string'))) {
    issues.push('keywords must be a list of text');
  }

  if (m.tab !== undefined) {
    const tab = m.tab;
    if (!isRecord(tab) || !TAB_SLOTS.includes(tab.slot as TabSlot) || !isComponent(tab.component)) {
      issues.push(`tab must be {slot: ${TAB_SLOTS.join(' | ')}, component}`);
    } else if (taken.slots.has(String(tab.slot))) {
      issues.push(`tab slot "${String(tab.slot)}" is already used by module "${taken.slots.get(String(tab.slot))}"`);
    }
  }

  if (m.inbox !== undefined) {
    const inbox = m.inbox;
    if (
      !isRecord(inbox) ||
      !isText(inbox.title) ||
      typeof inbox.cap !== 'string' ||
      !CAP_PATTERN.test(inbox.cap) ||
      typeof inbox.count !== 'function' ||
      !isComponent(inbox.component)
    ) {
      issues.push('inbox must be {title, cap: "<module>.<action>", count: function, component}');
    }
  }

  if (m.quickAction !== undefined) {
    const quick = m.quickAction;
    if (
      !isRecord(quick) ||
      !isText(quick.key) ||
      typeof quick.cap !== 'string' ||
      !CAP_PATTERN.test(quick.cap) ||
      typeof quick.route !== 'string' ||
      !quick.route.startsWith('/')
    ) {
      issues.push('quickAction must be {key, cap: "<module>.<action>", route: "/..."}');
    }
  }

  if (m.persist !== undefined && typeof m.persist !== 'boolean') issues.push('persist must be true or false');
  if (m.onNotice !== undefined && typeof m.onNotice !== 'function') issues.push('onNotice must be a function');

  if (m.links !== undefined) {
    const links = m.links;
    if (!Array.isArray(links)) {
      issues.push('links must be a list of {web, app}');
    } else {
      links.forEach((link: unknown, i) => {
        if (!isRecord(link) || typeof link.web !== 'string' || !link.web.startsWith('/') || typeof link.app !== 'function') {
          issues.push(`links[${i}] must be {web: "/path/:param", app: function}`);
        }
      });
    }
  }

  if (m.outbox !== undefined) {
    const outbox = m.outbox;
    if (!isRecord(outbox) || !Object.values(outbox).every(isRecord)) {
      issues.push('outbox must map each kind of change to a handler object');
    }
  }

  return { label, issues };
}

function isDevelopment(): boolean {
  const flag = (globalThis as { __DEV__?: unknown }).__DEV__;
  if (typeof flag === 'boolean') return flag;
  return typeof process === 'undefined' || process.env.NODE_ENV !== 'production';
}

// ---------------------------------------------------------------------------------------------------------------
// Ordering and web-link matching

const GROUP_INDEX: Readonly<Record<string, number>> = Object.fromEntries(GROUP_ORDER.map((g, i) => [g, i]));

function compareText(a: string, b: string): number {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return x < y ? -1 : x > y ? 1 : 0;
}

/** Launcher group, then `order`, then title without regard to case, then id so the result never depends on input order. */
function compareModules(a: ModuleManifest, b: ModuleManifest): number {
  return (
    GROUP_INDEX[a.group] - GROUP_INDEX[b.group] ||
    a.order - b.order ||
    compareText(a.title, b.title) ||
    compareText(a.id, b.id)
  );
}

type Segment = { literal: string } | { param: string };

interface LinkEntry {
  segments: Segment[];
  literals: number;
  app: (params: Record<string, string>) => string;
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

function pathSegments(path: string): string[] {
  return path.split('/').filter((part) => part !== '');
}

function parsePattern(web: string): Segment[] {
  return pathSegments(web).map((part) =>
    part.startsWith(':') && part.length > 1 ? { param: part.slice(1) } : { literal: part.toLowerCase() },
  );
}

/** The path (as segments) and the query parameters of a web URL, or null when it is not a path of the portal. */
function parseWebUrl(url: unknown): { segments: string[]; query: Record<string, string> } | null {
  if (typeof url !== 'string') return null;
  let rest = url.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(rest)) {
    if (!/^https?:\/\//i.test(rest)) return null;
    rest = rest.replace(/^https?:\/\/[^/?#]*/i, '');
  }
  if (!rest.startsWith('/')) return null;
  const hash = rest.indexOf('#');
  if (hash >= 0) rest = rest.slice(0, hash);
  const questionMark = rest.indexOf('?');
  const path = questionMark >= 0 ? rest.slice(0, questionMark) : rest;
  const queryText = questionMark >= 0 ? rest.slice(questionMark + 1) : '';

  // No prototype, so a parameter named like an Object member (constructor, toString) is kept like any other.
  const query: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const pair of queryText.split('&')) {
    if (pair === '') continue;
    const equals = pair.indexOf('=');
    const key = decode((equals >= 0 ? pair.slice(0, equals) : pair).replace(/\+/g, ' '));
    const value = equals >= 0 ? decode(pair.slice(equals + 1).replace(/\+/g, ' ')) : '';
    if (key !== '' && key !== '__proto__' && !Object.prototype.hasOwnProperty.call(query, key)) query[key] = value;
  }
  return { segments: pathSegments(path).map(decode), query };
}

/**
 * A decoded path value that could add or climb path segments, or start a query or fragment, once a link's `app`
 * function puts it into a route (`%2F`, `%5C`, `%3F`, `%23`, `.` or `..`). Such a value never matches a `:param`.
 */
function isUnsafePathValue(value: string): boolean {
  return value === '.' || value === '..' || /[/\\?#]/.test(value);
}

function matchLink(link: LinkEntry, segments: readonly string[]): Record<string, string> | null {
  if (link.segments.length !== segments.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < segments.length; i += 1) {
    const part = link.segments[i];
    if ('literal' in part) {
      if (segments[i].toLowerCase() !== part.literal) return null;
    } else {
      if (isUnsafePathValue(segments[i])) return null;
      if (part.param !== '__proto__') params[part.param] = segments[i];
    }
  }
  return params;
}

// ---------------------------------------------------------------------------------------------------------------

function safeCount(count: (c: InboxCounts) => number): (c: InboxCounts) => number {
  return (c) => {
    try {
      const value = count(c);
      return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
    } catch {
      return 0;
    }
  };
}

/**
 * Checks the manifests and builds the registry. Rules: ids are unique, lower snake case; the entry starts with
 * `/m/<id>` (a module with a tab may use that tab's route, `/(tabs)/<slot>`, instead); `menuCap` is `<id>.menu`; at
 * most one module fills each tab slot; the optional parts have the shape of `ModuleManifest`.
 *
 * A manifest that breaks a rule throws in development (`ModuleRegistryError`, listing every problem of every
 * manifest) and is skipped with a warning in a release build, so one faulty module cannot stop the app from opening.
 * Of two manifests that clash (same id or same tab slot), the first in the list is kept.
 */
export function createRegistry(
  manifests: readonly ModuleManifest[],
  options: CreateRegistryOptions = {},
): Registry {
  const strict = options.strict ?? isDevelopment();
  const warn = options.warn ?? ((message: string) => console.warn(message));

  const accepted: ModuleManifest[] = [];
  const issues: string[] = [];
  const taken = { ids: new Set<string>(), slots: new Map<string, string>() };
  manifests.forEach((manifest, index) => {
    const result = manifestIssues(manifest, taken);
    if (result.issues.length === 0) {
      accepted.push(manifest);
      taken.ids.add(manifest.id);
      if (manifest.tab) taken.slots.set(manifest.tab.slot, manifest.id);
      return;
    }
    const label = result.label ?? `manifest #${index + 1}`;
    issues.push(...result.issues.map((issue) => `${label}: ${issue}`));
    if (!strict) warn(`[modules] Skipped ${label}: ${result.issues.join('; ')}`);
  });
  if (strict && issues.length > 0) throw new ModuleRegistryError(issues);

  const modules = Object.freeze([...accepted].sort(compareModules));
  const byId = new Map(modules.map((m) => [m.id as string, m]));
  const tabs = new Map(modules.filter((m) => m.tab).map((m) => [m.tab!.slot, m.tab!.component]));

  // Longest fixed part first, so '/exitpass/pending' is tried before '/exitpass/:id'; then registry order.
  const links: LinkEntry[] = modules
    .flatMap((m) => (m.links ?? []).map((link) => ({ segments: parsePattern(link.web), app: link.app })))
    .map((link) => ({ ...link, literals: link.segments.filter((part) => 'literal' in part).length }))
    .map((link, seq) => ({ link, seq }))
    .sort((a, b) => b.link.literals - a.link.literals || a.seq - b.seq)
    .map(({ link }) => link);

  return {
    modules,
    issues,
    get: (id) => byId.get(id),
    has: (id) => byId.has(id),

    visibleModules(capsInput) {
      const caps = toCaps(capsInput);
      return modules.filter((m) => caps.can(m.menuCap));
    },

    visibleGroups(capsInput) {
      const caps = toCaps(capsInput);
      const shown = modules.filter((m) => caps.can(m.menuCap));
      return GROUP_ORDER.map((group) => ({
        group,
        title: GROUP_TITLES[group],
        modules: shown.filter((m) => m.group === group),
      })).filter((entry) => entry.modules.length > 0);
    },

    tabComponent: (slot) => tabs.get(slot),

    inboxSections(capsInput) {
      const caps = toCaps(capsInput);
      const sections: InboxSection[] = [];
      for (const m of modules) {
        if (m.inbox && caps.can(m.inbox.cap)) {
          sections.push({
            module: m.id,
            title: m.inbox.title,
            cap: m.inbox.cap,
            count: safeCount(m.inbox.count),
            component: m.inbox.component,
          });
        }
      }
      return sections;
    },

    quickActions(capsInput) {
      const caps = toCaps(capsInput);
      const actions: QuickActionEntry[] = [];
      for (const m of modules) {
        if (m.quickAction && caps.can(m.quickAction.cap)) {
          actions.push({ ...m.quickAction, module: m.id, title: m.title, icon: m.icon });
        }
      }
      return actions;
    },

    resolveWebUrl(url) {
      const parsed = parseWebUrl(url);
      if (!parsed) return null;
      for (const link of links) {
        const pathParams = matchLink(link, parsed.segments);
        if (!pathParams) continue;
        try {
          const route = link.app({ ...parsed.query, ...pathParams });
          if (typeof route === 'string' && route.startsWith('/')) return route;
        } catch (error) {
          warn(`[modules] A web link failed for "${String(url)}": ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      return null;
    },

    noticeKeys(notice) {
      const onNotice = byId.get(notice.module)?.onNotice;
      if (onNotice) {
        try {
          const keys = onNotice(notice);
          if (Array.isArray(keys)) return keys.filter((key) => Array.isArray(key) && key.length > 0);
          warn(`[modules] onNotice of "${notice.module}" did not return a list of query keys`);
        } catch (error) {
          warn(`[modules] onNotice of "${notice.module}" failed: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      return defaultNoticeKeys(notice);
    },

    outboxHandler(module, kind) {
      const handlers = byId.get(module)?.outbox;
      if (!handlers || !Object.prototype.hasOwnProperty.call(handlers, kind)) return undefined;
      return handlers[kind];
    },

    noPersistModules: () =>
      modules
        .filter((m) => m.persist === false)
        .map((m) => m.id as string)
        .sort(),
  };
}
