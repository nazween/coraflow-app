// Writes the app-open chime: assets/sounds/app_open.wav.
//
//   node scripts/make-sounds.mjs                 (writes into assets/sounds)
//   node scripts/make-sounds.mjs --out <folder>  (another folder, used by the test)
//
// The chime is made here from nothing: three soft bell-like notes built from a few sine partials, each with a gentle
// attack and an exponential decay. No recording, sample or outside audio file is used, so there is nothing to license.
// The result is a 44.1 kHz, 16-bit, mono WAV, well under one second, with its loudest sample at about -6 dBFS.
//
// It never touches notification_sound.wav: that file is the push sound the server names and is left alone.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SAMPLE_RATE = 44_100;
/** The loudest sample, as a fraction of full scale: -6 dBFS. */
export const PEAK = 10 ** (-6 / 20);

/**
 * One bell: the partials as [frequency ratio, loudness, decay time in seconds]. The ratios are a little off a whole
 * number on purpose (a struck bell is not perfectly harmonic), and the higher a partial the faster it dies away, which is
 * what makes it sound like a bell and not like an organ.
 */
const BELL = [
  [1.0, 1.0, 0.22],
  [2.0, 0.34, 0.15],
  [2.76, 0.16, 0.1],
  [4.07, 0.07, 0.06],
];

/** The three notes, in Hz and in seconds from the start: E5, A5 and C#6, one after another, each a little longer than the last. */
const NOTES = [
  { hz: 659.25, start: 0.0, gain: 0.8, length: 0.4 },
  { hz: 880.0, start: 0.15, gain: 0.9, length: 0.4 },
  { hz: 1108.73, start: 0.3, gain: 1.0, length: 0.55 },
];

/** Seconds of a rising ramp at the start of a note (a soft attack: no click) and of the fade at the very end of the file. */
const ATTACK = 0.012;
const FINAL_FADE = 0.06;

/** The whole clip: where the last note ends. */
export const DURATION = Math.max(...NOTES.map((note) => note.start + note.length));

/** The samples of the chime as 16-bit integers. */
export function renderAppOpen() {
  const total = Math.ceil(DURATION * SAMPLE_RATE);
  const mix = new Float64Array(total);

  for (const note of NOTES) {
    const first = Math.round(note.start * SAMPLE_RATE);
    const count = Math.min(Math.round(note.length * SAMPLE_RATE), total - first);
    for (let i = 0; i < count; i += 1) {
      const t = i / SAMPLE_RATE;
      // A raised-cosine attack, then the note rings out. The last 25 ms of each note fade to zero so that it ends
      // without a click, even though its slowest partial has not quite died away.
      const attack = t >= ATTACK ? 1 : 0.5 * (1 - Math.cos((Math.PI * t) / ATTACK));
      const tail = note.length - t;
      const release = tail >= 0.025 ? 1 : 0.5 * (1 - Math.cos((Math.PI * Math.max(tail, 0)) / 0.025));
      let value = 0;
      for (const [ratio, loudness, decay] of BELL) {
        value += loudness * Math.exp(-t / decay) * Math.sin(2 * Math.PI * note.hz * ratio * t);
      }
      mix[first + i] += note.gain * attack * release * value;
    }
  }

  // The end of the file fades to silence as well.
  const fade = Math.round(FINAL_FADE * SAMPLE_RATE);
  for (let i = 0; i < fade && i < total; i += 1) {
    mix[total - 1 - i] *= 0.5 * (1 - Math.cos((Math.PI * i) / fade));
  }

  let peak = 0;
  for (const value of mix) peak = Math.max(peak, Math.abs(value));
  const scale = peak === 0 ? 0 : (PEAK * 32767) / peak;

  const samples = new Int16Array(total);
  for (let i = 0; i < total; i += 1) samples[i] = Math.round(mix[i] * scale);
  return samples;
}

/** The bytes of a mono, 16-bit PCM WAV file (a 44-byte header, then the samples, little-endian). */
export function encodeWav(samples, sampleRate = SAMPLE_RATE) {
  const dataBytes = samples.length * 2;
  const buffer = Buffer.alloc(44 + dataBytes);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16); // the size of the fmt chunk
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(1, 22); // mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28); // bytes per second
  buffer.writeUInt16LE(2, 32); // bytes per sample frame
  buffer.writeUInt16LE(16, 34); // bits per sample
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < samples.length; i += 1) buffer.writeInt16LE(samples[i], 44 + i * 2);
  return buffer;
}

/** Writes every generated sound into `outDir` and answers the paths. Today that is one file. */
export function writeSounds(outDir) {
  mkdirSync(outDir, { recursive: true });
  const target = path.join(outDir, 'app_open.wav');
  writeFileSync(target, encodeWav(renderAppOpen()));
  return [target];
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const flag = process.argv.indexOf('--out');
  const outDir =
    flag > -1 && process.argv[flag + 1]
      ? path.resolve(process.argv[flag + 1])
      : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'sounds');
  for (const file of writeSounds(outDir)) console.log(`make-sounds: wrote ${file}`);
}
