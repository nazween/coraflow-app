/**
 * The small shared state between the code that RUNS the hand-off (useHandoff.ts) and the component that SHOWS the
 * hidden web view (HandoffHost in HandoffWebView.tsx). They live in different places of the React tree, so they
 * meet here: the runner asks for a page, the host mounts a web view for it, and the web view's answer settles
 * the runner's promise.
 *
 * Plain module state with a subscribe function (read through useSyncExternalStore), so that nothing but the host
 * re-renders and no store package is needed.
 */

/** idle: nothing started. running: the hand-off is in progress. done: it ended (signed in or not). */
export type HandoffStatus = 'idle' | 'running' | 'done';

/** One page the hidden web view is asked to load. */
export interface PageRequest {
  id: number;
  url: string;
  /** Ends the request with the text of the page, or null. Safe to call more than once. */
  settle: (text: string | null) => void;
}

let status: HandoffStatus = 'idle';
let request: PageRequest | null = null;
let nextId = 0;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of [...listeners]) listener();
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getStatus(): HandoffStatus {
  return status;
}

export function setStatus(next: HandoffStatus): void {
  if (status === next) return;
  status = next;
  emit();
}

/** The page the host should be showing right now, or null. The same object until the request ends. */
export function getRequest(): PageRequest | null {
  return request;
}

/**
 * Asks the mounted HandoffHost to load `url` in the hidden web view and resolves with the text of the page it
 * settled on, or null. Aborting the signal ends the request at once, which unmounts the web view. When no host
 * is mounted the request waits, and the caller's own time limit ends it.
 */
export function requestPage(url: string, signal: AbortSignal): Promise<string | null> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve(null);
      return;
    }
    nextId += 1;
    const id = nextId;
    let ended = false;

    const settle = (text: string | null) => {
      if (ended) return;
      ended = true;
      signal.removeEventListener('abort', onAbort);
      if (request?.id === id) {
        request = null;
        emit();
      }
      resolve(text);
    };
    const onAbort = () => settle(null);

    signal.addEventListener('abort', onAbort);
    request = { id, url, settle };
    emit();
  });
}

/** For tests: back to a fresh start. */
export function resetBridgeForTests(): void {
  const open = request;
  request = null;
  status = 'idle';
  open?.settle(null);
  emit();
}
