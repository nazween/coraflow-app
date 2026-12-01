import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../../../..');
const SCRIPT = path.join(ROOT, 'scripts/make-sounds.mjs');
const SHIPPED = path.join(ROOT, 'assets/sounds/app_open.wav');
const PUSH_SOUND = path.join(ROOT, 'assets/sounds/notification_sound.wav');

function run(outDir: string): string {
  return execFileSync(process.execPath, [SCRIPT, '--out', outDir], { encoding: 'utf8' });
}

interface Wav {
  riff: string;
  riffSize: number;
  wave: string;
  fmt: string;
  fmtSize: number;
  format: number;
  channels: number;
  sampleRate: number;
  byteRate: number;
  blockAlign: number;
  bits: number;
  data: string;
  dataSize: number;
  samples: Int16Array;
}

/** Reads a WAV header and its 16-bit samples the way a player would. */
function readWav(file: string): Wav {
  const bytes = fs.readFileSync(file);
  const dataSize = bytes.readUInt32LE(40);
  const samples = new Int16Array(dataSize / 2);
  for (let i = 0; i < samples.length; i += 1) samples[i] = bytes.readInt16LE(44 + i * 2);
  return {
    riff: bytes.subarray(0, 4).toString('ascii'),
    riffSize: bytes.readUInt32LE(4),
    wave: bytes.subarray(8, 12).toString('ascii'),
    fmt: bytes.subarray(12, 16).toString('ascii'),
    fmtSize: bytes.readUInt32LE(16),
    format: bytes.readUInt16LE(20),
    channels: bytes.readUInt16LE(22),
    sampleRate: bytes.readUInt32LE(24),
    byteRate: bytes.readUInt32LE(28),
    blockAlign: bytes.readUInt16LE(32),
    bits: bytes.readUInt16LE(34),
    data: bytes.subarray(36, 40).toString('ascii'),
    dataSize,
    samples,
  };
}

describe('scripts/make-sounds.mjs', () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coraflow-sounds-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('writes app_open.wav into the folder it is given, and nothing else', () => {
    const output = run(path.join(dir, 'nested', 'sounds'));

    expect(output).toMatch(/make-sounds: wrote .*app_open\.wav/);
    expect(fs.readdirSync(path.join(dir, 'nested', 'sounds'))).toEqual(['app_open.wav']);
  });

  it('writes a valid WAV header: 44.1 kHz, 16-bit, mono PCM, with sizes that match the file', () => {
    run(dir);
    const file = path.join(dir, 'app_open.wav');
    const wav = readWav(file);
    const size = fs.statSync(file).size;

    expect(wav.riff).toBe('RIFF');
    expect(wav.wave).toBe('WAVE');
    expect(wav.fmt).toBe('fmt ');
    expect(wav.fmtSize).toBe(16);
    expect(wav.format).toBe(1);
    expect(wav.channels).toBe(1);
    expect(wav.sampleRate).toBe(44_100);
    expect(wav.bits).toBe(16);
    expect(wav.blockAlign).toBe(2);
    expect(wav.byteRate).toBe(44_100 * 2);
    expect(wav.data).toBe('data');
    expect(wav.riffSize).toBe(size - 8);
    expect(wav.dataSize).toBe(size - 44);
    expect(wav.dataSize % 2).toBe(0);
  });

  it('is short: under one second, and long enough to hold three notes', () => {
    run(dir);
    const wav = readWav(path.join(dir, 'app_open.wav'));
    const seconds = wav.samples.length / wav.sampleRate;

    expect(seconds).toBeLessThan(1);
    expect(seconds).toBeGreaterThan(0.5);
  });

  it('peaks at about -6 dBFS and is not silent or clipped', () => {
    run(dir);
    const { samples } = readWav(path.join(dir, 'app_open.wav'));
    let peak = 0;
    for (const value of samples) peak = Math.max(peak, Math.abs(value));
    const dbfs = 20 * Math.log10(peak / 32768);

    expect(dbfs).toBeGreaterThan(-6.2);
    expect(dbfs).toBeLessThan(-5.8);
    expect(peak).toBeLessThan(32767);
  });

  it('starts and ends in silence, so it does not click', () => {
    run(dir);
    const { samples } = readWav(path.join(dir, 'app_open.wav'));

    expect(samples[0]).toBe(0);
    expect(Math.abs(samples[samples.length - 1])).toBeLessThanOrEqual(1);
    // Nothing loud in the first or the last millisecond.
    const ms = 44;
    for (let i = 0; i < ms; i += 1) {
      expect(Math.abs(samples[i])).toBeLessThan(2_000);
      expect(Math.abs(samples[samples.length - 1 - i])).toBeLessThan(2_000);
    }
  });

  it('has three notes: the level jumps up three times, and dies away between and after them', () => {
    run(dir);
    const { samples } = readWav(path.join(dir, 'app_open.wav'));
    const window = 220; // 5 ms
    const envelope: number[] = [];
    for (let i = 0; i + window <= samples.length; i += window) {
      let peak = 0;
      for (let j = i; j < i + window; j += 1) peak = Math.max(peak, Math.abs(samples[j]));
      envelope.push(peak);
    }
    // A note begins where the level of a 5 ms window is well above the one before it; a run of such windows is one note.
    let notes = 0;
    let rising = false;
    for (let i = 1; i < envelope.length; i += 1) {
      const up = envelope[i] > envelope[i - 1] * 1.4 && envelope[i] > 3_000;
      if (up && !rising) notes += 1;
      rising = up;
    }
    expect(notes).toBe(3);

    // The last note rings out and fades: the final tenth of the file is much quieter than its loudest part.
    const tail = envelope.slice(-Math.ceil(envelope.length / 10));
    expect(Math.max(...tail)).toBeLessThan(Math.max(...envelope) / 4);
  });

  it('is the same every time (no random numbers), and the shipped file is this output', () => {
    const second = fs.mkdtempSync(path.join(os.tmpdir(), 'coraflow-sounds-'));
    try {
      run(dir);
      run(second);
      const first = fs.readFileSync(path.join(dir, 'app_open.wav'));
      expect(fs.readFileSync(path.join(second, 'app_open.wav')).equals(first)).toBe(true);

      // The file in assets/sounds was written by this script: the same header and, sample for sample, within one step.
      const shipped = readWav(SHIPPED);
      const fresh = readWav(path.join(dir, 'app_open.wav'));
      expect(shipped.sampleRate).toBe(fresh.sampleRate);
      expect(shipped.samples.length).toBe(fresh.samples.length);
      let worst = 0;
      for (let i = 0; i < fresh.samples.length; i += 1) worst = Math.max(worst, Math.abs(fresh.samples[i] - shipped.samples[i]));
      expect(worst).toBeLessThanOrEqual(1);
    } finally {
      fs.rmSync(second, { recursive: true, force: true });
    }
  });

  it('never writes or touches notification_sound.wav, the push sound the server names', () => {
    const before = fs.readFileSync(PUSH_SOUND);
    run(dir);

    expect(fs.existsSync(path.join(dir, 'notification_sound.wav'))).toBe(false);
    expect(fs.readFileSync(PUSH_SOUND).equals(before)).toBe(true);
  });

  it('the shipped chime is a real WAV file next to the push sound', () => {
    const wav = readWav(SHIPPED);
    expect(wav.riff).toBe('RIFF');
    expect(wav.channels).toBe(1);
    expect(wav.sampleRate).toBe(44_100);
    expect(wav.bits).toBe(16);
    expect(fs.existsSync(PUSH_SOUND)).toBe(true);
  });
});
