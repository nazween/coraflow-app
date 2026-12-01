import { getNetMonitor } from './monitor';

/** The sentence of the toast, and a fit hint for a control that is disabled while offline. */
export const NEEDS_CONNECTION_MESSAGE = 'Needs a connection';

export interface RequireOnlineOptions {
  /**
   * The app's toast function (`toast` from `@/ui`). It is a parameter because `src/lib` does not import the UI kit.
   * It is called with `{message: 'Needs a connection', tone: 'info'}`.
   */
  toast: (options: { message: string; tone: 'info' }) => unknown;
  /** Reads the connection. Default: the shared monitor, asked at the moment of the call. */
  isOnline?: () => boolean;
  /** Another sentence for the toast. Default "Needs a connection". */
  message?: string;
}

/**
 * Runs `run` when the phone is online. Offline, it does not run it: it shows the "Needs a connection" toast and
 * answers false. It answers true when it started `run`.
 *
 * It asks for the connection at the moment of the call, not at the last render, so a press right after the phone went
 * offline is caught. `run` may be async: it is started, not awaited, and its errors are the caller's to handle (an
 * error it throws on the spot reaches the caller too).
 *
 * Use it for a write that has no outbox (the outbox itself waits for a connection) and for an action that cannot work
 * from the cache, such as Translate or a profile change.
 */
export function requireOnline(run: () => unknown, options: RequireOnlineOptions): boolean {
  const online = options.isOnline ? options.isOnline() : getNetMonitor().isOnline();
  if (!online) {
    options.toast({ message: options.message ?? NEEDS_CONNECTION_MESSAGE, tone: 'info' });
    return false;
  }
  run();
  return true;
}
