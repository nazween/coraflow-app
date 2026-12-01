/**
 * Realtime: follows the server's change versions through the pusher-js socket (Reverb relay) and, whenever the
 * socket is not live, through the pulse. The shell builds one manager per signed-in user and wires in the app's
 * own pieces (see README.md). This library imports nothing from the API client or the auth code.
 */
export { createRealtime } from './manager';
export type {
  AppStateLike,
  AuthorizeFn,
  ChangeNotice,
  ChannelAuthorization,
  FetchPulseFn,
  NetInfoLike,
  PulseAnswer,
  Realtime,
  RealtimeConfig,
  RealtimeDeps,
  RealtimeStatus,
  Timers,
} from './types';
