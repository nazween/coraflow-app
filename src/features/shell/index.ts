/**
 * The app shell's small public surface, for module code. Import what a screen needs from here:
 *
 *   EndShiftButton, EndShiftDock     the "End shift" action of a shared phone
 *   useSettings, getSettings         the portal's app settings (GET /settings/app), cached for 5 minutes
 *   WEB_MODE_USER_AGENT              the web-mode screen's User-Agent (a test pins it)
 *
 * Nothing here reaches the module registry, so a module screen may import this barrel without closing the import cycle that
 * `@/lib/modules/installed` warns about. The providers, the boot gate, the tabs and the launcher are not exported: the route
 * files in `src/app` import them by file.
 */
export { EndShiftButton, EndShiftDock, endShiftMessage } from './EndShiftButton';
export { getSettings, refreshSettings, useSettings } from './useSettings';
export type { SettingsState, SettingsStatus } from './useSettings';
export { useIsOnline } from './network';
export { WEB_MODE_USER_AGENT, buildWebUserAgent } from './webUserAgent';
