/**
 * Authenticated download and share: every PDF, XLSX and CSV export in the app goes through downloadAndShare.
 *
 * The file is fetched with the bearer header into `<cache>/downloads/`, handed to the system share sheet, and
 * deleted afterwards. It never goes to a persistent folder. A non-2xx answer becomes a FileError built from the
 * server's error envelope (`{status, code, message}`, the same shape as ApiError).
 *
 * This folder does not import `@/lib/api` or the auth core: the token comes from `getToken`, and a 401 is
 * reported through `configureFiles({onUnauthorized})`, which the shell wires to the same sign-out as the API client.
 */
import { Platform } from 'react-native';
import * as Sharing from 'expo-sharing';

import { env } from '@/env';

import { currentEpoch, pruneDownloads, removeDownload, reserveDownload, reservedNames } from './cleanup';
import { errorFromAnswer, errorFromTransport, MAX_ERROR_BODY_BYTES } from './envelope';
import { nativeFs, type FilesFs } from './fs';
import { joinUri, sanitizeFileName, uniqueFileName, utiForMime } from './names';
import { FileError } from './types';

/** The bearer, or null when signed out. May be sync or async (the auth core's accessor is async). */
export type TokenSource = () => string | null | undefined | Promise<string | null | undefined>;

export interface DownloadProgress {
  bytesWritten: number;
  /** -1 when the server did not say how large the file is. */
  totalBytes: number;
  /** 0 to 1, or null when the size is unknown. */
  fraction: number | null;
}

export interface DownloadAndShareOptions {
  /**
   * Where to fetch. An absolute http(s) URL on the portal, or a path that starts with `/` (taken relative to
   * `baseUrl`, by default the API base). A URL on any other host is refused before the token is read.
   */
  url: string;
  /** The name the file gets (cleaned and numbered if needed). The share sheet shows it. */
  fileName: string;
  /** MIME type, for the Accept header, the share sheet, and the extension when `fileName` has none. */
  mime: string;
  getToken: TokenSource;
  /** Title of the Android chooser. */
  title?: string;
  /**
   * Extra request headers, added over the shell's default headers (`configureFiles({headers})`). Authorization and
   * Accept are always ours: a caller header of either name, in any case, is dropped.
   */
  headers?: Record<string, string>;
  /** The portal's base URL. Default: the app's API base and web base. The bearer is sent only to this origin. */
  baseUrl?: string;
  signal?: AbortSignal;
  onProgress?: (progress: DownloadProgress) => void;
  /** Wait this long after the share sheet closes before deleting the file. Default 2 minutes on Android, none on iOS. */
  deleteDelayMs?: number;
  /** Test seams. */
  fs?: FilesFs;
  sharing?: Pick<typeof Sharing, 'isAvailableAsync' | 'shareAsync'>;
}

export interface DownloadAndShareResult {
  /** false when the phone has no share sheet; the file was deleted and nothing was shared. */
  shared: boolean;
  /** The name the file had in the share sheet. */
  fileName: string;
}

export interface FilesConfig {
  /**
   * Called once when a download is refused with 401, so the shell can sign the person out exactly as it does
   * when any API call answers 401. The error is thrown to the caller as well.
   */
  onUnauthorized?: (error: FileError) => void;
  /**
   * Headers every download sends, such as the User-Agent, X-App-Version and X-Device-Id of plan section 5.3, so the
   * portal's minimum-version gate applies to downloads too. A function is called for each download.
   */
  headers?: Record<string, string> | (() => Record<string, string>);
}

const config: FilesConfig = {};

/** Sets the shell hooks. Merges: pass `{onUnauthorized: undefined}` (or `headers: undefined`) to remove one. */
export function configureFiles(next: FilesConfig): void {
  Object.assign(config, next);
}

/** Android's chooser reports "done" before the chosen app has finished reading the file. */
const ANDROID_DELETE_DELAY_MS = 2 * 60 * 1000;

const ABSOLUTE_URL = /^(https?):\/\/([^/?#]+)/i;

function originOf(url: string): string | null {
  const match = ABSOLUTE_URL.exec(url);
  return match ? `${match[1].toLowerCase()}://${match[2].toLowerCase()}` : null;
}

function invalidUrl(): FileError {
  return new FileError({ status: 0, code: 'invalid_url', message: 'That file is not on the portal.' });
}

/**
 * The URL to fetch, or a FileError. Only the portal's origin gets the bearer: the API client refuses full URLs for
 * the same reason (plan section 9.2).
 */
export function resolveDownloadUrl(url: string, baseUrl?: string): string {
  // A backslash or a space is read differently by the URL parsers of iOS, Android and the server.
  if (typeof url !== 'string' || /[\\\s\u0000-\u001f]/.test(url)) throw invalidUrl();
  const base = (baseUrl ?? env.apiBase).replace(/\/+$/, '');
  if (url.startsWith('/') && !url.startsWith('//')) return `${base}${url}`;

  const origin = originOf(url);
  if (origin === null) throw invalidUrl();
  const trusted = (baseUrl ? [baseUrl] : [env.apiBase, env.webBase]).map(originOf);
  if (!trusted.includes(origin)) throw invalidUrl();
  return url;
}

const RESERVED_HEADERS = new Set(['authorization', 'accept']);

/** Default headers, then the caller's, without any header whose name (in any case) is Authorization or Accept. */
function requestHeaders(extra: Record<string, string> | undefined): Record<string, string> {
  let defaults: Record<string, string> | undefined;
  try {
    defaults = typeof config.headers === 'function' ? config.headers() : config.headers;
  } catch {
    defaults = undefined;
  }
  const headers: Record<string, string> = {};
  for (const source of [defaults, extra]) {
    if (!source) continue;
    for (const [name, value] of Object.entries(source)) {
      if (typeof value !== 'string' || RESERVED_HEADERS.has(name.toLowerCase())) continue;
      // A later source replaces an earlier header of the same name whatever its case.
      for (const existing of Object.keys(headers)) {
        if (existing.toLowerCase() === name.toLowerCase()) delete headers[existing];
      }
      headers[name] = value;
    }
  }
  return headers;
}

function abortedError(): FileError {
  return new FileError({ status: 0, code: 'aborted', message: 'The download was cancelled.' });
}

/**
 * Downloads `url` with the bearer, shares the file, deletes it.
 *
 * Resolves `{shared: true}` when the share sheet was shown and closed (also when the person dismissed it).
 * Rejects with a FileError: `status` and `code` from the server's envelope for a refused request (401, 403, 404,
 * 422, 429, 5xx), `network` when no answer arrived, `aborted` when `signal` fired or a wipe happened meanwhile,
 * `invalid_url`, `share_failed`.
 */
export async function downloadAndShare(options: DownloadAndShareOptions): Promise<DownloadAndShareResult> {
  const fs = options.fs ?? nativeFs;
  const sharing = options.sharing ?? Sharing;
  const url = resolveDownloadUrl(options.url, options.baseUrl);
  if (options.signal?.aborted) throw abortedError();

  const token = await options.getToken();
  if (options.signal?.aborted) throw abortedError();

  const epoch = currentEpoch();
  const dir = fs.downloadsDir();
  try {
    fs.ensureDir(dir);
  } catch {
    throw new FileError({
      status: 0,
      code: 'storage_failed',
      message: "We couldn't save the file on this phone. Free some space and try again.",
    });
  }
  pruneDownloads(fs);

  // No await between the listing and the reservation, so two downloads of one name cannot pick the same file.
  const name = uniqueFileName(sanitizeFileName(options.fileName, { mime: options.mime }), [
    ...fs.list(dir),
    ...reservedNames(),
  ]);
  const uri = joinUri(dir, name);
  // Our own controller: the caller's signal and the sign-out wipe both cancel the transfer through it.
  const controller = new AbortController();
  const forwardAbort = () => controller.abort();
  options.signal?.addEventListener('abort', forwardAbort, { once: true });
  reserveDownload(uri, forwardAbort);

  const headers = requestHeaders(options.headers);
  headers.Accept = `${options.mime}, application/json`;
  if (token) headers.Authorization = `Bearer ${token}`;

  let handedOver = false;
  try {
    let answer;
    try {
      answer = await fs.download({
        url,
        uri,
        headers,
        signal: controller.signal,
        onProgress: options.onProgress
          ? ({ bytesWritten, totalBytes }) =>
              options.onProgress?.({
                bytesWritten,
                totalBytes,
                fraction: totalBytes > 0 ? Math.min(1, bytesWritten / totalBytes) : null,
              })
          : undefined,
      });
    } catch (cause) {
      throw errorFromTransport(cause, controller.signal);
    }

    if (answer.status < 200 || answer.status > 299) {
      const body = await fs.readText(uri, MAX_ERROR_BODY_BYTES);
      const error = errorFromAnswer(answer.status, body, answer.headers);
      if (error.status === 401) {
        try {
          config.onUnauthorized?.(error);
        } catch {
          // A failing hook must not hide the download error.
        }
      }
      throw error;
    }

    // Signed out, or "End shift" pressed, while the file was coming: it belongs to the person who left.
    if (controller.signal.aborted || epoch !== currentEpoch()) throw abortedError();

    if (!(await sharing.isAvailableAsync())) return { shared: false, fileName: name };

    try {
      await sharing.shareAsync(uri, { mimeType: options.mime, UTI: utiForMime(options.mime), dialogTitle: options.title });
    } catch {
      throw new FileError({ status: 0, code: 'share_failed', message: "We couldn't open the share sheet. Try again." });
    }

    handedOver = true;
    return { shared: true, fileName: name };
  } finally {
    options.signal?.removeEventListener('abort', forwardAbort);
    // The share sheet was shown: delete after the grace period. Every other way out: delete now.
    removeDownload(uri, handedOver ? (options.deleteDelayMs ?? defaultDeleteDelay()) : 0, fs);
  }
}

function defaultDeleteDelay(): number {
  return Platform.OS === 'android' ? ANDROID_DELETE_DELAY_MS : 0;
}
