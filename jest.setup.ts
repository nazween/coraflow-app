/**
 * The one place for global native mocks (plan section 9.1 and 11). No later task edits this file: a test that
 * needs a different behaviour overrides a mock with jest.mock() inside its own file, or uses a helper in a
 * folder that task owns.
 *
 * Every native package of plan section 9.1 is covered, each by its documented Jest setup where one exists
 * (gesture handler, Skia, safe-area-context, worklets, async-storage, netinfo; FlashList needs a small variant)
 * and by a small mock otherwise. The mocks behave like a phone that is signed out, online and allows
 * everything; stateful ones (secure store, async storage) are emptied after every test.
 *
 * Not mocked on purpose: react-native-reanimated runs its own JavaScript implementation under Jest on top of
 * the worklets mock; its documented setUpTests() is called below, which registers the toHaveAnimatedStyle and
 * toHaveAnimatedProps matchers for every test. react-native-screens, react-native-svg, expo-font,
 * expo-constants, expo-linking and expo-router are handled by the jest-expo preset.
 *
 * Skia: the official setup is loaded for every test. Skia components render in the default environment; a test
 * that calls Skia's factory functions (Skia.Path.Make(), ...) opts in to real CanvasKit with the docblock
 * described in scripts/jest-environment-skia.js.
 */
/* eslint-disable @typescript-eslint/no-require-imports */
import 'react-native-gesture-handler/jestSetup';
import '@shopify/react-native-skia/jestSetup';

// Stateful mocks register a reset function here; one afterEach runs them all.
type ResetFn = () => void;
const mockResets: ResetFn[] = [];
(globalThis as any).__coraflowRegisterReset = (fn: ResetFn) => {
  mockResets.push(fn);
};
afterEach(async () => {
  // A throttled query-cache write from the test that just finished must not land in the next test.
  const { discardPendingQueryPersists } = require('./src/lib/query/persist') as { discardPendingQueryPersists: () => void };
  discardPendingQueryPersists();
  for (const reset of mockResets) await reset();
});

// ---------------------------------------------------------------------------------------------------------
// Animation, gestures, layout
// ---------------------------------------------------------------------------------------------------------

jest.mock('react-native-worklets', () => require('react-native-worklets/lib/module/mock'));

// Reanimated's documented Jest setup (after the worklets mock, which jest.mock hoists above this line).
require('react-native-reanimated').setUpTests();

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

// FlashList 2: the package's own jestSetup swaps FlashList for an export that does not exist in 2.0.2, so only its
// layout measurement is stubbed here (a fixed 400 x 900 phone-sized parent and 100 x 100 rows).
jest.mock('@shopify/flash-list/dist/recyclerview/utils/measureLayout', () => ({
  ...jest.requireActual('@shopify/flash-list/dist/recyclerview/utils/measureLayout'),
  measureParentSize: jest.fn(() => ({ x: 0, y: 0, width: 400, height: 900 })),
  measureFirstChildLayout: jest.fn(() => ({ x: 0, y: 0, width: 400, height: 900 })),
  measureItemLayout: jest.fn(() => ({ x: 0, y: 0, width: 100, height: 100 })),
}));

// ---------------------------------------------------------------------------------------------------------
// Storage and connectivity
// ---------------------------------------------------------------------------------------------------------

// Both official mocks are plain objects; the packages themselves have a default export and named exports, so the
// mocks are exposed both ways.
jest.mock('@react-native-async-storage/async-storage', () => {
  const mock = require('@react-native-async-storage/async-storage/jest/async-storage-mock');
  (globalThis as any).__coraflowRegisterReset(() => mock.clear());
  return { __esModule: true, ...mock, default: mock };
});

jest.mock('@react-native-community/netinfo', () => {
  const mock = require('@react-native-community/netinfo/jest/netinfo-mock.js');
  return { __esModule: true, ...mock, default: mock };
});

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  (globalThis as any).__coraflowRegisterReset(() => store.clear());
  return {
    AFTER_FIRST_UNLOCK: 0,
    AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
    ALWAYS: 2,
    WHEN_PASSCODE_SET_THIS_DEVICE_ONLY: 3,
    ALWAYS_THIS_DEVICE_ONLY: 4,
    WHEN_UNLOCKED: 5,
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
    isAvailableAsync: jest.fn(async () => true),
    canUseBiometricAuthentication: jest.fn(() => false),
    getItemAsync: jest.fn(async (key: string) => (store.has(key) ? (store.get(key) as string) : null)),
    setItemAsync: jest.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
    deleteItemAsync: jest.fn(async (key: string) => {
      store.delete(key);
    }),
    getItem: jest.fn((key: string) => (store.has(key) ? (store.get(key) as string) : null)),
    setItem: jest.fn((key: string, value: string) => {
      store.set(key, value);
    }),
  };
});

jest.mock('expo-sqlite', () => {
  const makeDb = (): Record<string, any> => {
    const db: Record<string, any> = {
      databasePath: ':memory:',
      execAsync: jest.fn(async () => undefined),
      runAsync: jest.fn(async () => ({ lastInsertRowId: 0, changes: 0 })),
      getAllAsync: jest.fn(async () => []),
      getFirstAsync: jest.fn(async () => null),
      getEachAsync: jest.fn(() => ({
        [Symbol.asyncIterator]: () => ({ next: async () => ({ done: true, value: undefined }) }),
      })),
      withTransactionAsync: jest.fn(async (task: () => Promise<void>) => task()),
      withExclusiveTransactionAsync: jest.fn(async (task: (txn: unknown) => Promise<void>) => task(db)),
      prepareAsync: jest.fn(async () => ({
        executeAsync: jest.fn(async () => ({ getAllAsync: async () => [], resetAsync: async () => {} })),
        finalizeAsync: jest.fn(async () => undefined),
      })),
      isInTransactionAsync: jest.fn(async () => false),
      closeAsync: jest.fn(async () => undefined),
      execSync: jest.fn(),
      runSync: jest.fn(() => ({ lastInsertRowId: 0, changes: 0 })),
      getAllSync: jest.fn(() => []),
      getFirstSync: jest.fn(() => null),
      withTransactionSync: jest.fn((task: () => void) => task()),
      closeSync: jest.fn(),
    };
    return db;
  };
  return {
    openDatabaseAsync: jest.fn(async () => makeDb()),
    openDatabaseSync: jest.fn(() => makeDb()),
    deleteDatabaseAsync: jest.fn(async () => undefined),
    deleteDatabaseSync: jest.fn(),
    SQLiteProvider: ({ children }: { children?: unknown }) => children ?? null,
    useSQLiteContext: jest.fn(() => makeDb()),
  };
});

jest.mock('expo-file-system', () => {
  const join = (...parts: unknown[]) =>
    parts
      .map((part) => (typeof part === 'string' ? part : String((part as { uri?: string })?.uri ?? '')))
      .join('/')
      .replace(/([^:])\/{2,}/g, '$1/');
  class MockFile {
    uri: string;
    exists = false;
    size = 0;
    type = '';
    constructor(...parts: unknown[]) {
      this.uri = join(...parts);
    }
    get name() {
      return this.uri.split('/').pop() ?? '';
    }
    get extension() {
      const dot = this.name.lastIndexOf('.');
      return dot > -1 ? this.name.slice(dot) : '';
    }
    create = jest.fn();
    delete = jest.fn();
    copy = jest.fn();
    move = jest.fn();
    write = jest.fn();
    text = jest.fn(async () => '');
    textSync = jest.fn(() => '');
    base64 = jest.fn(async () => '');
    base64Sync = jest.fn(() => '');
    bytes = jest.fn(async () => new Uint8Array());
    bytesSync = jest.fn(() => new Uint8Array());
    info = jest.fn(() => ({ exists: false }));
    static downloadFileAsync = jest.fn(async (_url: string, destination: unknown) => destination);
  }
  class MockDirectory {
    uri: string;
    exists = false;
    constructor(...parts: unknown[]) {
      this.uri = join(...parts);
    }
    get name() {
      return this.uri.split('/').filter(Boolean).pop() ?? '';
    }
    create = jest.fn();
    delete = jest.fn();
    copy = jest.fn();
    move = jest.fn();
    list = jest.fn(() => []);
    info = jest.fn(() => ({ exists: false }));
  }
  const Paths = {
    document: new MockDirectory('file:///mock/document/'),
    cache: new MockDirectory('file:///mock/cache/'),
    bundle: new MockDirectory('file:///mock/bundle/'),
    join,
  };
  return {
    File: MockFile,
    Directory: MockDirectory,
    Paths,
    FileMode: { ReadOnly: 'r', WriteOnly: 'w', ReadWrite: 'rw' },
    EncodingType: { UTF8: 'utf8', Base64: 'base64' },
    UploadType: { BINARY_CONTENT: 0, MULTIPART: 1 },
    DEFAULT_DEBOUNCE_MS: 200,
  };
});

// ---------------------------------------------------------------------------------------------------------
// Device, identity and security
// ---------------------------------------------------------------------------------------------------------

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(async () => undefined),
  notificationAsync: jest.fn(async () => undefined),
  selectionAsync: jest.fn(async () => undefined),
  performAndroidHapticsAsync: jest.fn(async () => undefined),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy', Soft: 'soft', Rigid: 'rigid' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
  AndroidHaptics: {
    Confirm: 'confirm',
    Reject: 'reject',
    Gesture_Start: 'gesture-start',
    Gesture_End: 'gesture-end',
    Keyboard_Tap: 'keyboard-tap',
    Clock_Tick: 'clock-tick',
    Context_Click: 'context-click',
    Drag_Start: 'drag-start',
    Toggle_On: 'toggle-on',
    Toggle_Off: 'toggle-off',
    Segment_Tick: 'segment-tick',
    Segment_Frequent_Tick: 'segment-frequent-tick',
    Virtual_Key: 'virtual-key',
    Virtual_Key_Release: 'virtual-key-release',
    Long_Press: 'long-press',
    No_Haptics: 'no-haptics',
  },
}));

jest.mock('expo-local-authentication', () => ({
  AuthenticationType: { FINGERPRINT: 1, FACIAL_RECOGNITION: 2, IRIS: 3 },
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
  hasHardwareAsync: jest.fn(async () => true),
  isEnrolledAsync: jest.fn(async () => true),
  supportedAuthenticationTypesAsync: jest.fn(async () => [2]),
  getEnrolledLevelAsync: jest.fn(async () => 2),
  authenticateAsync: jest.fn(async () => ({ success: true })),
  cancelAuthenticate: jest.fn(async () => undefined),
}));

jest.mock('expo-apple-authentication', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    AppleAuthenticationScope: { FULL_NAME: 0, EMAIL: 1 },
    AppleAuthenticationOperation: { IMPLICIT: 0, LOGIN: 1, REFRESH: 2, LOGOUT: 3 },
    AppleAuthenticationCredentialState: { REVOKED: 0, AUTHORIZED: 1, NOT_FOUND: 2, TRANSFERRED: 3 },
    AppleAuthenticationUserDetectionStatus: { UNSUPPORTED: 0, UNKNOWN: 1, LIKELY_REAL: 2 },
    AppleAuthenticationButtonType: { SIGN_IN: 0, CONTINUE: 1, SIGN_UP: 2 },
    AppleAuthenticationButtonStyle: { WHITE: 0, WHITE_OUTLINE: 1, BLACK: 2 },
    isAvailableAsync: jest.fn(async () => true),
    signInAsync: jest.fn(async () => ({
      user: 'mock-apple-user',
      state: null,
      fullName: null,
      email: null,
      realUserStatus: 1,
      identityToken: 'mock-identity-token',
      authorizationCode: 'mock-authorization-code',
    })),
    refreshAsync: jest.fn(async () => ({})),
    signOutAsync: jest.fn(async () => ({})),
    getCredentialStateAsync: jest.fn(async () => 1),
    AppleAuthenticationButton: (props: Record<string, unknown>) =>
      React.createElement(View, { testID: 'mock-apple-button', ...props }),
  };
});

jest.mock('react-native-passkeys', () => ({
  isSupported: jest.fn(() => false),
  isAutoFillAvalilable: jest.fn(() => false),
  create: jest.fn(async () => null),
  get: jest.fn(async () => null),
}));

jest.mock('expo-crypto', () => {
  const nodeCrypto = require('node:crypto');
  const toHex = (buffer: Buffer) => buffer.toString('hex');
  return {
    CryptoDigestAlgorithm: {
      SHA1: 'SHA-1',
      SHA256: 'SHA-256',
      SHA384: 'SHA-384',
      SHA512: 'SHA-512',
      MD2: 'MD2',
      MD4: 'MD4',
      MD5: 'MD5',
    },
    CryptoEncoding: { HEX: 'hex', BASE64: 'base64' },
    randomUUID: jest.fn(() => nodeCrypto.randomUUID()),
    getRandomBytes: jest.fn((size: number) => new Uint8Array(nodeCrypto.randomBytes(size))),
    getRandomBytesAsync: jest.fn(async (size: number) => new Uint8Array(nodeCrypto.randomBytes(size))),
    getRandomValues: jest.fn(<T extends ArrayBufferView>(array: T) => nodeCrypto.webcrypto.getRandomValues(array)),
    digestStringAsync: jest.fn(async (algorithm: string, data: string, options?: { encoding?: string }) => {
      const name = algorithm.replace('-', '').toLowerCase();
      const hash = nodeCrypto.createHash(name).update(data, 'utf8').digest();
      return options?.encoding === 'base64' ? hash.toString('base64') : toHex(hash);
    }),
    digest: jest.fn(async (algorithm: string, data: ArrayBuffer) => {
      const name = algorithm.replace('-', '').toLowerCase();
      const hash = nodeCrypto.createHash(name).update(new Uint8Array(data)).digest();
      return hash.buffer.slice(hash.byteOffset, hash.byteOffset + hash.byteLength);
    }),
  };
});

jest.mock('expo-device', () => ({
  isDevice: true,
  brand: 'MockBrand',
  manufacturer: 'MockManufacturer',
  modelName: 'Mock Phone',
  modelId: 'MockPhone1,1',
  designName: null,
  productName: null,
  deviceYearClass: 2024,
  totalMemory: 8 * 1024 * 1024 * 1024,
  supportedCpuArchitectures: ['arm64'],
  osName: 'iOS',
  osVersion: '26.0',
  osBuildId: 'MOCK1',
  osInternalBuildId: 'MOCK1',
  osBuildFingerprint: null,
  platformApiLevel: null,
  deviceName: 'Mock Phone',
  DeviceType: { UNKNOWN: 0, PHONE: 1, TABLET: 2, DESKTOP: 3, TV: 4 },
  deviceType: 1,
  getDeviceTypeAsync: jest.fn(async () => 1),
  isRootedExperimentalAsync: jest.fn(async () => false),
  getUptimeAsync: jest.fn(async () => 0),
  getMaxMemoryAsync: jest.fn(async () => 0),
  isSideLoadingEnabledAsync: jest.fn(async () => false),
}));

jest.mock('expo-application', () => ({
  applicationName: 'CoraFlow',
  applicationId: 'com.coracoraportal.staff',
  nativeApplicationVersion: '3.0.0',
  nativeBuildVersion: '200',
  androidId: 'mock-android-id',
  getIosIdForVendorAsync: jest.fn(async () => 'mock-vendor-id'),
  getInstallationTimeAsync: jest.fn(async () => new Date(0)),
  getLastUpdateTimeAsync: jest.fn(async () => new Date(0)),
  getIosApplicationReleaseTypeAsync: jest.fn(async () => 0),
  getInstallReferrerAsync: jest.fn(async () => ''),
  ApplicationReleaseType: { UNKNOWN: 0, SIMULATOR: 1, ENTERPRISE: 2, DEVELOPMENT: 3, AD_HOC: 4, APP_STORE: 5 },
}));

jest.mock('expo-screen-capture', () => ({
  preventScreenCaptureAsync: jest.fn(async () => undefined),
  allowScreenCaptureAsync: jest.fn(async () => undefined),
  usePreventScreenCapture: jest.fn(),
  isAvailableAsync: jest.fn(async () => true),
  addScreenshotListener: jest.fn(() => ({ remove: jest.fn() })),
  getPermissionsAsync: jest.fn(async () => ({ status: 'granted', granted: true, canAskAgain: true, expires: 'never' })),
  requestPermissionsAsync: jest.fn(async () => ({ status: 'granted', granted: true, canAskAgain: true, expires: 'never' })),
}));

// ---------------------------------------------------------------------------------------------------------
// Push (expo-notifications presents and reports taps; Firebase only supplies the FCM token)
// ---------------------------------------------------------------------------------------------------------

jest.mock('expo-notifications', () => {
  const granted = { status: 'granted', granted: true, canAskAgain: true, expires: 'never' };
  const subscription = () => ({ remove: jest.fn() });
  return {
    AndroidImportance: { UNKNOWN: 0, UNSPECIFIED: 1, NONE: 2, MIN: 3, LOW: 4, DEFAULT: 5, HIGH: 6, MAX: 7 },
    AndroidNotificationVisibility: { UNKNOWN: 0, PUBLIC: 1, PRIVATE: 2, SECRET: 3 },
    IosAuthorizationStatus: { NOT_DETERMINED: 0, DENIED: 1, AUTHORIZED: 2, PROVISIONAL: 3, EPHEMERAL: 4 },
    DEFAULT_ACTION_IDENTIFIER: 'expo.modules.notifications.actions.DEFAULT',
    setNotificationHandler: jest.fn(),
    getPermissionsAsync: jest.fn(async () => granted),
    requestPermissionsAsync: jest.fn(async () => granted),
    getDevicePushTokenAsync: jest.fn(async () => ({ type: 'ios', data: 'mock-device-token' })),
    getExpoPushTokenAsync: jest.fn(async () => ({ type: 'expo', data: 'ExponentPushToken[mock]' })),
    addNotificationReceivedListener: jest.fn(subscription),
    addNotificationResponseReceivedListener: jest.fn(subscription),
    addNotificationsDroppedListener: jest.fn(subscription),
    addPushTokenListener: jest.fn(subscription),
    removeNotificationSubscription: jest.fn(),
    useLastNotificationResponse: jest.fn(() => undefined),
    getLastNotificationResponse: jest.fn(() => null),
    getLastNotificationResponseAsync: jest.fn(async () => null),
    clearLastNotificationResponse: jest.fn(),
    getBadgeCountAsync: jest.fn(async () => 0),
    setBadgeCountAsync: jest.fn(async () => true),
    getPresentedNotificationsAsync: jest.fn(async () => []),
    dismissNotificationAsync: jest.fn(async () => undefined),
    dismissAllNotificationsAsync: jest.fn(async () => undefined),
    scheduleNotificationAsync: jest.fn(async () => 'mock-notification-id'),
    cancelScheduledNotificationAsync: jest.fn(async () => undefined),
    cancelAllScheduledNotificationsAsync: jest.fn(async () => undefined),
    getAllScheduledNotificationsAsync: jest.fn(async () => []),
    getNotificationChannelsAsync: jest.fn(async () => []),
    getNotificationChannelAsync: jest.fn(async () => null),
    setNotificationChannelAsync: jest.fn(async () => null),
    deleteNotificationChannelAsync: jest.fn(async () => undefined),
    setNotificationCategoryAsync: jest.fn(async () => ({})),
  };
});

jest.mock('@react-native-firebase/app', () => ({
  SDK_VERSION: '0.0.0-mock',
  getApp: jest.fn(() => ({ name: '[DEFAULT]', options: {} })),
  getApps: jest.fn(() => [{ name: '[DEFAULT]', options: {} }]),
  initializeApp: jest.fn(async () => ({ name: '[DEFAULT]', options: {} })),
  deleteApp: jest.fn(async () => undefined),
  setLogLevel: jest.fn(),
  onLog: jest.fn(),
  registerVersion: jest.fn(),
}));

jest.mock('@react-native-firebase/messaging', () => {
  const unsubscribe = () => jest.fn();
  return {
    SDK_VERSION: '0.0.0-mock',
    AuthorizationStatus: { NOT_DETERMINED: -1, DENIED: 0, AUTHORIZED: 1, PROVISIONAL: 2, EPHEMERAL: 3 },
    NotificationAndroidPriority: { PRIORITY_MIN: -2, PRIORITY_LOW: -1, PRIORITY_DEFAULT: 0, PRIORITY_HIGH: 1, PRIORITY_MAX: 2 },
    NotificationAndroidVisibility: { VISIBILITY_SECRET: -1, VISIBILITY_PRIVATE: 0, VISIBILITY_PUBLIC: 1 },
    getMessaging: jest.fn(() => ({ app: { name: '[DEFAULT]' } })),
    getToken: jest.fn(async () => 'mock-fcm-token'),
    deleteToken: jest.fn(async () => undefined),
    register: jest.fn(async () => undefined),
    unregister: jest.fn(async () => undefined),
    onMessage: jest.fn(unsubscribe),
    onNotificationOpenedApp: jest.fn(unsubscribe),
    onTokenRefresh: jest.fn(unsubscribe),
    onRegistered: jest.fn(unsubscribe),
    onUnregistered: jest.fn(unsubscribe),
    onDeletedMessages: jest.fn(unsubscribe),
    onMessageSent: jest.fn(unsubscribe),
    onSendError: jest.fn(unsubscribe),
    requestPermission: jest.fn(async () => 1),
    hasPermission: jest.fn(async () => 1),
    isAutoInitEnabled: jest.fn(() => true),
    setAutoInitEnabled: jest.fn(async () => undefined),
    getInitialNotification: jest.fn(async () => null),
    getDidOpenSettingsForNotification: jest.fn(async () => false),
    getIsHeadless: jest.fn(async () => false),
    registerDeviceForRemoteMessages: jest.fn(async () => undefined),
    isDeviceRegisteredForRemoteMessages: jest.fn(() => true),
    unregisterDeviceForRemoteMessages: jest.fn(async () => undefined),
    getAPNSToken: jest.fn(async () => null),
    setAPNSToken: jest.fn(async () => undefined),
    setBackgroundMessageHandler: jest.fn(),
    setOpenSettingsForNotificationsHandler: jest.fn(),
    sendMessage: jest.fn(async () => undefined),
    subscribeToTopic: jest.fn(async () => undefined),
    unsubscribeFromTopic: jest.fn(async () => undefined),
    isSupported: jest.fn(async () => true),
  };
});

// ---------------------------------------------------------------------------------------------------------
// Realtime
// ---------------------------------------------------------------------------------------------------------

jest.mock('pusher-js/react-native', () => {
  class MockChannel {
    name: string;
    bind = jest.fn();
    unbind = jest.fn();
    unbind_all = jest.fn();
    constructor(name: string) {
      this.name = name;
    }
  }
  class MockPusher {
    static logToConsole = false;
    key: string;
    config: Record<string, unknown>;
    channels = new Map<string, MockChannel>();
    connection = {
      state: 'initialized',
      socket_id: null as string | null,
      bind: jest.fn(),
      unbind: jest.fn(),
    };
    constructor(key: string, config: Record<string, unknown> = {}) {
      this.key = key;
      this.config = config;
    }
    connect = jest.fn();
    disconnect = jest.fn();
    bind = jest.fn();
    unbind = jest.fn();
    subscribe = jest.fn((name: string) => {
      const channel = new MockChannel(name);
      this.channels.set(name, channel);
      return channel;
    });
    unsubscribe = jest.fn((name: string) => {
      this.channels.delete(name);
    });
    channel = jest.fn((name: string) => this.channels.get(name));
  }
  return { __esModule: true, default: MockPusher };
});

// ---------------------------------------------------------------------------------------------------------
// Web, files, camera and media
// ---------------------------------------------------------------------------------------------------------

jest.mock('react-native-webview', () => {
  const React = require('react');
  const { View } = require('react-native');
  const WebView = React.forwardRef((props: Record<string, unknown>, ref: React.Ref<unknown>) => {
    React.useImperativeHandle(ref, () => ({
      reload: jest.fn(),
      goBack: jest.fn(),
      goForward: jest.fn(),
      stopLoading: jest.fn(),
      injectJavaScript: jest.fn(),
      postMessage: jest.fn(),
      requestFocus: jest.fn(),
      clearCache: jest.fn(),
    }));
    return React.createElement(View, { testID: 'mock-webview', ...props });
  });
  WebView.displayName = 'MockWebView';
  return { __esModule: true, default: WebView, WebView };
});

jest.mock('expo-web-browser', () => ({
  WebBrowserResultType: { CANCEL: 'cancel', DISMISS: 'dismiss', OPENED: 'opened', LOCKED: 'locked' },
  WebBrowserPresentationStyle: {
    FULL_SCREEN: 'fullScreen',
    PAGE_SHEET: 'pageSheet',
    FORM_SHEET: 'formSheet',
    CURRENT_CONTEXT: 'currentContext',
    OVER_FULL_SCREEN: 'overFullScreen',
    OVER_CURRENT_CONTEXT: 'overCurrentContext',
    POPOVER: 'popover',
    AUTOMATIC: 'automatic',
  },
  openBrowserAsync: jest.fn(async () => ({ type: 'opened' })),
  openAuthSessionAsync: jest.fn(async () => ({ type: 'cancel' })),
  dismissBrowser: jest.fn(),
  dismissAuthSession: jest.fn(),
  maybeCompleteAuthSession: jest.fn(() => ({ type: 'failed', message: 'Not supported' })),
  warmUpAsync: jest.fn(async () => ({})),
  coolDownAsync: jest.fn(async () => ({})),
  mayInitWithUrlAsync: jest.fn(async () => ({})),
  getCustomTabsSupportingBrowsersAsync: jest.fn(async () => ({ browserPackages: [], servicePackages: [] })),
}));

jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(async () => true),
  shareAsync: jest.fn(async () => undefined),
}));

jest.mock('expo-image-picker', () => {
  const granted = { status: 'granted', granted: true, canAskAgain: true, expires: 'never' };
  const hook = () => [granted, jest.fn(async () => granted), jest.fn(async () => granted)];
  return {
    MediaTypeOptions: { All: 'All', Videos: 'Videos', Images: 'Images' },
    UIImagePickerPresentationStyle: { FULL_SCREEN: 'fullScreen', PAGE_SHEET: 'pageSheet', FORM_SHEET: 'formSheet', OVER_FULL_SCREEN: 'overFullScreen', AUTOMATIC: 'automatic' },
    CameraType: { back: 'back', front: 'front' },
    launchImageLibraryAsync: jest.fn(async () => ({ canceled: true, assets: null })),
    launchCameraAsync: jest.fn(async () => ({ canceled: true, assets: null })),
    getCameraPermissionsAsync: jest.fn(async () => granted),
    requestCameraPermissionsAsync: jest.fn(async () => granted),
    getMediaLibraryPermissionsAsync: jest.fn(async () => granted),
    requestMediaLibraryPermissionsAsync: jest.fn(async () => granted),
    useCameraPermissions: jest.fn(hook),
    useMediaLibraryPermissions: jest.fn(hook),
    getPendingResultAsync: jest.fn(async () => []),
  };
});

jest.mock('expo-image-manipulator', () => {
  const makeContext = (): Record<string, any> => {
    const context: Record<string, any> = {};
    for (const name of ['resize', 'rotate', 'flip', 'crop', 'extent']) context[name] = jest.fn(() => context);
    context.renderAsync = jest.fn(async () => ({
      width: 1,
      height: 1,
      uri: 'file:///mock/manipulated.jpg',
      saveAsync: jest.fn(async () => ({ uri: 'file:///mock/manipulated.jpg', width: 1, height: 1 })),
    }));
    context.reset = jest.fn(() => context);
    return context;
  };
  return {
    SaveFormat: { JPEG: 'jpeg', PNG: 'png', WEBP: 'webp' },
    FlipType: { Vertical: 'vertical', Horizontal: 'horizontal' },
    manipulateAsync: jest.fn(async (uri: string) => ({ uri, width: 1, height: 1 })),
    ImageManipulator: { manipulate: jest.fn(makeContext) },
    useImageManipulator: jest.fn(makeContext),
  };
});

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(async () => ({ canceled: true, assets: null })),
}));

jest.mock('expo-camera', () => {
  const React = require('react');
  const { View } = require('react-native');
  const granted = { status: 'granted', granted: true, canAskAgain: true, expires: 'never' };
  const CameraView = React.forwardRef((props: Record<string, unknown>, ref: React.Ref<unknown>) => {
    React.useImperativeHandle(ref, () => ({
      takePictureAsync: jest.fn(async () => ({ uri: 'file:///mock/photo.jpg', width: 1, height: 1 })),
      pausePreview: jest.fn(async () => undefined),
      resumePreview: jest.fn(async () => undefined),
    }));
    return React.createElement(View, { testID: 'mock-camera', ...props });
  });
  CameraView.displayName = 'MockCameraView';
  CameraView.isAvailableAsync = jest.fn(async () => true);
  return {
    CameraView,
    Camera: {
      requestCameraPermissionsAsync: jest.fn(async () => granted),
      getCameraPermissionsAsync: jest.fn(async () => granted),
    },
    CameraType: { back: 'back', front: 'front' },
    useCameraPermissions: jest.fn(() => [granted, jest.fn(async () => granted), jest.fn(async () => granted)]),
    PermissionStatus: { UNDETERMINED: 'undetermined', GRANTED: 'granted', DENIED: 'denied' },
  };
});

// ---------------------------------------------------------------------------------------------------------
// Visual native views (rendered as plain Views so that tests can find their children)
// ---------------------------------------------------------------------------------------------------------

jest.mock('expo-blur', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    BlurView: (props: Record<string, unknown>) => React.createElement(View, { testID: 'mock-blur', ...props }),
    BlurTargetView: (props: Record<string, unknown>) => React.createElement(View, props),
  };
});

jest.mock('expo-glass-effect', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    GlassView: (props: Record<string, unknown>) => React.createElement(View, { testID: 'mock-glass', ...props }),
    GlassContainer: (props: Record<string, unknown>) => React.createElement(View, props),
    isLiquidGlassAvailable: jest.fn(() => false),
    isGlassEffectAPIAvailable: jest.fn(() => false),
  };
});

jest.mock('expo-linear-gradient', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    LinearGradient: (props: Record<string, unknown>) => React.createElement(View, { testID: 'mock-gradient', ...props }),
  };
});

jest.mock('expo-image', () => {
  const React = require('react');
  const { View } = require('react-native');
  const Image = (props: Record<string, unknown>) => React.createElement(View, { testID: 'mock-image', ...props });
  Image.prefetch = jest.fn(async () => true);
  Image.clearMemoryCache = jest.fn(async () => true);
  Image.clearDiskCache = jest.fn(async () => true);
  return { Image, ImageBackground: Image, useImage: jest.fn(() => null) };
});

// ---------------------------------------------------------------------------------------------------------
// Also in plan section 9.1 and not covered by jest-expo
// ---------------------------------------------------------------------------------------------------------

jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(async () => true),
  hideAsync: jest.fn(async () => undefined),
  setOptions: jest.fn(),
}));

jest.mock('expo-localization', () => {
  const locale = {
    languageTag: 'en-US',
    languageCode: 'en',
    regionCode: 'US',
    currencyCode: 'USD',
    currencySymbol: '$',
    decimalSeparator: '.',
    digitGroupingSeparator: ',',
    textDirection: 'ltr',
    measurementSystem: 'metric',
    temperatureUnit: 'celsius',
  };
  const calendar = { calendar: 'gregory', timeZone: 'Indian/Maldives', uses24hourClock: true, firstWeekday: 1 };
  return {
    getLocales: jest.fn(() => [locale]),
    getCalendars: jest.fn(() => [calendar]),
    useLocales: jest.fn(() => [locale]),
    useCalendars: jest.fn(() => [calendar]),
  };
});
