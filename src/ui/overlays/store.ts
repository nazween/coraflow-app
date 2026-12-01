import { useSyncExternalStore } from 'react';

/**
 * A very small store for the things that have to be opened from code: the sheet, the action sheet and the toast. A
 * screen calls toast() or confirm() from a handler, with no component in between, and the host that is mounted once
 * at the root reads the store. Hand-rolled (about twenty lines) so that this folder needs nothing beyond React.
 */
export interface Store<T> {
  get(): T;
  set(next: T | ((current: T) => T)): void;
  subscribe(listener: () => void): () => void;
}

export function createStore<T>(initial: T): Store<T> {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set(next) {
      const value = typeof next === 'function' ? (next as (current: T) => T)(state) : next;
      if (Object.is(value, state)) return;
      state = value;
      // Copy first: a listener may unsubscribe while the others are called.
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** The store's current value, and a re-render when it changes. */
export function useStore<T>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

/**
 * A part of the store's value, and a re-render only when that part changes. The selector must return a value that
 * compares equal when nothing changed (a boolean, a number, an id), not a new object each time.
 */
export function useStoreSelector<T, S>(store: Store<T>, selector: (value: T) => S): S {
  return useSyncExternalStore(store.subscribe, () => selector(store.get()), () => selector(store.get()));
}
