/**
 * Which brand accent an app wears (owner feedback on build 209: "more Cora Cora colour in the icons").
 *
 * The colours are in `src/ui/theme/color.ts` (`accentColorsFor`). This file decides who gets which, by meaning, so the
 * same app has the same colour in the launcher, in its Recent row, in the search results and on a Home quick action:
 *
 *  - teal   passes, access and safety
 *  - sky    trips, events, activities, calendar and getting around
 *  - coral  people, HR and where staff live
 *  - gold   money and food
 *  - pink   voices and play: the feed, notifications, reviews, the league
 *  - lagoon the working core: home, tasks, housekeeping, settings
 *
 * An app is found by its module id first. A Home quick action only knows its icon (it can be a module's second tile, such
 * as "Pending Approval" of the exit pass), so the icons that tiles use are listed too, and the tests hold the two lists
 * together: every installed manifest's icon is listed under its own module's accent, and so is every icon of the server's
 * quick-action catalogue. Anything unlisted falls back to its launcher group, and then to the lagoon accent: a new
 * module still gets a tile that looks like the rest, and a test says it needs an entry.
 *
 * Pure data and lookups, no React.
 */
import { ACCENT_NAMES, type AccentName } from '@/ui/theme/color';

export type { AccentName };

/** Who wears an accent: its meaning, the module ids, and the icon names tiles use for them. */
export interface AccentMembers {
  meaning: string;
  modules: readonly string[];
  icons: readonly string[];
}

export const ACCENT_MEMBERS: Readonly<Record<AccentName, AccentMembers>> = {
  teal: {
    meaning: 'Passes, access and safety',
    modules: ['exit_pass', 'gate_pass', 'wifi', 'fsms', 'audit', 'guest_id', 'guest_id_devices', 'signin_admin'],
    icons: ['exit', 'door-in', 'gate', 'wifi', 'shield', 'clip', 'idcard', 'tablet', 'key', 'plane', 'clock'],
  },
  sky: {
    meaning: 'Trips, events, activities and getting around',
    modules: ['trip', 'event', 'activity', 'calendar', 'buggy', 'transport'],
    icons: ['map', 'boat', 'ticket', 'sparkle', 'cal', 'buggy'],
  },
  coral: {
    meaning: 'People, HR and where staff live',
    modules: ['profile', 'employee', 'department', 'career', 'attendance', 'accommodation', 'my_room', 'survey'],
    icons: ['me', 'people', 'building', 'briefcase', 'calcheck', 'bed', 'chart'],
  },
  gold: {
    meaning: 'Money and food',
    modules: ['city_ledger', 'service_charge', 'freedom_menu'],
    icons: ['book', 'coins', 'menu'],
  },
  pink: {
    meaning: 'Voices and play',
    modules: ['feed', 'feed_settings', 'notification', 'ta_mentions', 'league'],
    icons: ['feed', 'bell', 'starbubble', 'trophy'],
  },
  lagoon: {
    meaning: 'The working core',
    modules: ['home', 'task', 'hk', 'settings', 'activity_log'],
    icons: ['home', 'tasks', 'hk', 'gear', 'history'],
  },
};

/** The accent of a launcher group, for a module that has no entry of its own. */
export const GROUP_ACCENTS: Readonly<Record<string, AccentName>> = {
  everyday: 'sky',
  operations: 'teal',
  people: 'coral',
  admin: 'lagoon',
};

/** The accent of last resort. */
export const DEFAULT_ACCENT: AccentName = 'lagoon';

function indexBy(pick: (members: AccentMembers) => readonly string[]): ReadonlyMap<string, AccentName> {
  const map = new Map<string, AccentName>();
  for (const name of ACCENT_NAMES) for (const key of pick(ACCENT_MEMBERS[name])) map.set(key, name);
  return map;
}

const BY_MODULE = indexBy((members) => members.modules);
const BY_ICON = indexBy((members) => members.icons);

/** The accent listed for a module id, or undefined when it has none. */
export function accentForModule(moduleId: string): AccentName | undefined {
  return BY_MODULE.get(moduleId);
}

/** The accent listed for an icon name, or undefined when it has none. */
export function accentForIcon(icon: string): AccentName | undefined {
  return BY_ICON.get(icon);
}

export interface AccentSubject {
  /** The module id: the first thing looked up. */
  module?: string;
  /** The icon name: for a tile that does not know its module. */
  icon?: string;
  /** The launcher group: for a module that has no entry of its own. */
  group?: string;
}

/** The accent for an app, never undefined: module, then icon, then launcher group, then the lagoon accent. */
export function resolveAccent({ module, icon, group }: AccentSubject): AccentName {
  return (
    (module !== undefined ? accentForModule(module) : undefined) ??
    (icon !== undefined ? accentForIcon(icon) : undefined) ??
    (group !== undefined && Object.prototype.hasOwnProperty.call(GROUP_ACCENTS, group) ? GROUP_ACCENTS[group] : undefined) ??
    DEFAULT_ACCENT
  );
}
