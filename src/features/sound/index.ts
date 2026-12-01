/**
 * App sounds (see README.md in this folder).
 *
 *  - `playAppOpenChimeOnce`   the boot gate's call: the app-open chime, at most once per cold start, never throws, never awaited
 *  - `playAppOpenChime`       the same sound now (the preview when the person switches the chime on)
 *  - `useAppOpenChime`        the local "Play a chime when the app opens" switch for the settings screen
 *  - `readAppOpenChime` / `writeAppOpenChime`, `APP_OPEN_CHIME_KEY`   the stored choice (on by default)
 */
export { RELEASE_AFTER_MS, playAppOpenChime, playAppOpenChimeOnce, resetChimeForTests } from './chime';
export type { ChimeResult } from './chime';
export { APP_OPEN_CHIME_KEY, readAppOpenChime, writeAppOpenChime } from './preferences';
export { useAppOpenChime } from './useAppOpenChime';
export type { AppOpenChimeSetting } from './useAppOpenChime';
export type { ChimeAudioPort, ChimeDeps, ChimePlayer, SoundStorage } from './types';
