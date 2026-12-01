/**
 * Whether a link (a push tap, a universal link, a coraflow:// link) may open a native screen at all right now.
 *
 * It may not while the app belongs on the website (settings.mode "web", the emergency rollback) or on the update
 * screen (a 426 was seen, or the installed version is below the minimum). Opening a module screen there would only
 * be bounced back by the navigation gate: in web mode that bounce makes a new web view, and as the web view keeps no
 * cookies the person would be signed out of the website by every notification tap; on the update screen a module
 * screen would flash over the "no way past it" screen. Such a link is dropped, not kept for later.
 *
 * Settings that are not known yet do not block: the gate decides then, and a link kept pending waits for it.
 */
import { env } from '@/env';

import { isUpgradeFlagged } from './upgrade';
import { getSettings } from './useSettings';
import { isBelowMinimum, minimumFor } from './versions';

export function canOpenAppScreens(): boolean {
  const settings = getSettings();
  if (settings?.mode === 'web') return false;
  if (isUpgradeFlagged()) return false;
  return !isBelowMinimum(env.appVersion, minimumFor(settings, env.platform));
}
