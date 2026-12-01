/**
 * The small slice of the file system the files helpers need, as an interface (`FilesFs`), and the real
 * implementation on top of expo-file-system (`nativeFs`). Every helper takes a `fs` argument that defaults to
 * `nativeFs`, so tests pass an in-memory one (`./testing/memoryFs`) and never touch a native module.
 *
 * Why two expo-file-system entry points: the folder, listing and delete calls use the current File/Directory/Paths
 * API; the download itself uses `createDownloadResumable` from `expo-file-system/legacy`, because the current
 * `File.downloadFileAsync` throws on a non-2xx answer and throws the body away, and the app has to read the
 * server's error envelope. The legacy call resolves with the status, writes the body to the file whatever the
 * status is, and reports progress and cancellation.
 */
import { Directory, File, Paths } from 'expo-file-system';
import { createDownloadResumable, FileSystemSessionType } from 'expo-file-system/legacy';

import { FileError } from './types';

/** The folder inside the cache directory that holds downloads. Nothing else lives there. */
export const DOWNLOADS_DIR_NAME = 'downloads';

/**
 * The folders inside the cache directory where expo-image-picker, expo-image-manipulator and expo-document-picker
 * write their copies (names checked in the native code of the installed packages, iOS and Android). The sign-out
 * wipe deletes them whole, so copies from an earlier run of the app go too.
 */
export const PICKER_DIR_NAMES = ['ImagePicker', 'ImageManipulator', 'DocumentPicker'] as const;

export interface DownloadRequest {
  url: string;
  /** Where the body is written. The folder already exists. */
  uri: string;
  headers: Record<string, string>;
  signal?: AbortSignal;
  onProgress?: (progress: { bytesWritten: number; totalBytes: number }) => void;
}

export interface DownloadAnswer {
  /** HTTP status of the final answer. The body is in the file whatever the status is. */
  status: number;
  headers: Record<string, string>;
}

export interface FilesFs {
  /** The downloads folder in the cache directory, as a file:// URI. It may not exist yet. */
  downloadsDir(): string;
  /** The picker folders in the cache directory (PICKER_DIR_NAMES), as file:// URIs. They may not exist. */
  pickerDirs(): string[];
  /** Creates the folder (and its parents) when it is missing. */
  ensureDir(dirUri: string): void;
  /** The names of the files in the folder; an empty list when it does not exist. */
  list(dirUri: string): string[];
  exists(fileUri: string): boolean;
  /** Bytes, or null when the file is missing or unreadable. */
  size(fileUri: string): number | null;
  /** The file's text, or null when it is missing or larger than `maxBytes`. */
  readText(fileUri: string, maxBytes: number): Promise<string | null>;
  /** Best effort: a missing or busy file is not an error. */
  removeFile(fileUri: string): void;
  /** Best effort: a missing folder is not an error. */
  removeDir(dirUri: string): void;
  /** True for a URI inside the app's cache directory, which the app may delete. */
  isCacheUri(uri: string): boolean;
  /** Rejects when no answer arrived (offline, cancelled). A non-2xx answer resolves with its status. */
  download(request: DownloadRequest): Promise<DownloadAnswer>;
}

export const nativeFs: FilesFs = {
  downloadsDir: () => new Directory(Paths.cache, DOWNLOADS_DIR_NAME).uri,

  pickerDirs: () => PICKER_DIR_NAMES.map((name) => new Directory(Paths.cache, name).uri),

  ensureDir(dirUri) {
    const dir = new Directory(dirUri);
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  },

  list(dirUri) {
    try {
      const dir = new Directory(dirUri);
      return dir.exists ? dir.list().map((entry) => entry.name) : [];
    } catch {
      return [];
    }
  },

  exists(fileUri) {
    try {
      return new File(fileUri).exists;
    } catch {
      return false;
    }
  },

  size(fileUri) {
    try {
      const file = new File(fileUri);
      return file.exists ? file.size : null;
    } catch {
      return null;
    }
  },

  async readText(fileUri, maxBytes) {
    try {
      const file = new File(fileUri);
      if (!file.exists || file.size > maxBytes) return null;
      return await file.text();
    } catch {
      return null;
    }
  },

  removeFile(fileUri) {
    try {
      const file = new File(fileUri);
      if (file.exists) file.delete();
    } catch {
      // In use or already gone: nothing more to do.
    }
  },

  removeDir(dirUri) {
    try {
      const dir = new Directory(dirUri);
      if (dir.exists) dir.delete();
    } catch {
      // A file inside is still open: the next download or sign-out tries again.
    }
  },

  isCacheUri(uri) {
    try {
      return uri.startsWith(Paths.cache.uri);
    } catch {
      return false;
    }
  },

  async download({ url, uri, headers, signal, onProgress }) {
    // FOREGROUND: on iOS the default (background) session keeps retrying a dead connection for ever.
    const task = createDownloadResumable(
      url,
      uri,
      { headers, sessionType: FileSystemSessionType.FOREGROUND },
      onProgress
        ? (data) => onProgress({ bytesWritten: data.totalBytesWritten, totalBytes: data.totalBytesExpectedToWrite })
        : undefined,
    );
    const cancel = () => {
      task.cancelAsync().catch(() => undefined);
    };
    signal?.addEventListener('abort', cancel, { once: true });
    try {
      const result = await task.downloadAsync();
      // The task resolves with nothing when it was cancelled.
      if (!result) throw new FileError({ status: 0, code: 'aborted', message: 'The download was cancelled.' });
      return { status: result.status, headers: result.headers ?? {} };
    } finally {
      signal?.removeEventListener('abort', cancel);
    }
  },
};
