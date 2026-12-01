import { playAppOpenChime, resetChimeForTests } from '../chime';
import { CHIME_AUDIO_MODE, getNativeChimeDeps } from '../native';

/**
 * The real port against a mocked expo-audio: the audio mode that honours the silent switch, the bundled asset, and the release of
 * the native player.
 */

const mockPlayer = {
  play: jest.fn(),
  remove: jest.fn(),
  listener: null as null | ((status: { didJustFinish: boolean }) => void),
  addListener: jest.fn((_event: string, listener: (status: { didJustFinish: boolean }) => void) => {
    mockPlayer.listener = listener;
    return { remove: jest.fn() };
  }),
};
const mockSetAudioMode = jest.fn(async (_mode: unknown) => undefined);
const mockCreatePlayer = jest.fn((_source: unknown) => mockPlayer);

jest.mock('expo-audio', () => ({
  setAudioModeAsync: (mode: unknown) => mockSetAudioMode(mode),
  createAudioPlayer: (source: unknown) => mockCreatePlayer(source),
}));

beforeEach(() => {
  resetChimeForTests();
  mockPlayer.listener = null;
});

describe('the audio mode', () => {
  it('does not play in silent mode, mixes with other audio, and neither records nor plays in the background', async () => {
    await getNativeChimeDeps().audio.configure();

    expect(mockSetAudioMode).toHaveBeenCalledTimes(1);
    expect(mockSetAudioMode).toHaveBeenCalledWith({
      playsInSilentMode: false,
      interruptionMode: 'mixWithOthers',
      allowsRecording: false,
      shouldPlayInBackground: false,
    });
    expect(CHIME_AUDIO_MODE.playsInSilentMode).toBe(false);
    expect(CHIME_AUDIO_MODE.interruptionMode).toBe('mixWithOthers');
  });

  it('never asks for exclusive audio focus or ducking', () => {
    expect(CHIME_AUDIO_MODE.interruptionMode).not.toBe('doNotMix');
    expect(CHIME_AUDIO_MODE.interruptionMode).not.toBe('duckOthers');
  });
});

describe('the player', () => {
  it('is made from the bundled chime and plays it', async () => {
    const player = await getNativeChimeDeps().audio.createPlayer();
    expect(mockCreatePlayer).toHaveBeenCalledTimes(1);
    // The asset is a Metro asset id (a number) or, under Jest, a module of the file; either way it is not a web address.
    const [source] = mockCreatePlayer.mock.calls[0];
    expect(typeof source === 'string' && /^https?:/.test(source)).toBe(false);

    player.play();
    expect(mockPlayer.play).toHaveBeenCalledTimes(1);
  });

  it('is released once, however many times it is asked', async () => {
    const player = await getNativeChimeDeps().audio.createPlayer();
    player.remove();
    player.remove();
    expect(mockPlayer.remove).toHaveBeenCalledTimes(1);
  });

  it('reports the end of the sound, and only the end', async () => {
    const player = await getNativeChimeDeps().audio.createPlayer();
    const done = jest.fn();
    player.onFinished(done);

    mockPlayer.listener?.({ didJustFinish: false });
    expect(done).not.toHaveBeenCalled();
    mockPlayer.listener?.({ didJustFinish: true });
    expect(done).toHaveBeenCalledTimes(1);
  });
});

describe('the whole chime on the real port', () => {
  it('sets the mode, plays once, and releases the player when it ends', async () => {
    await expect(playAppOpenChime()).resolves.toBe('played');

    expect(mockSetAudioMode).toHaveBeenCalledTimes(1);
    expect(mockPlayer.play).toHaveBeenCalledTimes(1);
    mockPlayer.listener?.({ didJustFinish: true });
    expect(mockPlayer.remove).toHaveBeenCalledTimes(1);
  });

  it('is skipped, with no audio call at all, when the person switched it off', async () => {
    const { kv } = jest.requireActual('@/lib/storage');
    await kv.set('device.sound.appOpenChime', false);

    await expect(playAppOpenChime()).resolves.toBe('off');
    expect(mockSetAudioMode).not.toHaveBeenCalled();
    expect(mockCreatePlayer).not.toHaveBeenCalled();
  });

  it('is swallowed when the audio session is refused', async () => {
    mockSetAudioMode.mockRejectedValueOnce(new Error('session refused'));
    await expect(playAppOpenChime()).resolves.toBe('failed');
    expect(mockPlayer.play).not.toHaveBeenCalled();
  });
});
