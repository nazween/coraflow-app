/**
 * Android: copies the notification sound into the native project as res/raw/notification_sound.wav.
 *
 * The server names the sound "notification_sound" and the channel "push-notifications-channel" in every push,
 * so the app must ship a raw resource with that exact name. The source is assets/sounds/notification_sound.wav.
 * On iOS the same file reaches the app bundle through the `sounds` option of the expo-notifications plugin
 * (see app.config.ts), so this plugin has nothing to do there. It survives `expo prebuild --clean`.
 */
const fs = require('node:fs');
const path = require('node:path');
const { withDangerousMod } = require('expo/config-plugins');

const DEFAULT_SOURCE = 'assets/sounds/notification_sound.wav';
const RESOURCE_FILE = 'notification_sound.wav';

/**
 * Copies the sound into <platformProjectRoot>/app/src/main/res/raw and returns the written path.
 * Throws a clear error when the source file is missing.
 */
function copyNotificationSound(projectRoot, platformProjectRoot, source = DEFAULT_SOURCE) {
  const sourcePath = path.resolve(projectRoot, source);
  if (!fs.existsSync(sourcePath)) {
    throw new Error(`[with-android-notification-sound] sound file not found: ${sourcePath}`);
  }
  const rawDir = path.join(platformProjectRoot, 'app', 'src', 'main', 'res', 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  const target = path.join(rawDir, RESOURCE_FILE);
  fs.copyFileSync(sourcePath, target);
  return target;
}

/** @type {import('expo/config-plugins').ConfigPlugin<{ source?: string } | void>} */
const withAndroidNotificationSound = (config, props) =>
  withDangerousMod(config, [
    'android',
    (modConfig) => {
      copyNotificationSound(modConfig.modRequest.projectRoot, modConfig.modRequest.platformProjectRoot, props?.source);
      return modConfig;
    },
  ]);

module.exports = withAndroidNotificationSound;
module.exports.copyNotificationSound = copyNotificationSound;
module.exports.RESOURCE_FILE = RESOURCE_FILE;
