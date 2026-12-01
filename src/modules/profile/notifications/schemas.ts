/**
 * The payloads of the personal push settings (portal task Y-BE-01, docs/api/v1/push-preferences.md) and what the app sends back.
 *
 *   GET  /me/push-preferences   {sound, categories: [{key, label, enabled, locked}]}
 *   PUT  /me/push-preferences   {sound?, muted?: [key]}  -> the same answer as GET
 *   POST /me/push-test          -> 202 {devices: n}, or 200 {devices: 0}
 *
 * Answers are parsed tolerantly and every doubt goes the safe way. A category the app does not know is hidden (the server may
 * grow a new group before the app does) and one that is malformed is dropped; a value of the wrong type becomes the default
 * ("on"). Only a body that is not an object at all is an error, and the screen then shows its error state: nothing here throws
 * into a render.
 *
 * Nothing here logs.
 */
import { z } from 'zod';

/** The group that can never be muted: birthdays, announcements, security and system notices. */
export const GENERAL_KEY = 'general';

/** The fixed groups of the server, in its order. A key outside this list is hidden. */
export const CATEGORY_KEYS = [
  'tasks',
  'exit_pass',
  'gate_pass',
  'trips_events',
  'buggy',
  'wifi',
  'housekeeping',
  'city_ledger',
  'accommodation',
  'audit',
  'attendance',
  'feed',
  GENERAL_KEY,
] as const;
export type CategoryKey = (typeof CATEGORY_KEYS)[number];

const KNOWN = new Set<string>(CATEGORY_KEYS);

export function isCategoryKey(value: string): value is CategoryKey {
  return KNOWN.has(value);
}

/** One row as the server sends it. A missing key or label makes the row unusable; the flags fall back to "on" and "not locked". */
const rawCategorySchema = z.object({
  key: z.string().trim().min(1),
  label: z.string().trim().min(1),
  enabled: z.boolean().catch(true),
  locked: z.boolean().catch(false),
});

export const pushPreferencesAnswerSchema = z.object({
  sound: z.boolean().catch(true),
  // The rows are checked one by one in `parsePushPreferences`, so that one bad row does not hide the others.
  categories: z.array(z.unknown()).catch([]),
});

export interface PushCategory {
  key: CategoryKey;
  /** The server's plain label ("Exit passes"). */
  label: string;
  enabled: boolean;
  /** Always on and never sent in `muted` (`general`). */
  locked: boolean;
}

export interface PushPreferences {
  /** The notification sound: on or off. */
  sound: boolean;
  /** The groups the app knows, in the server's order. */
  categories: PushCategory[];
  /**
   * Keys of groups the app does not know that the server holds as muted. They are not shown, but they are sent back in `muted`,
   * because the server replaces its whole list with the one it is given: leaving them out would switch them on again.
   */
  keptMuted: string[];
}

/** Reads the answer of `GET` or `PUT /me/push-preferences`. Throws only when the body is not an object. */
export function parsePushPreferences(raw: unknown): PushPreferences {
  const answer = pushPreferencesAnswerSchema.parse(raw);
  const seen = new Set<string>();
  const categories: PushCategory[] = [];
  const keptMuted: string[] = [];

  for (const item of answer.categories) {
    const row = rawCategorySchema.safeParse(item);
    if (!row.success || seen.has(row.data.key)) continue;
    seen.add(row.data.key);
    const { key, label, enabled, locked } = row.data;
    if (!isCategoryKey(key)) {
      if (!enabled && !locked) keptMuted.push(key);
      continue;
    }
    // `general` is locked by contract, whatever the row says: it can never be switched off from here.
    const isGeneral = key === GENERAL_KEY;
    categories.push({ key, label, enabled: isGeneral ? true : enabled, locked: isGeneral ? true : locked });
  }

  return { sound: answer.sound, categories, keptMuted };
}

/** The groups the person has switched off, in display order, plus the ones the app cannot show but the server holds muted. */
export function mutedKeys(preferences: Pick<PushPreferences, 'categories' | 'keptMuted'>): string[] {
  const shown = preferences.categories.filter((category) => !category.locked && !category.enabled).map((category) => category.key as string);
  return [...shown, ...preferences.keptMuted];
}

/** The body of `PUT /me/push-preferences`: only the parts that changed (the server leaves a part alone when it is not sent). */
export interface PushPreferencesChange {
  sound?: boolean;
  muted?: string[];
}

/** `POST /me/push-test`: how many of the person's phones the push was handed to. */
export const pushTestAnswerSchema = z.object({ devices: z.number().int().min(0).catch(0) }).catch({ devices: 0 });
