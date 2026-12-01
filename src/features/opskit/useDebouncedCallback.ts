import { useEffect, useState } from 'react';

/** The function `useDebouncedCallback` gives back: call it like the original, plus three controls. */
export interface DebouncedFunction<Args extends unknown[]> {
  (...args: Args): void;
  /** Drops the call that is waiting, if any. */
  cancel(): void;
  /** Runs the call that is waiting now, if any, instead of waiting for the timer. */
  flush(): void;
  /** Whether a call is waiting. */
  pending(): boolean;
}

export interface DebouncedCallbackOptions {
  /** Run a waiting call when the component goes away, instead of dropping it. Default false: a search nobody sees is not sent. */
  flushOnUnmount?: boolean;
}

interface Debouncer<Args extends unknown[]> {
  call: DebouncedFunction<Args>;
  /** Gives it the newest function, delay and unmount rule. */
  update(fn: (...args: Args) => void, delayMs: number, flushOnUnmount: boolean): void;
  /** The component is going away. */
  dispose(): void;
}

/**
 * The debouncer is plain closure state, made once per component, so that nothing reads or writes a React ref while a component
 * renders: the newest function and delay are handed over after each render through `update`.
 */
function createDebouncer<Args extends unknown[]>(initialFn: (...args: Args) => void, initialDelay: number, initialFlush: boolean): Debouncer<Args> {
  let fn = initialFn;
  let delay = initialDelay;
  let flushOnUnmount = initialFlush;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let waiting: Args | null = null;

  const cancel = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    waiting = null;
  };

  const flush = () => {
    const args = waiting;
    if (timer !== null) clearTimeout(timer);
    timer = null;
    waiting = null;
    if (args) fn(...args);
  };

  const run = (...args: Args) => {
    waiting = args;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(flush, Math.max(0, delay));
  };

  return {
    call: Object.assign(run, { cancel, flush, pending: () => waiting !== null }),
    update(nextFn, nextDelay, nextFlush) {
      fn = nextFn;
      delay = nextDelay;
      flushOnUnmount = nextFlush;
    },
    dispose() {
      if (flushOnUnmount) flush();
      else cancel();
    },
  };
}

/**
 * A function that waits for `delayMs` of quiet before it runs, and runs once with the arguments of the last call: the usual
 * 300 ms search box, or a draft that saves when typing stops.
 *
 *     const search = useDebouncedCallback((text: string) => setQuery(text), 300);
 *     <SearchField onChangeText={search} />
 *
 * The returned function keeps the same identity for the life of the component, and always calls the newest `fn`, so it never
 * works with stale props or state. A waiting call is dropped when the component unmounts (or run, with `flushOnUnmount`).
 * Changing `delayMs` applies from the next call; it does not restart a wait that has begun.
 */
export function useDebouncedCallback<Args extends unknown[]>(
  fn: (...args: Args) => void,
  delayMs: number,
  options: DebouncedCallbackOptions = {},
): DebouncedFunction<Args> {
  const flushOnUnmount = options.flushOnUnmount === true;
  const [debouncer] = useState(() => createDebouncer(fn, delayMs, flushOnUnmount));

  // After every render, so a timer that fires later always finds the newest function.
  useEffect(() => {
    debouncer.update(fn, delayMs, flushOnUnmount);
  });
  useEffect(() => () => debouncer.dispose(), [debouncer]);

  return debouncer.call;
}
