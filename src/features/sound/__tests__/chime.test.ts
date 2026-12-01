import { RELEASE_AFTER_MS, playAppOpenChime, playAppOpenChimeOnce, resetChimeForTests } from '../chime';
import { APP_OPEN_CHIME_KEY } from '../preferences';
import type { ChimeAudioPort, ChimeDeps, ChimePlayer } from '../types';

interface Harness {
  deps: ChimeDeps;
  calls: string[];
  store: Map<string, string>;
  players: { play: jest.Mock; remove: jest.Mock; finish: () => void; stopped: number }[];
  fail: { configure: boolean; createPlayer: boolean; play: boolean; read: boolean };
}

/** Plain fakes for the two ports: every call is recorded in order, and any of them can be told to fail. */
function createHarness(): Harness {
  const calls: string[] = [];
  const store = new Map<string, string>();
  const players: Harness['players'] = [];
  const fail = { configure: false, createPlayer: false, play: false, read: false };

  const audio: ChimeAudioPort = {
    async configure() {
      calls.push('configure');
      if (fail.configure) throw new Error('no audio session');
    },
    async createPlayer(): Promise<ChimePlayer> {
      calls.push('createPlayer');
      if (fail.createPlayer) throw new Error('no native module');
      let listener: (() => void) | null = null;
      const record = {
        play: jest.fn(() => {
          calls.push('play');
          if (fail.play) throw new Error('cannot play');
        }),
        remove: jest.fn(() => {
          calls.push('remove');
        }),
        finish: () => listener?.(),
        stopped: 0,
      };
      players.push(record);
      return {
        play: record.play,
        remove: record.remove,
        onFinished(done) {
          listener = done;
          return () => {
            record.stopped += 1;
            listener = null;
          };
        },
      };
    },
  };

  const deps: ChimeDeps = {
    audio,
    storage: {
      async get<T>(name: string): Promise<T | null> {
        if (fail.read) throw new Error('unreadable');
        const text = store.get(name);
        return text === undefined ? null : (JSON.parse(text) as T);
      },
      async set(name, value) {
        store.set(name, JSON.stringify(value));
      },
    },
  };

  return { deps, calls, store, players, fail };
}

beforeEach(() => {
  resetChimeForTests();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('playAppOpenChimeOnce', () => {
  it('plays the chime on the first call, and answers "already" after that, without touching the audio again', async () => {
    const h = createHarness();

    await expect(playAppOpenChimeOnce(h.deps)).resolves.toBe('played');
    expect(h.calls.filter((call) => call === 'play')).toHaveLength(1);

    await expect(playAppOpenChimeOnce(h.deps)).resolves.toBe('already');
    await expect(playAppOpenChimeOnce(h.deps)).resolves.toBe('already');
    expect(h.calls.filter((call) => call === 'play')).toHaveLength(1);
    expect(h.calls.filter((call) => call === 'configure')).toHaveLength(1);
  });

  it('plays when nothing has been saved: the chime is on by default', async () => {
    const h = createHarness();
    expect(h.store.has(APP_OPEN_CHIME_KEY)).toBe(false);
    await expect(playAppOpenChimeOnce(h.deps)).resolves.toBe('played');
  });

  it('does not play when the person switched it off, and does not open the audio session at all', async () => {
    const h = createHarness();
    h.store.set(APP_OPEN_CHIME_KEY, JSON.stringify(false));

    await expect(playAppOpenChimeOnce(h.deps)).resolves.toBe('off');
    expect(h.calls).toEqual([]);
  });

  it('uses up its turn even when it was off, so switching it on later in the run does not play it at a random moment', async () => {
    const h = createHarness();
    h.store.set(APP_OPEN_CHIME_KEY, JSON.stringify(false));
    await playAppOpenChimeOnce(h.deps);

    h.store.set(APP_OPEN_CHIME_KEY, JSON.stringify(true));
    await expect(playAppOpenChimeOnce(h.deps)).resolves.toBe('already');
    expect(h.calls).toEqual([]);
  });

  it('uses up its turn when the sound failed too: it never retries by itself', async () => {
    const h = createHarness();
    h.fail.createPlayer = true;
    await expect(playAppOpenChimeOnce(h.deps)).resolves.toBe('failed');

    h.fail.createPlayer = false;
    await expect(playAppOpenChimeOnce(h.deps)).resolves.toBe('already');
    expect(h.calls.filter((call) => call === 'play')).toHaveLength(0);
  });

  it('plays again in a new run (a cold start): the state is reset', async () => {
    const h = createHarness();
    await playAppOpenChimeOnce(h.deps);
    resetChimeForTests();
    await expect(playAppOpenChimeOnce(h.deps)).resolves.toBe('played');
  });

  it('answers at once: a call that is not awaited cannot be the thing that holds the first screen back', async () => {
    const h = createHarness();
    const pending = playAppOpenChimeOnce(h.deps);
    // The call itself returned a promise right away; nothing was played synchronously.
    expect(h.calls).toEqual([]);
    await pending;
    expect(h.calls).toContain('play');
  });
});

describe('the audio session', () => {
  it('is set (silent switch honoured, mixed with other audio) before anything is played', async () => {
    const h = createHarness();
    await playAppOpenChime(h.deps);

    expect(h.calls).toEqual(['configure', 'createPlayer', 'play']);
  });

  it('plays nothing when the session cannot be set, because that could ignore the silent switch', async () => {
    const h = createHarness();
    h.fail.configure = true;

    await expect(playAppOpenChime(h.deps)).resolves.toBe('failed');
    expect(h.calls).toEqual(['configure']);
  });
});

describe('errors are swallowed', () => {
  it('when the native module is missing', async () => {
    const h = createHarness();
    h.fail.createPlayer = true;
    await expect(playAppOpenChime(h.deps)).resolves.toBe('failed');
  });

  it('when the player cannot play, and the player is released', async () => {
    const h = createHarness();
    h.fail.play = true;

    await expect(playAppOpenChime(h.deps)).resolves.toBe('failed');
    expect(h.players[0].remove).toHaveBeenCalledTimes(1);
  });

  it('when the saved choice cannot be read: the default (on) applies', async () => {
    const h = createHarness();
    h.fail.read = true;
    await expect(playAppOpenChime(h.deps)).resolves.toBe('played');
  });

  it('when a port throws synchronously or rejects with something odd', async () => {
    const h = createHarness();
    h.deps.audio.configure = () => {
      throw 'not even an error';
    };
    await expect(playAppOpenChime(h.deps)).resolves.toBe('failed');
  });
});

describe('releasing the player', () => {
  it('releases it when playback ends, once, and stops listening', async () => {
    const h = createHarness();
    await playAppOpenChime(h.deps);
    const [player] = h.players;
    expect(player.remove).not.toHaveBeenCalled();

    player.finish();
    player.finish();

    expect(player.remove).toHaveBeenCalledTimes(1);
    expect(player.stopped).toBeGreaterThanOrEqual(1);
  });

  it('releases it after a few seconds when the end is never reported', async () => {
    jest.useFakeTimers();
    const h = createHarness();
    await playAppOpenChime(h.deps);
    const [player] = h.players;
    expect(player.remove).not.toHaveBeenCalled();

    jest.advanceTimersByTime(RELEASE_AFTER_MS + 10);

    expect(player.remove).toHaveBeenCalledTimes(1);
  });

  it('does not release it twice when the end arrives and the timer fires', async () => {
    jest.useFakeTimers();
    const h = createHarness();
    await playAppOpenChime(h.deps);
    const [player] = h.players;

    player.finish();
    jest.advanceTimersByTime(RELEASE_AFTER_MS + 10);

    expect(player.remove).toHaveBeenCalledTimes(1);
  });
});

describe('playAppOpenChime (the preview)', () => {
  it('plays again and again, whatever "once" says, and obeys the switch', async () => {
    const h = createHarness();
    await playAppOpenChimeOnce(h.deps);
    await expect(playAppOpenChime(h.deps)).resolves.toBe('played');
    await expect(playAppOpenChime(h.deps)).resolves.toBe('played');
    expect(h.calls.filter((call) => call === 'play')).toHaveLength(3);

    h.store.set(APP_OPEN_CHIME_KEY, JSON.stringify(false));
    await expect(playAppOpenChime(h.deps)).resolves.toBe('off');
  });
});
