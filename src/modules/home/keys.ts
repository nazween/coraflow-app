import { keys } from '@/lib/query';

/**
 * Query keys of the Home module (wave A plan 2.5). Every key starts with `home` (master plan section 9.4):
 *
 *   ['home', 'summary']            the Home screen of the person's own layout (GET /home)
 *   ['home', 'summary', profile]   the same screen laid out as another profile ("Viewing as", GET /home?as=profile)
 *
 * The whole-module root `['home', 'summary']` matches every profile by prefix, so one invalidation (or one cache write by
 * the Admin Home task) reaches all of them. A module whose change alters a Home number or row returns that root from its
 * own manifest's `onNotice`.
 */
export const homeKeys = keys('home');

export const HOME_MODULE = 'home';

/** The root of every Home summary entry, whichever profile it was asked for. */
export const HOME_SUMMARY_ROOT = ['home', 'summary'] as const;

/** The Home summary key: with the profile when one was asked for, the bare root when the server picks the person's own. */
export function homeSummaryKey(profile?: string | null) {
  return profile ? homeKeys.custom('summary', profile) : homeKeys.custom('summary');
}

/**
 * The Inbox counts, owned by the Inbox module and read here with a plain query (the Inbox badge on the bell and the
 * check of the "Needs you" rows). One cache entry serves the shell's tab badge, the Inbox screen and Home.
 */
export const INBOX_COUNTS_KEY = ['notification', 'counts'] as const;
