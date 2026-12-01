/**
 * A tiny typed event emitter. The client announces what the shell must act on, so that the client itself knows
 * nothing about navigation, storage or React:
 *
 *   auth:expired    401. The session is gone (payload.code says why: unauthenticated, account_inactive,
 *                   password_changed or token_idle).
 *   auth:forced     409 first_login or new_pin. Send the person to the forced screen.
 *   auth:forbidden  403. Signed in but not allowed; the shell re-reads /me.
 *   app:upgrade     426. This app version is below the server's minimum.
 *
 * Each event is emitted once per response, and never for a request made with `silent: true`.
 */
import type { ApiError } from './errors';

export type ApiEventName = 'auth:expired' | 'auth:forced' | 'auth:forbidden' | 'app:upgrade';

export interface ApiEventPayload {
  /** The error code from the envelope, for example "token_idle" or "first_login". */
  code: string;
  status: number;
  message: string;
  reason: string | null;
  error: ApiError;
}

export type ApiEventListener = (payload: ApiEventPayload) => void;

interface Subscription {
  listener: ApiEventListener;
}

class ApiEventEmitter {
  private readonly subscriptions = new Map<ApiEventName, Subscription[]>();

  /** Subscribes. The returned function unsubscribes and is safe to call more than once. */
  on(event: ApiEventName, listener: ApiEventListener): () => void {
    const subscription: Subscription = { listener };
    const list = this.subscriptions.get(event) ?? [];
    list.push(subscription);
    this.subscriptions.set(event, list);
    return () => {
      const current = this.subscriptions.get(event);
      if (!current) return;
      const index = current.indexOf(subscription);
      if (index >= 0) current.splice(index, 1);
    };
  }

  /** Delivers an event. A listener that throws is ignored, so it can neither stop the others nor a request. */
  emit(event: ApiEventName, payload: ApiEventPayload): void {
    const current = this.subscriptions.get(event);
    if (!current) return;
    for (const subscription of [...current]) {
      try {
        subscription.listener(payload);
      } catch {
        // A listener bug must never break the request path.
      }
    }
  }

  /** Removes every listener. For tests. */
  clear(): void {
    this.subscriptions.clear();
  }
}

export const apiEvents = new ApiEventEmitter();
