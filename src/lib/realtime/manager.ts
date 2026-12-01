import Pusher, { type ChannelAuthorizationHandler, type Options } from 'pusher-js/react-native';

import { createBatcher } from './batcher';
import { CHANGE_EVENT, parseChangeEvent } from './events';
import { authFailureDelayMs, normalisePollSeconds, pollDelayMs, reconnectDelayMs, unit } from './schedule';
import type {
  ChannelAuthorization,
  PulseAnswer,
  Realtime,
  RealtimeConfig,
  RealtimeDeps,
  RealtimeStatus,
  Timers,
} from './types';
import { createVersionTracker } from './versions';

/** A socket attempt that is not subscribed after this long is abandoned and retried with backoff. */
export const CONNECT_TIMEOUT_MS = 25000;
/** A pulse call that has not answered after this long counts as failed (and is aborted). */
export const PULSE_TIMEOUT_MS = 20000;
/** A connection that stayed live this long counts as healthy: the next failure starts the backoff from 1 s. */
export const STABLE_LIVE_MS = 30000;
/**
 * Catch-up pulses that every phone would make at the same moment (the relay is lost, or comes back after a
 * restart) wait a random time up to this long. It is the wide spread of plan section 7: the whole resort leaves
 * through one public IP, so several hundred phones must not call the portal within the same few seconds.
 */
export const CATCH_UP_SPREAD_MS = 30000;
/** The relay's "connection is unauthorised" error code (a pusher:error on the connection). */
const UNAUTHORISED_CODE = 4009;
/** The server caches the pulse for 5 s, so a catch-up pulse right after a fresh one would add nothing. */
export const PULSE_FRESH_MS = 5000;

const defaultTimers: Timers = {
  setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
  now: () => Date.now(),
};

/** One timer that can be armed, replaced and cleared, whatever the injected timers use as a handle. */
function createSlot(timers: Timers) {
  let armed = false;
  let handle: unknown;
  const clear = () => {
    if (!armed) return;
    armed = false;
    timers.clearTimeout(handle);
    handle = undefined;
  };
  return {
    get armed() {
      return armed;
    },
    set(ms: number, callback: () => void) {
      clear();
      armed = true;
      handle = timers.setTimeout(() => {
        armed = false;
        handle = undefined;
        callback();
      }, ms);
    },
    clear,
  };
}

function normaliseConfig(config: RealtimeConfig): RealtimeConfig {
  const port = Number(config.port);
  return {
    versions: config.versions === true,
    socket: config.socket === true,
    scheme: typeof config.scheme === 'string' ? config.scheme : 'https',
    host: typeof config.host === 'string' ? config.host.trim() : '',
    port: Number.isInteger(port) && port > 0 ? port : 443,
    key: typeof config.key === 'string' ? config.key.trim() : '',
    pollSeconds: normalisePollSeconds(config.pollSeconds),
  };
}

type SocketState = 'idle' | 'connecting' | 'live' | 'waiting';

/**
 * The realtime manager (plan section 7). It follows the server's change versions and tells the app which
 * modules changed, through the socket when there is one and through the pulse when there is not.
 *
 * Rules, in one place:
 * - Nothing runs (no timer, no listener, no socket) while `config.versions` is false, before `start()`, without
 *   a signed-in user, or while the app is in the background. The app counts as active when AppState says
 *   `active`; `inactive` (a system sheet over the app) changes nothing, `background` closes everything.
 * - The pulse runs whenever the manager is active and the socket is not live: once at once (start, return to
 *   the foreground, network back), then every poll interval (+/-20 %).
 * - The socket opens only when `config.socket` is also true, and there is exactly one channel,
 *   `private-user.<userId>`. It counts as live once that channel is subscribed. While live there is no polling;
 *   one catch-up pulse, after a random 0-30 s, closes the gap when the last answer was older than 5 s.
 * - Reconnecting is the manager's own job (the library's retry loop is stopped): exponential backoff with jitter
 *   from 1 s to 60 s, and a failed channel authorisation waits at least 30 s. A transport that came up and fell
 *   over before the channel was subscribed counts as a failed attempt too.
 * - When a live socket is lost or switched off, the first pulse comes after a random 0-30 s.
 * - Every accepted notice is delivered once, after its spread window, in a merged list.
 */
export function createRealtime(deps: RealtimeDeps): Realtime {
  const timers = deps.timers ?? defaultTimers;
  const now = () => (timers.now ? timers.now() : Date.now());
  const rawRandom = deps.random ?? Math.random;
  const random = () => unit(rawRandom);
  const report = (error: unknown) => {
    try {
      deps.onError?.(error);
    } catch {
      // The error handler must not break the manager.
    }
  };

  const tracker = createVersionTracker();
  const batcher = createBatcher({
    random,
    timers,
    deliver: (notices) => {
      try {
        deps.onNotices(notices);
      } catch (error) {
        report(error);
      }
    },
  });

  const hasUser = deps.userId !== null && deps.userId !== undefined && String(deps.userId) !== '';
  const channelName = `private-user.${deps.userId}`;
  let cfg = normaliseConfig(deps.config);

  // Lifecycle
  let running = false;
  let attached = false; // the app-state and network listeners are registered (versions on, user known)
  let foreground = false;
  let online = true;
  let epoch = 0; // bumped by stop(): answers from before it are ignored
  let appSubscription: { remove(): void } | null = null;
  let netUnsubscribe: (() => void) | null = null;

  // Status
  let lastStatus: RealtimeStatus = 'off';
  const statusListeners = new Set<(status: RealtimeStatus) => void>();

  // Pulse
  const pulseSlot = createSlot(timers);
  let inflight: { controller: AbortController; timeout: ReturnType<typeof createSlot> } | null = null;
  let pollSecondsFromServer: number | null = null;
  let lastPulseAt = Number.NEGATIVE_INFINITY;

  // Socket
  const reconnectSlot = createSlot(timers);
  const connectSlot = createSlot(timers);
  const catchUpSlot = createSlot(timers);
  let socketState: SocketState = 'idle';
  /** The transport reached "connected" during the current attempt (reset by openSocket). */
  let sawConnected = false;
  let pusher: Pusher | null = null;
  let pusherSignature = '';
  let attempt = 0;
  let liveSince = 0;
  let authBlockedUntil = 0;

  const active = () => running && attached && foreground;
  const wantsPulse = () => active() && socketState !== 'live';
  const socketUsable = () => cfg.socket && cfg.host !== '' && cfg.key !== '';
  const shouldHoldSocket = () => active() && socketUsable();
  const mayOpenSocket = () => shouldHoldSocket() && online;
  const socketSignature = () => `${cfg.host}|${cfg.port}|${cfg.key}`;

  // ---------------------------------------------------------------------------------------------------
  // Status
  // ---------------------------------------------------------------------------------------------------

  function computeStatus(): RealtimeStatus {
    if (!active()) return 'off';
    if (socketState === 'live') return 'live';
    if (socketState === 'connecting') return 'connecting';
    return 'polling';
  }

  function publish(): void {
    const next = computeStatus();
    if (next === lastStatus) return;
    lastStatus = next;
    for (const listener of [...statusListeners]) {
      try {
        listener(next);
      } catch (error) {
        report(error);
      }
    }
  }

  // ---------------------------------------------------------------------------------------------------
  // Pulse
  // ---------------------------------------------------------------------------------------------------

  const pollSeconds = () => pollSecondsFromServer ?? cfg.pollSeconds;

  function schedulePulse(delayMs: number): void {
    pulseSlot.set(delayMs, () => {
      void runPulse(false);
    });
  }

  function ensurePulseTimer(): void {
    if (wantsPulse() && !inflight && !pulseSlot.armed) schedulePulse(pollDelayMs(pollSeconds(), random));
  }

  /** The first pulse after a live socket went away: spread out, so that a relay outage is not a stampede. */
  function pulseSoon(): void {
    if (wantsPulse() && !inflight) schedulePulse(Math.round(random() * CATCH_UP_SPREAD_MS));
  }

  function abortInflight(): void {
    if (!inflight) return;
    const call = inflight;
    inflight = null;
    call.timeout.clear();
    call.controller.abort();
  }

  function applyAnswer(answer: PulseAnswer): void {
    if (!answer || typeof answer !== 'object') return;
    lastPulseAt = now();
    const seconds = Number(answer.poll_seconds);
    if (Number.isFinite(seconds) && seconds > 0) pollSecondsFromServer = normalisePollSeconds(seconds);
    const notices = tracker.applyPulse(answer);
    if (notices.length > 0) batcher.add(notices);
  }

  /** `force` lets the one catch-up pulse run while the socket is live. */
  async function runPulse(force: boolean): Promise<void> {
    if (!active() || inflight || (!force && socketState === 'live')) return;
    pulseSlot.clear();
    const myEpoch = epoch;
    const controller = new AbortController();
    const timeout = createSlot(timers);
    const call = { controller, timeout };
    inflight = call;
    const timedOut = new Promise<never>((_, reject) => {
      timeout.set(PULSE_TIMEOUT_MS, () => {
        controller.abort();
        reject(new Error('The pulse took too long to answer.'));
      });
    });
    try {
      const answer = await Promise.race([deps.fetchPulse(controller.signal), timedOut]);
      if (myEpoch === epoch && attached) applyAnswer(answer);
    } catch {
      // A failed pulse is simply tried again at the next tick.
    } finally {
      timeout.clear();
      if (myEpoch === epoch && inflight === call) {
        inflight = null;
        ensurePulseTimer();
      }
    }
  }

  // ---------------------------------------------------------------------------------------------------
  // Socket
  // ---------------------------------------------------------------------------------------------------

  function onChange(data: unknown): void {
    if (!running) return;
    const accepted = parseChangeEvent(data).filter((notice) => tracker.accept(notice));
    if (accepted.length > 0) batcher.add(accepted);
  }

  /** No pulse answer close enough to the moment the socket went live (the server caches the pulse for 5 s). */
  const needsCatchUp = () => liveSince - lastPulseAt >= PULSE_FRESH_MS;

  function goLive(): void {
    connectSlot.clear();
    socketState = 'live';
    liveSince = now();
    pulseSlot.clear();
    // Changes between the last pulse and the subscription would otherwise be missed until the next change. Every
    // phone goes live at about the same time after a relay restart, so the catch-up is spread over 0-30 s.
    if (needsCatchUp()) {
      catchUpSlot.set(Math.round(random() * CATCH_UP_SPREAD_MS), () => {
        if (socketState === 'live' && needsCatchUp()) void runPulse(true);
      });
    }
    publish();
  }

  /** The socket went away. `authFailure` is true when the channel authorisation failed. */
  function handleDown(authFailure: boolean): void {
    if (socketState !== 'connecting' && socketState !== 'live') return;
    const wasLive = socketState === 'live';
    if (wasLive && now() - liveSince >= STABLE_LIVE_MS) attempt = 0;
    connectSlot.clear();
    catchUpSlot.clear();
    socketState = 'waiting';
    const failed = pusher;
    // Stops the library's own retry loop; the manager owns reconnecting. It is deferred because the library may be
    // in the middle of connect() (state "connecting" is announced before it starts the handshake).
    void Promise.resolve().then(() => {
      if (failed && failed === pusher && socketState !== 'connecting' && socketState !== 'live') {
        try {
          failed.disconnect();
        } catch (error) {
          report(error);
        }
      }
    });
    const delay = authFailure ? authFailureDelayMs(attempt, random) : reconnectDelayMs(attempt, random);
    if (authFailure) authBlockedUntil = now() + delay;
    attempt += 1;
    reconnectSlot.set(delay, onReconnectTimer);
    if (wasLive) pulseSoon();
    publish();
  }

  function onReconnectTimer(): void {
    if (socketState !== 'waiting') return;
    socketState = 'idle';
    reconcile();
  }

  function onConnectionState(current: string): void {
    // "connected" only means the transport is up: the socket is live once the channel is subscribed.
    if (current === 'connected') {
      if (socketState === 'connecting') sawConnected = true;
      return;
    }
    if (socketState === 'live') {
      handleDown(false);
    } else if (
      socketState === 'connecting' &&
      // After "connected", any other state means the transport fell over before the subscription was answered:
      // left alone, the library would retry every second and ask for a new signature each time.
      (sawConnected || current === 'unavailable' || current === 'failed' || current === 'disconnected')
    ) {
      handleDown(false);
    }
  }

  /**
   * A pusher:error from the relay. 4009 (connection unauthorised) is how a rejected channel signature can come
   * back, and any relay error between "connected" and the subscription is treated the same way, so that it gets the
   * 30 s floor instead of waiting for the connect timer.
   */
  function onConnectionError(error: unknown): void {
    if (!error || typeof error !== 'object' || (error as { type?: unknown }).type !== 'PusherError') return;
    const code = Number((error as { data?: { code?: unknown } }).data?.code);
    if (code === UNAUTHORISED_CODE || (socketState === 'connecting' && sawConnected)) handleDown(true);
  }

  function createPusher(): Pusher | null {
    let instance: Pusher | null = null;
    const isCurrent = () => instance !== null && pusher === instance;

    // The library asks for a signature whenever it subscribes the private channel (on every connect).
    const customHandler: ChannelAuthorizationHandler = (params, callback) => {
      // An answer for a connection that no longer exists would be signed for the wrong socket id.
      const stale = () => !isCurrent() || instance?.connection.socket_id !== params.socketId;
      let call: Promise<ChannelAuthorization>;
      try {
        call = Promise.resolve(deps.authorize(params.socketId, params.channelName));
      } catch (error) {
        call = Promise.reject(error);
      }
      call.then(
        (result) => {
          if (stale()) return;
          if (!result || typeof result.auth !== 'string' || result.auth === '') {
            callback(new Error('The channel authorisation came back without a signature.'), null);
            return;
          }
          callback(null, result);
        },
        (error: unknown) => {
          if (stale()) return;
          callback(error instanceof Error ? error : new Error('The channel authorisation failed.'), null);
        },
      );
    };

    const options: Options = {
      wsHost: cfg.host,
      wssPort: cfg.port,
      forceTLS: true,
      enabledTransports: ['ws', 'wss'],
      cluster: '',
      activityTimeout: 30000,
      pongTimeout: 10000,
      channelAuthorization: { customHandler },
    };

    try {
      instance = new Pusher(cfg.key, options);
    } catch (error) {
      report(error);
      return null;
    }
    pusher = instance;
    pusherSignature = socketSignature();

    instance.connection.bind('state_change', (states: { current: string }) => {
      if (isCurrent()) onConnectionState(states.current);
    });
    instance.connection.bind('error', (error: unknown) => {
      if (isCurrent()) onConnectionError(error);
    });
    // Subscribing before the connection is up only registers the channel; the library authorises and subscribes
    // it on every (re)connect.
    const channel = instance.subscribe(channelName);
    channel.bind('pusher:subscription_succeeded', () => {
      if (isCurrent() && socketState === 'connecting') goLive();
    });
    channel.bind('pusher:subscription_error', () => {
      if (isCurrent()) handleDown(true);
    });
    channel.bind(CHANGE_EVENT, (data: unknown) => {
      if (isCurrent()) onChange(data);
    });
    return instance;
  }

  function dropPusher(): void {
    const old = pusher;
    pusher = null;
    pusherSignature = '';
    if (!old) return;
    try {
      old.unsubscribe(channelName);
    } catch (error) {
      report(error);
    }
    try {
      old.disconnect();
    } catch (error) {
      report(error);
    }
  }

  function openSocket(): void {
    if (socketState === 'connecting' || socketState === 'live') return;
    reconnectSlot.clear();
    const wait = authBlockedUntil - now();
    if (wait > 0) {
      // A failed authorisation is never retried inside its 30 s, whatever the trigger (foreground, network...).
      socketState = 'waiting';
      reconnectSlot.set(wait, onReconnectTimer);
      publish();
      return;
    }
    if (pusher && pusherSignature !== socketSignature()) dropPusher();
    const instance = pusher ?? createPusher();
    socketState = 'connecting';
    sawConnected = false;
    if (!instance) {
      handleDown(false);
      return;
    }
    connectSlot.set(CONNECT_TIMEOUT_MS, () => handleDown(false));
    try {
      instance.connect();
    } catch (error) {
      report(error);
      handleDown(false);
      return;
    }
    publish();
  }

  /** Closes the socket for good reasons (background, switched off, stop). Returns whether it was live. */
  function closeSocket(drop: boolean): boolean {
    const wasLive = socketState === 'live';
    connectSlot.clear();
    reconnectSlot.clear();
    catchUpSlot.clear();
    socketState = 'idle';
    if (drop) {
      dropPusher();
    } else if (pusher) {
      try {
        pusher.disconnect();
      } catch (error) {
        report(error);
      }
    }
    return wasLive;
  }

  // ---------------------------------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------------------------------

  function onAppState(state: string): void {
    if (!running || !attached) return;
    if (state === 'active') {
      apply(() => {
        foreground = true;
      });
    } else if (state === 'background') {
      apply(() => {
        foreground = false;
      });
    }
  }

  function onNet(state: { isConnected: boolean | null } | null | undefined): void {
    const next = state?.isConnected !== false;
    if (next === online) return;
    online = next;
    if (!running || !attached || !next) return;
    attempt = 0;
    if (socketState === 'waiting') {
      // The network is back: do not sit out the rest of the backoff (an auth failure is still held by authBlockedUntil).
      reconnectSlot.clear();
      socketState = 'idle';
    }
    reconcile();
    if (wantsPulse()) void runPulse(false);
  }

  function attach(): void {
    attached = true;
    online = true;
    foreground = deps.appState.currentState === 'active';
    appSubscription = deps.appState.addEventListener('change', onAppState);
    netUnsubscribe = deps.netInfo.addEventListener(onNet);
  }

  function detach(): void {
    attached = false;
    foreground = false;
    abortInflight();
    appSubscription?.remove();
    appSubscription = null;
    netUnsubscribe?.();
    netUnsubscribe = null;
  }

  /** Makes the sockets and timers match what is wanted right now. Safe to call at any time. */
  function reconcile(): void {
    if (!running) {
      publish();
      return;
    }
    const canRun = cfg.versions && hasUser;
    if (canRun && !attached) attach();
    else if (!canRun && attached) detach();

    if (!shouldHoldSocket()) {
      // A switched-off or unusable socket is released; one that is only paused (background) keeps its instance.
      const release = !socketUsable() && pusher !== null;
      if (socketState !== 'idle' || release) {
        const wasLive = closeSocket(release);
        if (wasLive) pulseSoon();
      }
    } else if (socketState === 'idle' && mayOpenSocket()) {
      openSocket();
    }

    if (wantsPulse()) ensurePulseTimer();
    else pulseSlot.clear();
    publish();
  }

  /** Runs a change, then reconciles; a switch from inactive to active also runs one pulse at once. */
  function apply(change: () => void): void {
    const was = active();
    change();
    reconcile();
    if (!was && active()) {
      attempt = 0;
      void runPulse(false);
    }
  }

  return {
    start() {
      if (running) return;
      apply(() => {
        running = true;
      });
    },

    stop() {
      if (!running) return;
      running = false;
      epoch += 1;
      detach();
      pulseSlot.clear();
      abortInflight();
      closeSocket(true);
      batcher.cancel();
      tracker.reset();
      attempt = 0;
      authBlockedUntil = 0;
      pollSecondsFromServer = null;
      lastPulseAt = Number.NEGATIVE_INFINITY;
      publish();
    },

    updateConfig(next) {
      const previous = cfg;
      cfg = normaliseConfig(next);
      if (!running) return;
      apply(() => {
        // The poll interval of the last pulse answer wins, until the settings name a different one.
        if (previous.pollSeconds !== cfg.pollSeconds) pollSecondsFromServer = null;
        if (`${previous.host}|${previous.port}|${previous.key}` !== socketSignature()) {
          // A different relay: the old connection is dropped and a new one is made if the socket is wanted.
          const wasLive = closeSocket(true);
          attempt = 0;
          if (wasLive) pulseSoon();
        }
      });
    },

    status: computeStatus,

    subscribeStatus(listener) {
      statusListeners.add(listener);
      return () => {
        statusListeners.delete(listener);
      };
    },
  };
}
