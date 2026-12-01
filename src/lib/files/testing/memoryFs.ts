/**
 * An in-memory FilesFs for tests: files are text in a Map, and `download` is answered by a function the test
 * supplies. No native module is touched. Import from '@/lib/files/testing/memoryFs'; it is not part of the app.
 */
import { PICKER_DIR_NAMES, type DownloadAnswer, type DownloadRequest, type FilesFs } from '../fs';

export interface MemoryAnswer {
  status: number;
  body?: string;
  headers?: Record<string, string>;
  /** Make the download reject, as a dead connection does. */
  fail?: Error;
}

export interface MemoryFs extends FilesFs {
  /** file URI to content */
  files: Map<string, string>;
  dirs: Set<string>;
  /** Every request the app made, in order. */
  requests: DownloadRequest[];
  /** What the next downloads answer; the last one repeats. A function can look at the request. */
  answers: (MemoryAnswer | ((request: DownloadRequest) => MemoryAnswer | Promise<MemoryAnswer>))[];
  /** Sizes to report for URIs that are not in `files` (picked and manipulated images). */
  sizes: Map<string, number>;
}

export const MEMORY_CACHE = 'file:///mock/cache/';
export const MEMORY_DOWNLOADS = `${MEMORY_CACHE}downloads/`;

const trimSlash = (uri: string) => uri.replace(/\/+$/, '');

export function createMemoryFs(): MemoryFs {
  const files = new Map<string, string>();
  const dirs = new Set<string>();
  const sizes = new Map<string, number>();
  const requests: DownloadRequest[] = [];
  const answers: MemoryFs['answers'] = [];
  let served = 0;

  const fs: MemoryFs = {
    files,
    dirs,
    requests,
    answers,
    sizes,
    downloadsDir: () => MEMORY_DOWNLOADS,
    pickerDirs: () => PICKER_DIR_NAMES.map((name) => `${MEMORY_CACHE}${name}/`),
    ensureDir: (dirUri) => {
      dirs.add(trimSlash(dirUri));
    },
    list: (dirUri) => {
      const prefix = `${trimSlash(dirUri)}/`;
      if (!dirs.has(trimSlash(dirUri))) return [];
      return [...files.keys()].filter((uri) => uri.startsWith(prefix)).map((uri) => uri.slice(prefix.length));
    },
    exists: (fileUri) => files.has(fileUri),
    size: (fileUri) => {
      if (files.has(fileUri)) return (files.get(fileUri) as string).length;
      return sizes.get(fileUri) ?? null;
    },
    readText: async (fileUri, maxBytes) => {
      const text = files.get(fileUri);
      return text === undefined || text.length > maxBytes ? null : text;
    },
    removeFile: (fileUri) => {
      files.delete(fileUri);
    },
    removeDir: (dirUri) => {
      const prefix = `${trimSlash(dirUri)}/`;
      for (const uri of [...files.keys()]) if (uri.startsWith(prefix)) files.delete(uri);
      dirs.delete(trimSlash(dirUri));
    },
    isCacheUri: (uri) => uri.startsWith(MEMORY_CACHE),
    download: async (request): Promise<DownloadAnswer> => {
      requests.push(request);
      const next = answers[Math.min(served, answers.length - 1)] ?? { status: 200, body: 'file-body' };
      served += 1;
      const answer = typeof next === 'function' ? await next(request) : next;
      if (answer.fail) throw answer.fail;
      files.set(request.uri, answer.body ?? 'file-body');
      request.onProgress?.({ bytesWritten: 10, totalBytes: 10 });
      return { status: answer.status, headers: answer.headers ?? {} };
    },
  };
  return fs;
}
