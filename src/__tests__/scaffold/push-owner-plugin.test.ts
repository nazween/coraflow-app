import fs from 'node:fs';
import path from 'node:path';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { XML } = require('expo/config-plugins');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const plugin = require('../../../plugins/with-android-push-owner');

const ROOT = path.resolve(__dirname, '../../..');
const RNFB_MANIFEST = path.join(ROOT, 'node_modules/@react-native-firebase/messaging/android/src/main/AndroidManifest.xml');
const EXPO_MANIFEST = path.join(ROOT, 'node_modules/expo-notifications/android/src/main/AndroidManifest.xml');
const MESSAGING_EVENT = 'com.google.firebase.MESSAGING_EVENT';

type Attrs = Record<string, string>;
interface Component {
  $: Attrs;
  'intent-filter'?: { $?: Attrs; action?: { $: Attrs }[] }[];
}
interface ParsedManifest {
  manifest: { $: Attrs; application?: { $: Attrs; service?: Component[]; receiver?: Component[]; activity?: Component[] }[] };
}

/** What `expo prebuild` writes for this app before the plugins run: the app's own manifest, no library entries. */
const SAMPLE_MANIFEST = `<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <uses-permission android:name="android.permission.INTERNET"/>
  <application android:name=".MainApplication" android:label="CoraFlow">
    <meta-data android:name="expo.modules.updates.ENABLED" android:value="false"/>
    <activity android:name=".MainActivity" android:exported="true">
      <intent-filter>
        <action android:name="android.intent.action.MAIN"/>
        <category android:name="android.intent.category.LAUNCHER"/>
      </intent-filter>
    </activity>
  </application>
</manifest>`;

async function parse(xml: string): Promise<ParsedManifest> {
  return XML.parseXMLAsync(xml);
}

async function parseFile(file: string): Promise<ParsedManifest> {
  return parse(fs.readFileSync(file, 'utf8'));
}

function handlesMessagingEvent(component: Component): boolean {
  return (component['intent-filter'] ?? []).some((filter) => (filter.action ?? []).some((action) => action.$['android:name'] === MESSAGING_EVENT));
}

/** The intent-filter priority of the MESSAGING_EVENT filter (Android's default is 0). */
function messagingPriority(component: Component): number {
  const filter = (component['intent-filter'] ?? []).find((candidate) => (candidate.action ?? []).some((action) => action.$['android:name'] === MESSAGING_EVENT));
  return Number(filter?.$?.['android:priority'] ?? 0);
}

/** The Firebase messaging SDK declares its own fallback service, at a very low priority. It is a Gradle dependency, so it is modelled here. */
const FIREBASE_SDK_FALLBACK = { name: 'com.google.firebase.messaging.FirebaseMessagingService', priority: -500 };

/** The services of a library manifest with their class names written out in full, the way the Android merger sees them. */
function qualifiedServices(manifest: ParsedManifest, namespace?: string): { name: string; component: Component }[] {
  const pkg = namespace ?? manifest.manifest.$.package;
  return (manifest.manifest.application?.[0]?.service ?? []).map((component) => {
    const raw = component.$['android:name'];
    return { name: raw.startsWith('.') ? `${pkg}${raw}` : raw, component };
  });
}

/**
 * A small model of the one merger rule this plugin depends on: an element in the app manifest with
 * tools:node="remove" deletes the element of the same name from the library manifests. Real merging happens in
 * Gradle; the orchestrator's build checks the APK (scripts/build-android-apk.ps1). This only shows what the
 * installed libraries would leave behind.
 */
function mergedMessagingServices(app: ParsedManifest, libraries: { manifest: ParsedManifest; namespace?: string }[]): { name: string; priority: number }[] {
  const removed = new Set(
    (app.manifest.application?.[0]?.service ?? []).filter((service) => service.$['tools:node'] === 'remove').map((service) => service.$['android:name']),
  );
  const found = [FIREBASE_SDK_FALLBACK];
  for (const library of libraries) {
    for (const { name, component } of qualifiedServices(library.manifest, library.namespace)) {
      if (!removed.has(name) && handlesMessagingEvent(component)) found.push({ name, priority: messagingPriority(component) });
    }
  }
  // Android picks the highest priority: the order of this list is the order of preference.
  return [...found].sort((a, b) => b.priority - a.priority);
}

describe('plugins/with-android-push-owner', () => {
  describe('the two services it is about, read from the installed libraries', () => {
    it('names the React Native Firebase service exactly as that library declares it', async () => {
      const library = await parseFile(RNFB_MANIFEST);
      const services = qualifiedServices(library);
      const declared = services.find((service) => service.name === plugin.REMOVED_SERVICE);
      expect(declared).toBeDefined();
      expect(handlesMessagingEvent(declared!.component)).toBe(true);
      expect(plugin.REMOVED_SERVICE).toBe('io.invertase.firebase.messaging.ReactNativeFirebaseMessagingService');
    });

    it('names the expo-notifications service exactly as that library declares it', async () => {
      const library = await parseFile(EXPO_MANIFEST);
      const services = qualifiedServices(library, 'expo.modules.notifications');
      const declared = services.find((service) => service.name === plugin.KEPT_SERVICE);
      expect(declared).toBeDefined();
      expect(handlesMessagingEvent(declared!.component)).toBe(true);
    });

    it('would make expo-notifications the service Android prefers for MESSAGING_EVENT once the plugin has run', async () => {
      const rnfb = await parseFile(RNFB_MANIFEST);
      const expo = await parseFile(EXPO_MANIFEST);
      const libraries = [{ manifest: rnfb }, { manifest: expo, namespace: 'expo.modules.notifications' }];

      // Without the plugin React Native Firebase's service (priority 0) outranks expo-notifications' (-1): this is the problem.
      const before = await parse(SAMPLE_MANIFEST);
      expect(mergedMessagingServices(before, libraries).map((service) => service.name)).toEqual([
        plugin.REMOVED_SERVICE,
        plugin.KEPT_SERVICE,
        FIREBASE_SDK_FALLBACK.name,
      ]);

      // With it, expo-notifications' service is the first choice and the SDK's own fallback stays behind it.
      const after = plugin.removeReactNativeFirebaseMessagingService(await parse(SAMPLE_MANIFEST));
      expect(mergedMessagingServices(after, libraries).map((service) => service.name)).toEqual([plugin.KEPT_SERVICE, FIREBASE_SDK_FALLBACK.name]);
    });
  });

  describe('removeReactNativeFirebaseMessagingService', () => {
    it('adds one tools:node="remove" service for the React Native Firebase class and declares the tools namespace', async () => {
      const manifest: ParsedManifest = plugin.removeReactNativeFirebaseMessagingService(await parse(SAMPLE_MANIFEST));
      expect(manifest.manifest.$['xmlns:tools']).toBe('http://schemas.android.com/tools');
      expect(manifest.manifest.application?.[0].service).toEqual([
        { $: { 'android:name': 'io.invertase.firebase.messaging.ReactNativeFirebaseMessagingService', 'tools:node': 'remove' } },
      ]);
    });

    it('writes the marker that the Android manifest merger understands', async () => {
      const manifest = plugin.removeReactNativeFirebaseMessagingService(await parse(SAMPLE_MANIFEST));
      const xml: string = XML.format(manifest);
      expect(xml).toContain('xmlns:tools="http://schemas.android.com/tools"');
      expect(xml).toMatch(
        /<service android:name="io\.invertase\.firebase\.messaging\.ReactNativeFirebaseMessagingService" tools:node="remove"\s*\/>/,
      );
    });

    it('removes exactly that service: the receiver, the headless service and the expo-notifications service are not touched', async () => {
      const withNeighbours = await parse(SAMPLE_MANIFEST);
      const application = withNeighbours.manifest.application![0];
      const expoService: Component = { $: { 'android:name': plugin.KEPT_SERVICE, 'android:exported': 'false' } };
      const headless: Component = { $: { 'android:name': 'io.invertase.firebase.messaging.ReactNativeFirebaseMessagingHeadlessService' } };
      const receiver: Component = { $: { 'android:name': 'io.invertase.firebase.messaging.ReactNativeFirebaseMessagingReceiver' } };
      application.service = [expoService, headless];
      application.receiver = [receiver];
      const activitiesBefore = JSON.stringify(application.activity);

      const result: ParsedManifest = plugin.removeReactNativeFirebaseMessagingService(withNeighbours);
      const services = result.manifest.application![0].service!;

      expect(services.filter((service) => service.$['tools:node'] === 'remove').map((service) => service.$['android:name'])).toEqual([
        plugin.REMOVED_SERVICE,
      ]);
      expect(services).toContain(expoService);
      expect(services).toContain(headless);
      expect(expoService.$).not.toHaveProperty('tools:node');
      expect(headless.$).not.toHaveProperty('tools:node');
      expect(result.manifest.application![0].receiver).toEqual([receiver]);
      expect(JSON.stringify(result.manifest.application![0].activity)).toBe(activitiesBefore);
      expect(result.manifest.application![0].$['android:name']).toBe('.MainApplication');
    });

    it('is idempotent: running it again leaves one marker, not two', async () => {
      const once = plugin.removeReactNativeFirebaseMessagingService(await parse(SAMPLE_MANIFEST));
      const twice: ParsedManifest = plugin.removeReactNativeFirebaseMessagingService(once);
      const markers = twice.manifest.application![0].service!.filter((service) => service.$['android:name'] === plugin.REMOVED_SERVICE);
      expect(markers).toHaveLength(1);
      expect(markers[0].$['tools:node']).toBe('remove');
    });

    it('turns an earlier plain declaration of the service into the removal marker', async () => {
      const manifest = await parse(SAMPLE_MANIFEST);
      manifest.manifest.application![0].service = [{ $: { 'android:name': plugin.REMOVED_SERVICE, 'android:exported': 'false' } }];
      const result: ParsedManifest = plugin.removeReactNativeFirebaseMessagingService(manifest);
      expect(result.manifest.application![0].service).toEqual([{ $: { 'android:name': plugin.REMOVED_SERVICE, 'tools:node': 'remove' } }]);
    });

    it('stops with a clear error when the manifest has no application element', () => {
      expect(() => plugin.removeReactNativeFirebaseMessagingService({ manifest: { $: {} } })).toThrow(/MainApplication/);
    });
  });

  describe('the config plugin', () => {
    it('registers an android manifest mod and no iOS mod', () => {
      const config = plugin({ name: 'CoraFlow', slug: 'coraflow' });
      expect(typeof config.mods.android.manifest).toBe('function');
      expect(config.mods.ios).toBeUndefined();
    });

    it('applies the removal to the manifest the mod receives', async () => {
      const config = plugin({ name: 'CoraFlow', slug: 'coraflow' });
      const modResults = await parse(SAMPLE_MANIFEST);
      const result = await config.mods.android.manifest({
        ...config,
        modResults,
        modRequest: { projectRoot: ROOT, platformProjectRoot: path.join(ROOT, 'android'), platform: 'android', modName: 'manifest', introspect: false },
      });
      const services: Component[] = result.modResults.manifest.application[0].service;
      expect(services).toEqual([{ $: { 'android:name': plugin.REMOVED_SERVICE, 'tools:node': 'remove' } }]);
    });
  });
});
