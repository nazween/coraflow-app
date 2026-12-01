/**
 * Android: makes expo-notifications the one owner of incoming push messages.
 *
 * Both @react-native-firebase/messaging and expo-notifications declare a Firebase messaging service for the
 * com.google.firebase.MESSAGING_EVENT action. Android hands each message to ONE of them, and which one depends
 * on the intent priorities (React Native Firebase's filter has the default 0, expo-notifications' has -1, and the
 * Firebase SDK's own fallback service has -500), so React Native Firebase wins. That is the wrong one:
 *   - its onMessageReceived is an empty method ("handled in receiver"), so a message that arrives while the app
 *     is open would reach nobody and no banner would show, and
 *   - expo-notifications' ExpoFirebaseMessagingService would then never be called.
 *
 * The app's rule (src/lib/push/README.md) is that expo-notifications presents notifications and reports taps and
 * React Native Firebase only supplies and deletes the FCM token. This plugin makes the manifest say the same:
 * it adds
 *
 *   <service android:name="io.invertase.firebase.messaging.ReactNativeFirebaseMessagingService"
 *            tools:node="remove" />
 *
 * to the app manifest, which tells the Android manifest merger to drop that one service from the merged result.
 * Nothing else of React Native Firebase is removed (its token calls, its receiver and its headless service stay),
 * and nothing of expo-notifications is touched.
 *
 * What this costs: the service is also what delivered the "token refreshed" event to React Native Firebase's
 * onTokenRefresh on Android, so that listener no longer fires there. src/lib/push listens to expo-notifications'
 * addPushTokenListener on Android instead (the same FCM token, from ExpoFirebaseMessagingService.onNewToken) and
 * registers a changed token again; getToken() is also read on every return to the foreground. See
 * docs/runbooks/android-release.md.
 *
 * It survives `expo prebuild --clean`, because it runs inside the prebuild.
 */
const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

/** The service React Native Firebase declares for MESSAGING_EVENT (package + the relative name in its manifest). */
const REMOVED_SERVICE = 'io.invertase.firebase.messaging.ReactNativeFirebaseMessagingService';

/** The service expo-notifications declares for MESSAGING_EVENT. It is the one that stays. */
const KEPT_SERVICE = 'expo.modules.notifications.service.ExpoFirebaseMessagingService';

/**
 * Adds the removal marker for REMOVED_SERVICE to a parsed AndroidManifest (the xml2js object Expo hands to
 * withAndroidManifest) and returns it. Safe to run twice: any earlier entry for the service is replaced, so there
 * is never more than one.
 */
function removeReactNativeFirebaseMessagingService(androidManifest) {
  const manifest = AndroidConfig.Manifest.ensureToolsAvailable(androidManifest);
  const application = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);

  const others = (application.service ?? []).filter((service) => service.$?.['android:name'] !== REMOVED_SERVICE);
  application.service = [...others, { $: { 'android:name': REMOVED_SERVICE, 'tools:node': 'remove' } }];
  return manifest;
}

/** @type {import('expo/config-plugins').ConfigPlugin} */
const withAndroidPushOwner = (config) =>
  withAndroidManifest(config, (modConfig) => {
    modConfig.modResults = removeReactNativeFirebaseMessagingService(modConfig.modResults);
    return modConfig;
  });

module.exports = withAndroidPushOwner;
module.exports.removeReactNativeFirebaseMessagingService = removeReactNativeFirebaseMessagingService;
module.exports.REMOVED_SERVICE = REMOVED_SERVICE;
module.exports.KEPT_SERVICE = KEPT_SERVICE;
