import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * scripts/build-android-apk.ps1 is the one command that builds the sideload APK. The build itself needs the Android
 * toolchain and many minutes, so it is not run here. These tests read the script for the rules that matter, and run it
 * with -CheckOnly (every check, no build) for the refusals. Every spawn below passes -CheckOnly: a mistake in a
 * check can never start a prebuild or a Gradle run from a test.
 */

const ROOT = path.resolve(__dirname, '../../..');
const SCRIPT = path.join(ROOT, 'scripts/build-android-apk.ps1');
const PREFIX = 'ORG_GRADLE_PROJECT_android.injected.signing.';
const STORE_FILE = `${PREFIX}store.file`;
const STORE_PASSWORD = `${PREFIX}store.password`;
const KEY_ALIAS = `${PREFIX}key.alias`;
const KEY_PASSWORD = `${PREFIX}key.password`;
const JBR = 'C:\\Program Files\\Android\\Android Studio\\jbr';
const KEYTOOL = path.join(JBR, 'bin', 'keytool.exe');
const SDK_BUILD_TOOLS = path.join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk', 'build-tools');

const text = fs.readFileSync(SCRIPT, 'utf8');

describe('scripts/build-android-apk.ps1: what it says', () => {
  it('runs the steps the task names, in the order that makes a clean signed release build', () => {
    const order = [
      "'scripts/gen-modules.mjs'",
      "'expo', 'prebuild', '--platform', 'android', '--clean', '--no-install'",
      'Assert-PrebuildManifest $androidDir',
      "'assembleRelease'",
      "'verify', '--print-certs'",
      'Get-FileHash -Algorithm SHA256',
    ].map((needle) => {
      const at = text.indexOf(needle);
      expect({ needle, found: at >= 0 }).toEqual({ needle, found: true });
      return at;
    });
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('uses the Android Studio JDK, the SDK in the profile, and a Firebase file given by path', () => {
    expect(text).toContain("'C:\\Program Files\\Android\\Android Studio\\jbr'");
    expect(text).toMatch(/Use-Env 'JAVA_HOME' \$StudioJbr/);
    expect(text).toContain("'Android\\Sdk'");
    expect(text).toMatch(/Use-Env 'ANDROID_HOME' \$sdk/);
    expect(text).toMatch(/Get-EnvValue 'GOOGLE_SERVICES_JSON'/);
    expect(text).toContain("'com.coracoramaldives.coraflow'");
  });

  it('names the same four signing variables as the fastlane lane, and nothing else carries a signing value', () => {
    const fastfile = fs.readFileSync(path.join(ROOT, 'fastlane/Fastfile'), 'utf8');
    for (const suffix of ['store.file', 'store.password', 'key.alias', 'key.password']) {
      expect(text).toContain(`\${SigningPrefix}${suffix}`);
      expect(fastfile).toContain(`android.injected.signing.${suffix}`);
    }
    expect(text).toContain("'ORG_GRADLE_PROJECT_android.injected.signing.'");
  });

  it('never prints, stores or writes a signing value', () => {
    const lines = text.split(/\r?\n/);
    const output = lines.filter((line) => /^\s*(Write-(Host|Output|Warning|Verbose|Debug|Error|Information|Ok|Step)|throw)\b/.test(line));
    for (const line of output) {
      // A message may name a variable (it is a fixed string), but never read one.
      expect({ line, reads: /Get-EnvValue|\$env:|\$keyAlias|\$storeFile/i.test(line) }).toEqual({ line, reads: false });
    }
    expect(text).not.toMatch(/\b(Set-Content|Add-Content|Out-File|Tee-Object|Start-Transcript|Export-Clixml|Export-Csv)\b/);
    // The passwords reach keytool through the NAME of their variable, never through a value on a command line.
    expect(text).toContain("'-storepass:env'");
    expect(text).not.toMatch(/-storepass'?,\s*\(?Get-EnvValue/);
    expect(text).not.toMatch(/-P(android|signing)/i);
  });

  it('never uses the debug key and refuses an APK that is not signed with the upload key', () => {
    expect(text).not.toMatch(/assembleDebug|signingConfigs\.debug/);
    expect(text).toContain("'debug.keystore'");
    expect(text).toContain("'androiddebugkey'");
    expect(text).toContain("'Android Debug'");
    expect(text).toMatch(/\$apkDigest -ne \$keystoreDigest/);
  });

  it('checks the finished APK for one push owner and the notification permission', () => {
    expect(text).toContain("'io.invertase.firebase.messaging.ReactNativeFirebaseMessagingService'");
    expect(text).toContain("'expo.modules.notifications.service.ExpoFirebaseMessagingService'");
    expect(text).toContain("'android.permission.POST_NOTIFICATIONS'");
    expect(text).toContain("'com.google.firebase.MESSAGING_EVENT'");
    // The same class names the plugin removes and keeps.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const plugin = require('../../../plugins/with-android-push-owner');
    expect(text).toContain(`'${plugin.REMOVED_SERVICE}'`);
    expect(text).toContain(`'${plugin.KEPT_SERVICE}'`);
  });

  it('writes the APK to dist/CoraFlow-<version>-<versionCode>.apk, and dist/ is ignored by git', () => {
    expect(text).toContain('"CoraFlow-$($identity.VersionName)-$($identity.VersionCode).apk"');
    expect(text).toContain("Join-Path $RepoRoot 'dist'");
    const ignored = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8').split(/\r?\n/);
    expect(ignored).toContain('dist/');
    expect(ignored).toContain('android/');
  });

  it('is plain ASCII, so Windows PowerShell 5.1 reads it the same as PowerShell 7', () => {
    expect(/[^\x00-\x7F]/.test(text)).toBe(false);
  });
});

const powershell = ['pwsh', 'powershell'].find((name) => {
  if (process.platform !== 'win32') return false;
  return spawnSync(name, ['-NoProfile', '-Command', 'exit 0'], { windowsHide: true }).status === 0;
});
const toolchainThere =
  process.platform === 'win32' && powershell !== undefined && fs.existsSync(KEYTOOL) && fs.existsSync(SDK_BUILD_TOOLS);
const describeCheckOnly = toolchainThere ? describe : describe.skip;

describeCheckOnly('scripts/build-android-apk.ps1: -CheckOnly refusals', () => {
  jest.setTimeout(90_000);

  let tmp: string;
  let keystore: string;
  let password: string;
  let firebaseOk: string;
  let firebaseOther: string;

  function run(extra: Record<string, string>, cwd?: string) {
    const env = { ...process.env } as NodeJS.ProcessEnv;
    const hidden = [STORE_FILE, STORE_PASSWORD, KEY_ALIAS, KEY_PASSWORD, 'GOOGLE_SERVICES_JSON', 'ANDROID_VERSION_CODE'].map((name) => name.toLowerCase());
    for (const key of Object.keys(env)) {
      if (hidden.includes(key.toLowerCase())) delete env[key];
    }
    const result = spawnSync(powershell as string, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, '-CheckOnly'], {
      env: { ...env, ...extra } as NodeJS.ProcessEnv,
      cwd,
      encoding: 'utf8',
      windowsHide: true,
    });
    return { status: result.status, output: `${result.stdout}${result.stderr}` };
  }

  function signing(overrides: Record<string, string> = {}): Record<string, string> {
    return { [STORE_FILE]: keystore, [STORE_PASSWORD]: password, [KEY_ALIAS]: 'upload', [KEY_PASSWORD]: password, ...overrides };
  }

  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'coraflow-apk-script-'));
    keystore = path.join(tmp, 'upload.p12');
    password = crypto.randomBytes(12).toString('hex');
    const made = spawnSync(
      KEYTOOL,
      ['-genkeypair', '-keystore', keystore, '-storetype', 'PKCS12', '-alias', 'upload', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '30', '-dname', 'CN=Test Upload, O=Test', '-storepass:env', 'TEST_STORE_PASSWORD'],
      { env: { ...process.env, TEST_STORE_PASSWORD: password }, encoding: 'utf8', windowsHide: true },
    );
    if (made.status !== 0) throw new Error(`could not make the throwaway test keystore: ${made.stderr}`);
    firebaseOk = path.join(tmp, 'google-services.json');
    fs.writeFileSync(
      firebaseOk,
      JSON.stringify({
        client: [
          { client_info: { android_client_info: { package_name: 'com.coracoramaldives.coraflow' } } },
          { client_info: { android_client_info: { package_name: 'com.coracoraportal.staff' } } },
        ],
      }),
    );
    firebaseOther = path.join(tmp, 'other-services.json');
    fs.writeFileSync(firebaseOther, JSON.stringify({ client: [{ client_info: { android_client_info: { package_name: 'com.example.other' } } }] }));
  });

  afterAll(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('refuses when no signing variable is set, and names all four', () => {
    const { status, output } = run({});
    expect(status).not.toBe(0);
    for (const name of [STORE_FILE, STORE_PASSWORD, KEY_ALIAS, KEY_PASSWORD]) expect(output).toContain(name);
    expect(output).not.toContain('Checks passed');
  });

  it('refuses when one signing variable is missing, and names only that one', () => {
    const { status, output } = run({ [STORE_FILE]: keystore, [STORE_PASSWORD]: password, [KEY_ALIAS]: 'upload' });
    expect(status).not.toBe(0);
    expect(output).toContain(KEY_PASSWORD);
    for (const name of [STORE_FILE, STORE_PASSWORD, KEY_ALIAS]) expect(output).not.toContain(name);
    expect(output).not.toContain('Checks passed');
  });

  it('refuses the Android debug alias', () => {
    const { status, output } = run({ ...signing({ [KEY_ALIAS]: 'androiddebugkey' }), GOOGLE_SERVICES_JSON: firebaseOk });
    expect(status).not.toBe(0);
    expect(output).toMatch(/debug keystore/i);
  });

  it('refuses without a Firebase file, and with one that has no client for the Android package', () => {
    const missing = run(signing());
    expect(missing.status).not.toBe(0);
    expect(missing.output).toContain('GOOGLE_SERVICES_JSON is not set');

    const other = run({ ...signing(), GOOGLE_SERVICES_JSON: firebaseOther });
    expect(other.status).not.toBe(0);
    expect(other.output).toContain('com.coracoramaldives.coraflow');
  });

  it('refuses a version code below 4', () => {
    const { status, output } = run({ ...signing(), GOOGLE_SERVICES_JSON: firebaseOk, ANDROID_VERSION_CODE: '3' });
    expect(status).not.toBe(0);
    expect(output).toContain('ANDROID_VERSION_CODE');
  });

  it('refuses a version code with a leading zero (the APK would carry a different number)', () => {
    const { status, output } = run({ ...signing(), GOOGLE_SERVICES_JSON: firebaseOk, ANDROID_VERSION_CODE: '07' });
    expect(status).not.toBe(0);
    expect(output).toMatch(/leading zero/);
    expect(output).not.toContain('Checks passed');
  });

  it('reads a relative keystore path from the folder the caller stands in, and keytool opens that same file', () => {
    // The script works from the repo root, so keytool can open the file only if the path was made absolute first.
    const { status, output } = run({ ...signing({ [STORE_FILE]: path.basename(keystore) }), GOOGLE_SERVICES_JSON: firebaseOk }, tmp);
    expect(output).toContain('the upload keystore opens with that alias and store password');
    expect(output).toContain('Checks passed. Nothing was built');
    expect(status).toBe(0);
    expect(output).not.toContain(keystore);
    expect(output).not.toContain(password);
  });

  it('refuses a wrong store password before building anything, and does not print it', () => {
    const wrong = crypto.randomBytes(12).toString('hex');
    const { status, output } = run({ ...signing({ [STORE_PASSWORD]: wrong }), GOOGLE_SERVICES_JSON: firebaseOk });
    expect(status).not.toBe(0);
    expect(output).toMatch(/could not open the upload keystore/);
    expect(output).not.toContain(wrong);
    expect(output).not.toContain(password);
  });

  it('passes every check with a valid setup, builds nothing, and prints no password', () => {
    const { status, output } = run({ ...signing(), GOOGLE_SERVICES_JSON: firebaseOk, ANDROID_VERSION_CODE: '7' });
    expect(output).toContain('Checks passed. Nothing was built');
    expect(status).toBe(0);
    expect(output).not.toMatch(/== 2\./);
    expect(output).not.toContain(password);
    expect(output).not.toContain(keystore);
  });
});
