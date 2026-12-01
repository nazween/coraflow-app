/**
 * Shared types of the realtime library (plan section 7). Nothing here imports another part of the app: the
 * shell injects every outside dependency, so the library stays testable without React or the network.
 */

/**
 * One change notice. The server sends `{module, entity, id, action}` on a socket event and puts the event's
 * `version` and `spread` on every notice; the pulse fallback makes synthetic notices with `entity: '*'`.
 *
 * `spread` is only read by this library (it decides how long delivery may wait). The shape stays structurally
 * the same as `ChangeNotice` in `src/lib/modules/types.ts`, so a delivered notice can be passed on unchanged.
 */
export interface ChangeNotice {
  module: string;
  entity: string;
  id: number | string | null;
  action: string;
  version: number;
  /** Seconds over which receivers spread their refetch. */
  spread?: number;
}

/**
 * What the manager is doing right now:
 * - `off`: nothing runs (versions switched off, not started, nobody signed in, or the app is in the background);
 * - `connecting`: a socket attempt is in progress (the pulse covers the wait);
 * - `live`: the socket is connected and subscribed (no polling);
 * - `polling`: the pulse runs on its own (socket switched off, or down and waiting to reconnect).
 */
export type RealtimeStatus = 'off' | 'connecting' | 'live' | 'polling';

/** The `realtime` block of `GET /settings/app`, with `poll_seconds` named `pollSeconds`. */
export interface RealtimeConfig {
  /** The pulse is allowed (the server's `realtime.enabled` switch). */
  versions: boolean;
  /** The socket is allowed as well. Only meaningful when `versions` is true. */
  socket: boolean;
  /** Informational. The socket always uses TLS; the app never downgrades it. */
  scheme: string;
  host: string;
  port: number;
  /** The relay's public app key (not a secret). */
  key: string;
  /** How often a phone without a socket asks the pulse. */
  pollSeconds: number;
}

/** The answer of `GET /sync/pulse` (the `data` of the envelope). */
export interface PulseAnswer {
  /** The highest version per module among the caller's scopes. */
  versions: Record<string, number>;
  /** Modules whose value came from a shared scope: they refetch over a longer spread. */
  wide: string[];
  poll_seconds?: number;
}

/** The answer of `POST /broadcasting/auth`. */
export interface ChannelAuthorization {
  auth: string;
  channel_data?: string;
}

export type AuthorizeFn = (socketId: string, channelName: string) => Promise<ChannelAuthorization>;
/** The signal is aborted when the manager stops or the call takes too long; an implementation may ignore it. */
export type FetchPulseFn = (signal: AbortSignal) => Promise<PulseAnswer>;

/** The part of React Native's `AppState` the manager uses, so that the real object can be passed as it is. */
export interface AppStateLike {
  readonly currentState: string;
  addEventListener(type: 'change', listener: (state: string) => void): { remove(): void };
}

/** The part of `@react-native-community/netinfo` the manager uses, so that the real object can be passed. */
export interface NetInfoLike {
  addEventListener(listener: (state: { isConnected: boolean | null }) => void): () => void;
}

export interface Timers {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  /** Milliseconds since an arbitrary start; defaults to `Date.now`. */
  now?(): number;
}

export interface RealtimeDeps {
  config: RealtimeConfig;
  /** The signed-in user's id (the channel is `private-user.<userId>`). Null: nobody is signed in. */
  userId: string | number | null;
  authorize: AuthorizeFn;
  fetchPulse: FetchPulseFn;
  /** Receives each merged list of notices once its window has passed. */
  onNotices: (notices: ChangeNotice[]) => void;
  appState: AppStateLike;
  netInfo: NetInfoLike;
  /** Like Math.random: a number from 0 up to (not including) 1. Defaults to Math.random. */
  random?: () => number;
  timers?: Timers;
  /** Told about an error thrown by `onNotices` or by the socket library; never rethrown. */
  onError?: (error: unknown) => void;
}

export interface Realtime {
  /** Begins following versions as far as the config, the user and the app state allow. Safe to call twice. */
  start(): void;
  /** Stops everything, closes the socket and forgets pending notices and the version memory. */
  stop(): void;
  /** Applies a fresh config (from `/settings/app`): switches the socket or the pulse on or off. */
  updateConfig(config: RealtimeConfig): void;
  status(): RealtimeStatus;
  /** Calls the listener when the status changes (not on subscribe). Returns the unsubscribe function. */
  subscribeStatus(listener: (status: RealtimeStatus) => void): () => void;
}
