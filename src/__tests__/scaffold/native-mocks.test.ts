/**
 * Proves that jest.setup.ts covers every native package of plan section 9.1: each one is imported here and must
 * load under Jest with its main exports present, and the stateful and behavioural mocks are spot-checked.
 * (Components that need rendering are checked in native-render.test.tsx.)
 */
/* eslint-disable @typescript-eslint/no-require-imports */
// [package, exports that must exist]
const NATIVE_PACKAGES: [string, string[]][] = [
  ['react-native-gesture-handler', ['GestureHandlerRootView', 'GestureDetector', 'Gesture']],
  ['@shopify/react-native-skia', ['Canvas', 'Group', 'Skia']],
  ['react-native-safe-area-context', ['SafeAreaProvider', 'useSafeAreaInsets']],
  ['react-native-reanimated', ['useSharedValue', 'useAnimatedStyle', 'withTiming']],
  ['react-native-worklets', ['scheduleOnRN', 'scheduleOnUI']],
  ['expo-secure-store', ['getItemAsync', 'setItemAsync', 'deleteItemAsync']],
  ['expo-haptics', ['impactAsync', 'notificationAsync', 'selectionAsync']],
  ['@react-native-async-storage/async-storage', ['default']],
  ['@react-native-community/netinfo', ['default']],
  ['expo-sqlite', ['openDatabaseAsync', 'openDatabaseSync']],
  ['@react-native-firebase/app', ['getApp', 'getApps']],
  ['@react-native-firebase/messaging', ['getMessaging', 'getToken', 'deleteToken', 'onTokenRefresh']],
  ['expo-notifications', ['setNotificationHandler', 'addNotificationResponseReceivedListener', 'setNotificationChannelAsync']],
  ['react-native-webview', ['WebView']],
  ['expo-local-authentication', ['authenticateAsync', 'hasHardwareAsync']],
  ['expo-blur', ['BlurView']],
  ['expo-glass-effect', ['GlassView', 'isLiquidGlassAvailable']],
  ['pusher-js/react-native', ['default']],
  ['react-native-passkeys', ['create', 'get', 'isSupported']],
  ['expo-apple-authentication', ['signInAsync', 'isAvailableAsync']],
  ['expo-web-browser', ['openBrowserAsync', 'openAuthSessionAsync']],
  ['expo-file-system', ['File', 'Directory', 'Paths']],
  ['expo-sharing', ['shareAsync', 'isAvailableAsync']],
  ['expo-image-picker', ['launchImageLibraryAsync', 'launchCameraAsync']],
  ['expo-image-manipulator', ['manipulateAsync', 'SaveFormat']],
  ['expo-document-picker', ['getDocumentAsync']],
  ['expo-camera', ['CameraView', 'useCameraPermissions']],
  ['expo-screen-capture', ['preventScreenCaptureAsync', 'allowScreenCaptureAsync']],
  ['expo-device', ['isDevice', 'osName']],
  ['expo-application', ['nativeApplicationVersion', 'nativeBuildVersion']],
  ['expo-crypto', ['randomUUID', 'digestStringAsync']],
  ['expo-linear-gradient', ['LinearGradient']],
  ['expo-image', ['Image']],
  // Also in plan section 9.1
  ['@shopify/flash-list', ['FlashList']],
  ['expo-splash-screen', ['preventAutoHideAsync', 'hideAsync']],
  ['expo-localization', ['getLocales']],
  // Handled by the jest-expo preset or plain JavaScript; they must still load without extra setup.
  ['react-native-screens', ['enableScreens']],
  ['react-native-svg', ['Svg', 'Path']],
  ['react-native-qrcode-svg', ['default']],
  ['expo-router', ['Stack', 'Link', 'useRouter', 'Redirect']],
  ['expo-linking', ['createURL']],
  ['expo-constants', ['default']],
  ['expo-font', ['useFonts']],
  ['@tanstack/react-query', ['QueryClient', 'QueryClientProvider']],
  ['@tanstack/react-query-persist-client', ['PersistQueryClientProvider']],
  ['@tanstack/query-async-storage-persister', ['createAsyncStoragePersister']],
  ['zustand', ['create']],
  ['react-hook-form', ['useForm', 'Controller']],
  ['zod', ['z']],
  ['@hookform/resolvers/zod', ['zodResolver']],
];

describe('native package mocks', () => {
  it.each(NATIVE_PACKAGES)('%s loads under Jest', (name, expected) => {
    const mod = require(name);
    for (const exportName of expected) {
      expect(mod[exportName] ?? mod.default?.[exportName]).toBeDefined();
    }
  });
});

describe('stateful mocks are emptied between tests', () => {
  it('expo-secure-store keeps values inside a test', async () => {
    const SecureStore = require('expo-secure-store');
    await SecureStore.setItemAsync('k', 'v');
    expect(await SecureStore.getItemAsync('k')).toBe('v');
    await SecureStore.deleteItemAsync('k');
    expect(await SecureStore.getItemAsync('k')).toBeNull();
    await SecureStore.setItemAsync('left-over', 'x');
  });

  it('expo-secure-store starts empty in the next test', async () => {
    const SecureStore = require('expo-secure-store');
    expect(await SecureStore.getItemAsync('left-over')).toBeNull();
  });

  it('async-storage keeps values inside a test', async () => {
    const AsyncStorage = require('@react-native-async-storage/async-storage').default;
    await AsyncStorage.setItem('left-over', 'x');
    expect(await AsyncStorage.getItem('left-over')).toBe('x');
  });

  it('async-storage starts empty in the next test', async () => {
    const AsyncStorage = require('@react-native-async-storage/async-storage').default;
    expect(await AsyncStorage.getItem('left-over')).toBeNull();
  });
});

describe('behaviour of the mocks', () => {
  it('netinfo reports a connected phone', async () => {
    const NetInfo = require('@react-native-community/netinfo').default;
    const state = await NetInfo.fetch();
    expect(state.isConnected).toBe(true);
  });

  it('haptics calls resolve and can be asserted', async () => {
    const Haptics = require('expo-haptics');
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    expect(Haptics.impactAsync).toHaveBeenCalledWith('light');
  });

  it('expo-crypto makes real UUIDs and SHA-256 digests', async () => {
    const Crypto = require('expo-crypto');
    expect(Crypto.randomUUID()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, 'abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('Firebase messaging only supplies a token', async () => {
    const { getMessaging, getToken, deleteToken } = require('@react-native-firebase/messaging');
    const messaging = getMessaging();
    expect(await getToken(messaging)).toBe('mock-fcm-token');
    await deleteToken(messaging);
    expect(deleteToken).toHaveBeenCalledTimes(1);
  });

  it('expo-notifications reports a granted permission and an unsubscribe handle', async () => {
    const Notifications = require('expo-notifications');
    expect((await Notifications.getPermissionsAsync()).granted).toBe(true);
    const subscription = Notifications.addNotificationResponseReceivedListener(jest.fn());
    expect(typeof subscription.remove).toBe('function');
  });

  it('pusher subscribes to a channel and returns it', () => {
    const Pusher = require('pusher-js/react-native').default;
    const pusher = new Pusher('test-key', { cluster: 'mt1' });
    const channel = pusher.subscribe('private-user.1');
    expect(channel.name).toBe('private-user.1');
    expect(pusher.channel('private-user.1')).toBe(channel);
  });

  it('passkeys are reported as unsupported', () => {
    expect(require('react-native-passkeys').isSupported()).toBe(false);
  });

  it('liquid glass is reported as unavailable', () => {
    expect(require('expo-glass-effect').isLiquidGlassAvailable()).toBe(false);
  });

  it('local authentication succeeds by default', async () => {
    expect(await require('expo-local-authentication').authenticateAsync()).toEqual({ success: true });
  });
});
