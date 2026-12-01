// CoraFlow 3.0: the single source of app configuration (there is no app.json).
//
// Firebase files are secrets and are never committed. The config reads them only from the paths given in
//   GOOGLE_SERVICES_PLIST  (iOS GoogleService-Info.plist)   fallback: ./GoogleService-Info.plist
//   GOOGLE_SERVICES_JSON   (Android google-services.json)   fallback: ./google-services.json
// and adds the two @react-native-firebase config plugins only when at least one of those files exists
// (the plugins throw during prebuild without their file). Without any file the config still evaluates and a
// warning is printed, so typecheck, tests and the prebuild smoke on a laptop or in CI need no secrets.
//
// Other build-time inputs: IOS_BUILD_NUMBER (default "200"; CI uses 200 + run number), ANDROID_VERSION_CODE
// (default 4).
import fs from 'node:fs';
import path from 'node:path';
import type { ConfigContext, ExpoConfig } from 'expo/config';

const IOS_BUNDLE_ID = 'com.coracoraportal.staff';
const ANDROID_PACKAGE = 'com.coracoramaldives.coraflow';
const PORTAL_HOST = 'portal.coracoraresorts.com';

// Plain-sentence permission strings shown by iOS.
const CAMERA_USAGE =
  'CoraFlow uses the camera to scan QR codes and to take photos that you attach to your requests and reports.';
const PHOTOS_USAGE =
  'CoraFlow reads your photos so that you can choose pictures to attach to your requests and reports.';
const FACE_ID_USAGE = 'CoraFlow uses Face ID so that only you can unlock the app.';

// Brand coral is a fill. Here it only tints the small Android notification icon.
const CORAL = '#F3955F';
const LIGHT_SPLASH = '#FFFFFF';
const DARK_SPLASH = '#0B1418';

type ProjectConfig = ExpoConfig & { newArchEnabled?: boolean };
type PluginEntry = NonNullable<ExpoConfig['plugins']>[number];

/** Absolute path of a Firebase file, or null when nothing usable is configured. */
function resolveFirebaseFile(envValue: string | undefined, fallbackName: string): string | null {
  const candidate = envValue && envValue.trim() !== '' ? envValue.trim() : fallbackName;
  const absolute = path.resolve(process.cwd(), candidate);
  try {
    return fs.statSync(absolute).isFile() ? absolute : null;
  } catch {
    return null;
  }
}

/** Font files in assets/fonts that expo-font can embed in the native projects. */
function listFontFiles(): string[] {
  try {
    return fs
      .readdirSync(path.resolve(process.cwd(), 'assets/fonts'))
      .filter((name) => /\.(ttf|otf)$/i.test(name))
      .sort()
      .map((name) => `./assets/fonts/${name}`);
  } catch {
    return [];
  }
}

function warnOnce(key: string, message: string): void {
  const store = globalThis as unknown as Record<string, boolean | undefined>;
  const flag = `__coraflowWarned_${key}`;
  if (store[flag]) return;
  store[flag] = true;
  console.warn(message);
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export default ({ config }: ConfigContext): ProjectConfig => {
  const iosFirebaseFile = resolveFirebaseFile(process.env.GOOGLE_SERVICES_PLIST, 'GoogleService-Info.plist');
  const androidFirebaseFile = resolveFirebaseFile(process.env.GOOGLE_SERVICES_JSON, 'google-services.json');
  const fonts = listFontFiles();

  const firebasePlugins: PluginEntry[] = [];
  if (iosFirebaseFile || androidFirebaseFile) {
    // React Native Firebase only supplies, refreshes and deletes the FCM token. expo-notifications is the one
    // library that shows notifications and reports taps, so no option here lets Firebase present or handle them.
    firebasePlugins.push('@react-native-firebase/app', '@react-native-firebase/messaging');
    if (!iosFirebaseFile) {
      warnOnce(
        'ios-firebase',
        '[coraflow] GOOGLE_SERVICES_PLIST is not set to an existing file: an iOS prebuild will fail in the Firebase plugin. Set it to the GoogleService-Info.plist path.',
      );
    }
    if (!androidFirebaseFile) {
      warnOnce(
        'android-firebase',
        '[coraflow] GOOGLE_SERVICES_JSON is not set to an existing file: an Android prebuild will fail in the Firebase plugin. Set it to the google-services.json path.',
      );
    }
  } else {
    warnOnce(
      'no-firebase',
      '[coraflow] No Firebase config file found (GOOGLE_SERVICES_PLIST / GOOGLE_SERVICES_JSON): the @react-native-firebase plugins are left out, so this build has no push token support.',
    );
  }

  const plugins: PluginEntry[] = [
    'expo-router',
    [
      'expo-splash-screen',
      {
        image: './assets/splash.png',
        imageWidth: 200,
        resizeMode: 'contain',
        backgroundColor: LIGHT_SPLASH,
        dark: { image: './assets/splash.png', backgroundColor: DARK_SPLASH },
      },
    ],
    'expo-secure-store',
    ['expo-local-authentication', { faceIDPermission: FACE_ID_USAGE }],
    'expo-sqlite',
    ['expo-font', fonts.length > 0 ? { fonts } : {}],
    // The app scans QR codes and takes photos, but never records audio or video.
    [
      'expo-camera',
      { cameraPermission: CAMERA_USAGE, microphonePermission: false, recordAudioAndroid: false },
    ],
    [
      'expo-image-picker',
      { photosPermission: PHOTOS_USAGE, cameraPermission: CAMERA_USAGE, microphonePermission: false },
    ],
    [
      'expo-notifications',
      {
        // Small status-bar icon (white on transparent) and its tint. The default channel is created at runtime.
        icon: './assets/notification-icon.png',
        color: CORAL,
        mode: 'production',
        // The server names the sound "notification_sound". On iOS this puts the file in the app bundle.
        sounds: ['./assets/sounds/notification_sound.wav'],
      },
    ],
    'expo-apple-authentication',
    'expo-web-browser',
    ...firebasePlugins,
    [
      'expo-build-properties',
      {
        ios: {
          // Required by React Native Firebase 27, which takes Firebase from Swift Package Manager: its pod install
          // refuses static linkage ("SPM + static linkage is not supported"). Found on the first CI build (F-CI-02).
          useFrameworks: 'dynamic',
        },
        // buildReactNativeFromSource: true,   // top-level slot: build React Native from source instead of the prebuilt xcframework
      },
    ],
    // Android: copies the notification sound into res/raw. (react-native-passkeys ships no config plugin.)
    './plugins/with-android-notification-sound',
    // Android: removes React Native Firebase's messaging service from the merged manifest, so that expo-notifications'
    // service is the only one that receives push messages (docs/runbooks/android-release.md).
    './plugins/with-android-push-owner',
  ];

  return {
    ...config,
    name: 'CoraFlow',
    slug: 'coraflow',
    version: '3.0.0',
    scheme: 'coraflow',
    orientation: 'portrait',
    icon: './assets/icon.png',
    userInterfaceStyle: 'automatic',
    newArchEnabled: true,
    platforms: ['ios', 'android'],
    ios: {
      ...config.ios,
      bundleIdentifier: IOS_BUNDLE_ID,
      buildNumber: process.env.IOS_BUILD_NUMBER ?? '200',
      // The live store versions run on iPad, and App Store Connect refuses an update that drops a device family
      // (error 90101, found by F-CI-02). Without requireFullScreen Expo also allows every orientation on iPad.
      supportsTablet: true,
      usesAppleSignIn: true,
      associatedDomains: [`webcredentials:${PORTAL_HOST}`, `applinks:${PORTAL_HOST}`],
      ...(iosFirebaseFile ? { googleServicesFile: iosFirebaseFile } : {}),
      entitlements: {
        'aps-environment': 'production',
      },
      infoPlist: {
        ITSAppUsesNonExemptEncryption: false,
        NSCameraUsageDescription: CAMERA_USAGE,
        NSPhotoLibraryUsageDescription: PHOTOS_USAGE,
        NSFaceIDUsageDescription: FACE_ID_USAGE,
      },
      // Required-reason API declarations for the dependencies (avoids the ITMS-91053 warnings on upload).
      privacyManifests: {
        NSPrivacyTracking: false,
        NSPrivacyTrackingDomains: [],
        NSPrivacyAccessedAPITypes: [
          { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryUserDefaults', NSPrivacyAccessedAPITypeReasons: ['CA92.1'] },
          { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryFileTimestamp', NSPrivacyAccessedAPITypeReasons: ['C617.1'] },
          { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategorySystemBootTime', NSPrivacyAccessedAPITypeReasons: ['35F9.1'] },
          { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryDiskSpace', NSPrivacyAccessedAPITypeReasons: ['E174.1'] },
        ],
      },
    },
    android: {
      ...config.android,
      package: ANDROID_PACKAGE,
      versionCode: parsePositiveInt(process.env.ANDROID_VERSION_CODE, 4),
      adaptiveIcon: {
        foregroundImage: './assets/adaptive-icon.png',
        monochromeImage: './assets/adaptive-icon-monochrome.png',
        backgroundColor: '#FFFFFF',
      },
      predictiveBackGestureEnabled: false,
      ...(androidFirebaseFile ? { googleServicesFile: androidFirebaseFile } : {}),
      // Android 13 and later show the notification prompt only for an app whose manifest asks for this permission.
      // expo-notifications' library manifest also declares it; stating it here keeps the app from depending on that.
      permissions: ['android.permission.POST_NOTIFICATIONS'],
      // expo-screen-capture asks for READ_MEDIA_IMAGES only for its screenshot listener, which the app does not use.
      blockedPermissions: [
        'android.permission.SYSTEM_ALERT_WINDOW',
        'android.permission.READ_EXTERNAL_STORAGE',
        'android.permission.WRITE_EXTERNAL_STORAGE',
        'android.permission.READ_MEDIA_IMAGES',
      ],
    },
    plugins,
    experiments: {
      typedRoutes: true,
    },
    // No expo-updates (decision A4).
    extra: {
      ...config.extra,
      apiBase: `https://${PORTAL_HOST}/api/v1`,
      webBase: `https://${PORTAL_HOST}`,
    },
  };
};
