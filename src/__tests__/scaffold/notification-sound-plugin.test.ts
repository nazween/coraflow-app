import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const plugin = require('../../../plugins/with-android-notification-sound');

const ROOT = path.resolve(__dirname, '../../..');

describe('plugins/with-android-notification-sound', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'coraflow-plugin-'));
  });

  afterEach(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('copies the sound to res/raw under the name the server sends', () => {
    const target = plugin.copyNotificationSound(ROOT, path.join(tmp, 'android'));
    expect(target).toBe(path.join(tmp, 'android', 'app', 'src', 'main', 'res', 'raw', 'notification_sound.wav'));
    expect(fs.readFileSync(target).equals(fs.readFileSync(path.join(ROOT, 'assets/sounds/notification_sound.wav')))).toBe(true);
  });

  it('stops with a clear message when the sound file is missing', () => {
    expect(() => plugin.copyNotificationSound(tmp, path.join(tmp, 'android'))).toThrow(/sound file not found/);
  });

  it('registers an android dangerous mod', () => {
    const config = plugin({ name: 'CoraFlow', slug: 'coraflow' });
    expect(typeof config.mods.android.dangerous).toBe('function');
    expect(config.mods.ios).toBeUndefined();
  });

  it('ships a real WAV file and the notification icon', () => {
    const wav = fs.readFileSync(path.join(ROOT, 'assets/sounds/notification_sound.wav'));
    expect(wav.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(wav.subarray(8, 12).toString('ascii')).toBe('WAVE');
    expect(fs.existsSync(path.join(ROOT, 'assets/notification-icon.png'))).toBe(true);
  });
});
