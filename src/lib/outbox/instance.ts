import type { Outbox } from './types';

/**
 * The app has one outbox. The shell task builds it (it knows the API client, the auth state and the module
 * registry) and registers it here, so screens and hooks can reach it without importing the shell.
 */
let current: Outbox | null = null;
const listeners = new Set<() => void>();

export function setOutbox(outbox: Outbox | null): void {
  current = outbox;
  for (const listener of [...listeners]) listener();
}

/** The registered outbox, or null before the shell has set it up. */
export function getOutbox(): Outbox | null {
  return current;
}

/** The registered outbox. Throws a clear error when the shell has not set it up (a programming mistake). */
export function requireOutbox(): Outbox {
  if (!current) throw new Error('outbox: not set up yet (setOutbox was not called)');
  return current;
}

export function subscribeOutbox(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
