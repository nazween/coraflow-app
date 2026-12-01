import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * Rules of this folder that a reader of the code could break without any behaviour test noticing. They read the
 * source files (not the tests, not the test fakes) with the comments cut out.
 */

const FOLDER = path.resolve(__dirname, '..');

function sources(): { name: string; code: string }[] {
  return fs
    .readdirSync(FOLDER)
    .filter((name) => name.endsWith('.ts'))
    .map((name) => {
      const text = fs.readFileSync(path.join(FOLDER, name), 'utf8');
      const code = text
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .split('\n')
        .map((line) => line.replace(/(^|\s)\/\/.*$/, ''))
        .join('\n');
      return { name, code };
    });
}

describe('source rules', () => {
  it('has the files the plan names', () => {
    const names = sources().map((file) => file.name);
    for (const expected of ['token.ts', 'register.ts', 'channels.ts', 'handlers.ts', 'badge.ts', 'index.ts']) {
      expect(names).toContain(expected);
    }
  });

  it('never installs a React Native Firebase message or tap handler (expo-notifications is the only source of taps)', () => {
    const forbidden = /\b(onMessage|onNotificationOpenedApp|getInitialNotification|setBackgroundMessageHandler|onNotificationOpened)\b/;
    for (const file of sources()) {
      expect({ file: file.name, found: forbidden.test(file.code) }).toEqual({ file: file.name, found: false });
    }
  });

  it('imports the native modules in native.ts only', () => {
    const native = /from '(expo-notifications|@react-native-firebase\/[a-z-]+)'/;
    for (const file of sources()) {
      if (file.name === 'native.ts') continue;
      expect({ file: file.name, found: native.test(file.code) }).toEqual({ file: file.name, found: false });
    }
  });

  it('never logs (a push token must never reach a log)', () => {
    for (const file of sources()) {
      expect({ file: file.name, found: /\bconsole\s*\./.test(file.code) }).toEqual({ file: file.name, found: false });
    }
  });

  it('keeps no queue of sign-out calls', () => {
    for (const file of sources()) {
      expect({ file: file.name, found: /pending(Un|Logout|Delete)|unregisterQueue|retryUnregister/i.test(file.code) }).toEqual({
        file: file.name,
        found: false,
      });
    }
  });
});
