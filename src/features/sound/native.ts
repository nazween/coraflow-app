import { kv } from '@/lib/storage';

import type { ChimeAudioPort, ChimeDeps, ChimePlayer } from './types';

/**
 * The real ports: the only file of this folder that imports expo-audio. It is loaded on demand (a `require` inside the
 * functions, which Metro runs when the function is called and not when this file loads), so the native audio module is not
 * touched while the app boots, and a build that lacks it (an older dev client) fails inside a try/catch of the chime and not
 * at start-up.
 *
 * The chime is a bundled asset: `assets/sounds/app_open.wav`, written by `scripts/make-sounds.mjs`.
 */
const APP_OPEN_SOURCE = require('../../../assets/sounds/app_open.wav');

/**
 * The audio mode of a UI sound:
 *  - `playsInSilentMode: false`  the iPhone's silent switch (and Android's silent and vibrate ring modes) is honoured. On iOS this
 *                                makes the session category "ambient", which also mixes with other apps' audio.
 *  - `interruptionMode: 'mixWithOthers'`  music or a call that is playing is not paused or ducked (Android asks for no audio focus).
 *  - no recording, and nothing in the background.
 */
export const CHIME_AUDIO_MODE = {
  playsInSilentMode: false,
  interruptionMode: 'mixWithOthers',
  allowsRecording: false,
  shouldPlayInBackground: false,
} as const;

type ExpoAudio = typeof import('expo-audio');

/** expo-audio, loaded the first time a sound is needed. Throws when the native module is not in this build. */
function loadAudio(): ExpoAudio {
  // A dynamic import() would do the same under Metro, but Jest cannot run one, and this is the file the tests replace.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-audio') as ExpoAudio;
}

function buildAudio(): ChimeAudioPort {
  return {
    async configure() {
      await loadAudio().setAudioModeAsync({ ...CHIME_AUDIO_MODE });
    },
    async createPlayer(): Promise<ChimePlayer> {
      const player = loadAudio().createAudioPlayer(APP_OPEN_SOURCE);
      let removed = false;
      return {
        play: () => player.play(),
        remove() {
          if (removed) return;
          removed = true;
          player.remove();
        },
        onFinished(done) {
          const subscription = player.addListener('playbackStatusUpdate', (status) => {
            if (status.didJustFinish) done();
          });
          return () => subscription.remove();
        },
      };
    },
  };
}

let nativeDeps: ChimeDeps | null = null;

/** The real ports, built on first use. */
export function getNativeChimeDeps(): ChimeDeps {
  if (nativeDeps === null) nativeDeps = { audio: buildAudio(), storage: { get: <T>(name: string) => kv.get<T>(name), set: (name, value) => kv.set(name, value) } };
  return nativeDeps;
}

/** The real ports with any of them replaced (tests). */
export function resolveChimeDeps(overrides?: Partial<ChimeDeps>): ChimeDeps {
  return overrides ? { ...getNativeChimeDeps(), ...overrides } : getNativeChimeDeps();
}
