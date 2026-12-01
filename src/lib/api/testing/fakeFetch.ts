/**
 * A fake `fetch` for tests of the API client and of the code that sits on top of it. It is plain TypeScript (no
 * Jest calls), records every request it receives and answers from a queue or a handler. Nothing here is used by
 * the app itself.
 */
import type { FetchLike, FetchResponseLike } from '../types';

/** One request as the fake saw it. Header names are lower-cased. */
export interface RecordedRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  /** The body exactly as passed to fetch: a JSON string, a FormData, or undefined. */
  body: unknown;
  signal?: AbortSignal;
}

export type FakeReply =
  /** An answer with a JSON body. */
  | { status?: number; json: unknown; headers?: Record<string, string> }
  /** An answer with a text body that is not JSON (an HTML error page, for example). */
  | { status?: number; text: string; headers?: Record<string, string> }
  /** An answer with no body. */
  | { status: number; headers?: Record<string, string> }
  /** fetch itself fails, like a dropped connection. */
  | { networkError: true }
  /** fetch never answers, but gives up when the request is aborted (a well-behaved fetch). */
  | { hang: 'until-abort' }
  /** fetch never answers and ignores the abort signal (a badly behaved fetch). */
  | { hang: 'forever' };

export type FakeHandler = (request: RecordedRequest, index: number) => FakeReply | Promise<FakeReply>;

export interface FakeFetch {
  fetch: FetchLike;
  calls: RecordedRequest[];
  /** Add answers to the end of the queue; each request takes the next one. */
  enqueue(...replies: FakeReply[]): void;
}

function makeResponse(reply: Exclude<FakeReply, { networkError: true } | { hang: unknown }>): FetchResponseLike {
  const headers = new Map<string, string>();
  for (const [name, value] of Object.entries(reply.headers ?? {})) headers.set(name.toLowerCase(), value);
  let text = '';
  if ('json' in reply) {
    text = JSON.stringify(reply.json);
    if (!headers.has('content-type')) headers.set('content-type', 'application/json');
  } else if ('text' in reply) {
    text = reply.text;
    if (!headers.has('content-type')) headers.set('content-type', 'text/html');
  }
  return {
    status: reply.status ?? 200,
    headers: { get: (name: string) => headers.get(name.toLowerCase()) ?? null },
    text: async () => text,
  };
}

function lowerCaseHeaders(init: RequestInit): Record<string, string> {
  const out: Record<string, string> = {};
  const raw = (init.headers ?? {}) as Record<string, string>;
  for (const [name, value] of Object.entries(raw)) out[name.toLowerCase()] = value;
  return out;
}

/**
 * Builds a fake fetch. With no argument it answers from the queue (`enqueue`); with a handler it asks the handler
 * for every request. A request that finds the queue empty fails the test loudly.
 */
export function createFakeFetch(handler?: FakeHandler): FakeFetch {
  const calls: RecordedRequest[] = [];
  const queue: FakeReply[] = [];

  const fetch: FetchLike = async (url, init) => {
    const request: RecordedRequest = {
      url,
      method: String(init.method ?? 'GET'),
      headers: lowerCaseHeaders(init),
      body: init.body ?? undefined,
      signal: init.signal ?? undefined,
    };
    const index = calls.length;
    calls.push(request);

    let reply: FakeReply | undefined;
    if (handler) reply = await handler(request, index);
    else reply = queue.shift();
    if (!reply) throw new Error(`fakeFetch: no reply queued for ${request.method} ${request.url}`);

    if ('networkError' in reply) throw new TypeError('Network request failed');
    if ('hang' in reply) {
      return new Promise<FetchResponseLike>((_resolve, reject) => {
        if (reply && 'hang' in reply && reply.hang === 'until-abort') {
          const abort = () => {
            const error = new Error('Aborted');
            error.name = 'AbortError';
            reject(error);
          };
          if (request.signal?.aborted) abort();
          else request.signal?.addEventListener('abort', abort);
        }
      });
    }
    return makeResponse(reply);
  };

  return {
    fetch,
    calls,
    enqueue: (...replies) => {
      queue.push(...replies);
    },
  };
}

/** The envelope the server uses for a failure. */
export function errorBody(
  code: string,
  message: string,
  rest: { fields?: Record<string, string[]>; reason?: string; [key: string]: unknown } = {},
): { error: Record<string, unknown> } {
  return { error: { code, message, ...rest } };
}
