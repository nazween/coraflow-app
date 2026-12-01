/**
 * Ports of the app sounds (see README.md in this folder). The chime logic talks to these two small interfaces, so a test passes
 * fakes and no native audio module is needed. The real ones are built in native.ts, the only file that imports expo-audio.
 */

/** One playing sound. */
export interface ChimePlayer {
  play(): void;
  /** Releases the native player. Safe to call twice. */
  remove(): void;
  /** Calls `done` once, when the sound has ended. Answers the function that stops listening. */
  onFinished(done: () => void): () => void;
}

export interface ChimeAudioPort {
  /**
   * Puts the audio session in the mode of a UI sound: not played when the phone is on silent, and mixed with whatever else is
   * playing (music, a call) instead of interrupting it. Rejects when the mode could not be set; the chime is then not played,
   * because a sound that ignores the silent switch is worse than no sound.
   */
  configure(): Promise<void>;
  /** The app-open chime, loaded and ready to play. */
  createPlayer(): Promise<ChimePlayer>;
}

/** The small part of the key-value store the sound settings use. */
export interface SoundStorage {
  get<T>(name: string): Promise<T | null>;
  set(name: string, value: unknown): Promise<void>;
}

export interface ChimeDeps {
  audio: ChimeAudioPort;
  storage: SoundStorage;
}
